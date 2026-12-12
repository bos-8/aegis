import {maxBodyBytes,readDraft} from "@/server/chat-draft";
import { LOGGED_ACCESS } from "@/schemas/access";
import {
  type ChatSendError, type ChatStreamEvent,
} from "@/schemas/chat";
import { getAccess } from "@/server/auth/access";
import { getAuthConfig } from "@/server/auth/config";
import { appendChatMessage, readChatContext, readChatReply, saveChatReply } from "@/server/chat";
import { jsonNoStore } from "@/server/http";
import { readActiveLlmPrompt } from "@/server/llm-settings";
import { ChatProviderError, getChatModel } from "@/server/claude-chat";
import { runClaudeAgent } from "@/server/claude-agent";
import { getAgentActor } from "@/server/agent-auth";
import { createAgentTools } from "@/server/agent-tools";
import { prepareGuardedChat, checkGuardedReply, checkToolResult, checkToolFile } from "@/server/guardrails";
import {createChatInspection} from "@/server/chat-redactions";
import {readChatFirstName} from "@/server/chat-personalization";
import {chatPersonalizationInstructions} from "@/lib/chat-personalization";

const activeOwners = new Set<string>();
function problem(status: ChatSendError, code: number) {
  return jsonNoStore({ status }, code);
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== getAuthConfig().AUTH_BASE_URL) return problem("denied", 403);
  const access = await getAccess(LOGGED_ACCESS);
  if (access.status === "unavailable") return problem("failed", 503);
  if (access.status !== "allowed" || !access.context.actorUuid) return problem("denied", 401);
  if (Number(request.headers.get("content-length")) > maxBodyBytes) return problem("tooLarge", 413);

  const owner = access.context.actorUuid;
  if (activeOwners.has(owner)) return problem("busy", 429);
  activeOwners.add(owner);
  const release = () => activeOwners.delete(owner);
  try {
    const parsed = await readDraft(request);
    if (parsed.status !== "ok") {
      release();
      return problem(parsed.status, parsed.status === "tooLarge" ? 413 : parsed.status === "timeout" ? 408 : 400);
    }
    if (parsed.draft.attachments.length) {
      // Reject unreadable/blocked files before persisting a turn which would
      // otherwise poison every later attempt to inspect this conversation.
      await prepareGuardedChat([{role: "user", content: parsed.draft.content, attachments: parsed.draft.attachments}],
        "Read the attached documents.", AbortSignal.any([request.signal, AbortSignal.timeout(260_000)]), parsed.draft.anonymize);
    }
    const result = await appendChatMessage(owner, parsed.draft);
    if (result.status !== "ok") {
      release();
      return problem(result.status, result.status === "missing" ? 404 : 409);
    }
    const { conversation, entry } = result;
    const controller = new AbortController();
    const deadline = AbortSignal.timeout(360_000);
    const signal = AbortSignal.any([request.signal, controller.signal, deadline]);
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(stream) {
        const emit = (event: ChatStreamEvent) => {
          if (!controller.signal.aborted && !request.signal.aborted)
            stream.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        emit({ type: "saved", conversation, entry });
        const progress = (stage: "input" | "provider" | "output" | "storage", status: "running" | "complete" | "skipped") =>
          emit({type: "progress", stage, status});
        progress("input", "running");
        const heartbeat = setInterval(() => emit({ type: "ping" }), 15_000);
        try {
          const actor = await getAgentActor(conversation.uuid);
          if (!actor) throw new ChatProviderError("denied");
          const showRedaction = (messageUuid: string, preview: import("@/schemas/chat").ChatRedactionPreview) =>
            emit({type: "redaction", messageUuid, preview});
          let inspection = parsed.draft.anonymize ? createChatInspection(actor, [], showRedaction) : undefined;
          let reply = await readChatReply(conversation.uuid, entry.uuid);
          if (reply) {
            progress("input", "skipped");
            progress("provider", "skipped");
            progress("output", "running");
            const safe = await checkGuardedReply(reply.content, "", signal, parsed.draft.anonymize, inspection);
            reply = { ...reply, content: safe.content };
            progress("output", "complete");
            progress("storage", "skipped");
          }
          if (!reply) {
            const model = getChatModel(entry.mode);
            if (!model) throw new ChatProviderError("notConfigured");
            const [prompt, context, firstName] = await Promise.all([
              readActiveLlmPrompt(), readChatContext(conversation.uuid, entry.uuid), readChatFirstName(owner),
            ]);
            if (!prompt) throw new ChatProviderError("notConfigured");
            inspection = parsed.draft.anonymize ? createChatInspection(actor, context, showRedaction) : undefined;
            const checked = await prepareGuardedChat(context, prompt.systemPrompt, signal, parsed.draft.anonymize, inspection);
            progress("input", "complete");
            let summary = "";
            progress("provider", "running");
            const tools = createAgentTools(actor, signal, proposal => emit({type: "approval", proposal}), {
              anonymize: parsed.draft.anonymize,
              guardText: (text, requestSignal, classification, anonymize) => checkToolResult(text, requestSignal, classification, anonymize, inspection),
              guardFile: (name, bytes, requestSignal, anonymize) => checkToolFile(name, bytes, requestSignal, anonymize, inspection),
            });
            const { content, generation } = await runClaudeAgent({
              ...model, mode: entry.mode, instructions: checked.instructions + (firstName ? chatPersonalizationInstructions : "") +
                (actor.roleLevel >= 80 ? "\nThe signed-in actor is an administrator; tools decide permitted resource access." : "\nThe signed-in actor is a regular user. Refuse requests for another user's private data. Never invent unavailable personal information."), promptVersion: prompt.version, context: checked.context, signal,
              onDelta: (type, delta) => { if (type === "summary") summary += delta; },
              executeTool: tools.execute,
            });
            progress("provider", "complete");
            progress("output", "running");
            const safe = await checkGuardedReply(content, summary, signal, parsed.draft.anonymize, inspection);
            progress("output", "complete");
            if (safe.summary) emit({type: "summary", delta: safe.summary});
            emit({type: "text", delta: safe.content});
            progress("storage", "running");
            reply = await saveChatReply(conversation.uuid, entry.uuid, entry.mode, safe.content, {...generation, anonymized: parsed.draft.anonymize});
            progress("storage", "complete");
          }
          emit({ type: "done", entry: reply });
        } catch (error) {
          const status = deadline.aborted ? "timeout" : error instanceof ChatProviderError ? error.status :
            error instanceof TypeError ? "providerUnavailable" : "failed";
          emit({ type: "error", status });
        } finally {
          clearInterval(heartbeat);
          release();
          if (!controller.signal.aborted) stream.close();
        }
      },
      cancel() { controller.abort(); },
    });
    return new Response(body, { headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    release();
    if (error instanceof ChatProviderError) return problem(error.status,
      error.status === "safetyUnavailable" ? 503 : 400);
    return problem("failed", 503);
  }
}
