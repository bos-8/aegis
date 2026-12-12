import "server-only";
import { z } from "zod";
import { streamLines } from "../lib/stream-lines.ts";
import type { ChatGeneration, ChatMode, ChatSendError } from "../schemas/chat.ts";
import type { readChatContext } from "./chat.ts";

export class ChatProviderError extends Error {
  readonly status: ChatSendError;
  constructor(status: ChatSendError) { super(status); this.status = status; }
}

export function getChatModel(mode: ChatMode) {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  const model = (mode === "thinking" ? process.env.ANTHROPIC_MODEL_THINKING : process.env.ANTHROPIC_MODEL_INSTANT)?.trim();
  return key && model ? {key, model} : null;
}

const count = z.number().int().nonnegative();
const usageSchema = z.object({
  input_tokens: count.optional(), output_tokens: count.optional(),
  cache_read_input_tokens: count.optional(), cache_creation_input_tokens: count.optional(),
});
const messageSchema = z.object({id: z.string().min(1), model: z.string().min(1), usage: usageSchema});

type Context = Array<Omit<Awaited<ReturnType<typeof readChatContext>>[number], "uuid">>;

/** Only text returned by the local gate is accepted; no binary/provider file upload path. */
export async function streamClaudeChat({key, model, mode, instructions, promptVersion, context, signal, onDelta}: {
  key: string; model: string; mode: ChatMode; instructions: string; promptVersion: number;
  context: Context; signal: AbortSignal; onDelta: (type: "text" | "summary", delta: string) => void;
}) {
  if (!context.length || context.some(message => message.attachments.length || !message.content.trim())) {
    throw new ChatProviderError("unsupportedFile");
  }
  const outputLimit = 8192;
  const started = performance.now();
  let firstTextMs: number | undefined;
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", cache: "no-store", redirect: "error",
      headers: {"x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json"},
      signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
      body: JSON.stringify({
        model, system: instructions, messages: context.map(({role, content}) => ({role, content})),
        stream: true, max_tokens: outputLimit,
        thinking: {type: mode === "thinking" ? "adaptive" : "disabled"},
        ...(mode === "thinking" && {output_config: {effort: "medium"}}),
      }),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 429) throw new ChatProviderError("providerLimit");
      if (response.status >= 400 && response.status < 500) throw new ChatProviderError("providerRejected");
      throw new ChatProviderError("providerUnavailable");
    }
    const {content, message, usage} = await readClaudeReply(response.body, delta => {
      firstTextMs ??= Math.round(performance.now() - started);
      onDelta("text", delta);
    });
    const totalMs = Math.round(performance.now() - started);
    const input = usage.input_tokens === undefined ? null : usage.input_tokens +
      (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    const output = usage.output_tokens ?? null;
    const generation: ChatGeneration = {
      provider: "anthropic", model: message.model, requestedModel: model, promptVersion, outputLimit,
      effort: mode === "thinking" ? "medium" : "none", summaryMode: null,
      firstTextMs: firstTextMs ?? totalMs, totalMs, serviceTier: null, responseId: message.id,
      usage: {input, output, total: input === null || output === null ? null : input + output,
        cached: usage.cache_read_input_tokens ?? null, cacheWrite: usage.cache_creation_input_tokens ?? null,
        reasoning: null},
    };
    return {content, generation};
  } catch (error) {
    if (error instanceof ChatProviderError || signal.aborted) throw error;
    throw new ChatProviderError("providerUnavailable");
  }
}

/** Require a terminal successful stop reason; partial/error/tool streams never become saved replies. */
export async function readClaudeReply(body: ReadableStream<Uint8Array>, onText: (delta: string) => void) {
  let content = "";
  let data: string[] = [];
  let message: z.infer<typeof messageSchema> | undefined;
  let usage: z.infer<typeof usageSchema> = {};
  let reason: string | null = null;
  for await (const line of streamLines(body)) {
    if (line.length > 128_000) throw new ChatProviderError("providerUnavailable");
    if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    if (data.reduce((size, item) => size + item.length, 0) > 128_000) throw new ChatProviderError("providerUnavailable");
    if (line !== "" || !data.length) continue;
    const event = z.object({type: z.string()}).passthrough().parse(JSON.parse(data.join("\n")));
    data = [];
    if (event.type === "error") throw new ChatProviderError("providerUnavailable");
    if (event.type === "message_start") {
      if (message) throw new ChatProviderError("providerUnavailable");
      message = messageSchema.parse(event.message);
      usage = message.usage;
    } else if (event.type === "content_block_delta") {
      if (!message) throw new ChatProviderError("providerUnavailable");
      const delta = z.object({type: z.string(), text: z.string().optional()}).parse(event.delta);
      // Thinking/signature deltas are not forwarded, logged or persisted.
      if (delta.type === "text_delta") {
        if (typeof delta.text !== "string") throw new ChatProviderError("providerUnavailable");
        content += delta.text;
        if (content.length > 12_000) throw new ChatProviderError("safetyLimit");
        onText(delta.text);
      }
    } else if (event.type === "message_delta") {
      reason = z.object({stop_reason: z.string().nullish()}).parse(event.delta).stop_reason ?? reason;
      if (event.usage) usage = {...usage, ...usageSchema.parse(event.usage)};
    } else if (event.type === "message_stop") {
      if (message && content.trim() && ["end_turn", "stop_sequence", "refusal"].includes(reason ?? "")) {
        return {content, message, usage};
      }
      throw new ChatProviderError("incomplete");
    }
  }
  throw new ChatProviderError("incomplete");
}
