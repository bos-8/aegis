import "server-only";
import { z } from "zod";
import { ChatProviderError } from "./claude-chat.ts";
import type { readChatContext } from "./chat.ts";
import { chatAttachmentLimit, chatDocumentTextLimit, chatAttachmentMime } from "../schemas/chat.ts";

type Context = Array<Omit<Awaited<ReturnType<typeof readChatContext>>[number], "uuid"> & {uuid?: string}>;
type Part = {id: string; text: string; classification: "ai_allowed" | "internal_only"; direction: "input" | "output" | "retrieval" | "system";
  attachments?: {name: string; content: string}[]};
const findingSchema = z.object({
  entity: z.enum(["PERSON", "ORGANIZATION", "EMAIL", "PHONE", "ADDRESS", "PESEL", "IBAN", "ACCOUNT", "IDENTIFIER", "DATE_OF_BIRTH"]),
  value: z.string().min(1).max(12_000), placeholder: z.string().regex(/^\[[A-Z_]+_\d+\]$/),
  start: z.number().int().nonnegative(), end: z.number().int().positive(),
  source_start:z.number().int().nonnegative().optional(),source_end:z.number().int().positive().optional(),
}).strict();
const partSchema = z.object({id: z.string(), text: z.string(), findings: z.array(findingSchema).max(4096).default([]),
  masks:z.array(z.object({entity:z.string(),source_start:z.number().int().nonnegative(),source_end:z.number().int().positive()}).strict()).max(4096).default([])}).strict();
export type GuardPart = z.infer<typeof partSchema>;
export type GuardInspection = {rewrite: (parts: GuardPart[]) => Promise<{id: string; text: string}[]>;
  references?: (parts: {text: string}[]) => Promise<string[]>};
const resultSchema = z.object({
  status: z.enum(["allow", "block"]), reason: z.enum(["checked", "classification", "injection"]),
  parts: z.array(partSchema).max(16),
  redactions: z.record(z.string(), z.number().int().nonnegative()), policy_version: z.literal("local-v1"),
}).strict();

/** Fail closed. Only a loopback service can receive the original local text. */
async function screen(parts: Part[], signal: AbortSignal, anonymize = true, inspection?: GuardInspection, sourceSpans=false) {
  const token = process.env.GUARDRAILS_API_TOKEN;
  if (!token || !/^[A-Za-z0-9_-]{32,512}$/.test(token) || token.includes("CHANGE_ME")) {
    throw new ChatProviderError("safetyUnavailable");
  }
  if (parts.length > 16 || parts.some(part => part.text.length > chatDocumentTextLimit) ||
      parts.reduce((total, part) => total + part.text.length, 0) > 2 * chatDocumentTextLimit) {
    throw new ChatProviderError("safetyLimit");
  }
  let url: URL;
  try {
    url = new URL(process.env.GUARDRAILS_URL || "http://127.0.0.1:8012");
    if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error();
  } catch { throw new ChatProviderError("safetyUnavailable"); }
  let phase = "http";
  try {
    const references=inspection?.references?await inspection.references(parts):[];
    const response = await fetch(new URL("/v1/screen", url), {
      method: "POST", cache: "no-store", redirect: "error",
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
      body: JSON.stringify({parts, anonymize, ...(sourceSpans&&{include_source_spans:true}), ...(references.length&&{references}), ...(inspection && anonymize && {include_findings: true})}), signal: AbortSignal.any([signal, AbortSignal.timeout(260_000)]),
    });
    if (!response.ok) throw new ChatProviderError(response.status === 400 ? "safetyUnsupportedFile" :
      [413, 422].includes(response.status) ? "safetyLimit" : "safetyUnavailable");
    phase = "contract";
    const checked = resultSchema.parse(await response.json());
    if (checked.status !== "allow") throw new ChatProviderError("safetyBlocked");
    if (checked.reason !== "checked" || checked.parts.length !== parts.length ||
        checked.parts.some((part, index) => part.id !== parts[index].id)) throw new Error();
    phase = "findings";
    for (const part of checked.parts) {
      const characters = Array.from(part.text);
      let end = 0;
      for (const finding of part.findings) {
        if (finding.start < end || finding.end > characters.length ||
            characters.slice(finding.start, finding.end).join("") !== finding.placeholder ||
            !finding.placeholder.startsWith(`[${finding.entity}_`)) throw new Error("Invalid local finding");
        end = finding.end;
      }
    }
    phase = "registry";
    return inspection && anonymize ? await inspection.rewrite(checked.parts) : checked.parts.map(({id, text}) => ({id, text}));
  } catch (error) {
    if (error instanceof ChatProviderError || signal.aborted) throw error;
    console.error("[guardrails] local screening failed", {phase, name: error instanceof Error ? error.name : "unknown"});
    throw new ChatProviderError("safetyUnavailable");
  }
}

/** Local document preflight only. Its raw findings never enter provider context. */
export async function inspectDocumentText(text:string,signal:AbortSignal){
  let captured:GuardPart|undefined;
  await screen([{id:"document",text,classification:"ai_allowed",direction:"retrieval"}],signal,true,
    {rewrite:async parts=>{captured=parts[0];return parts.map(({id,text})=>({id,text}));}},true);
  if(!captured)throw new ChatProviderError("safetyUnavailable");
  const original=Array.from(text);let end=0;
  for(const mask of captured.masks){
    if(mask.source_start<end||mask.source_end>original.length||mask.source_end<=mask.source_start)throw new ChatProviderError("safetyUnavailable");end=mask.source_end;
  }
  for(const finding of captured.findings){
    if(finding.source_start===undefined||finding.source_end===undefined||original.slice(finding.source_start,finding.source_end).join("")!==finding.value)throw new ChatProviderError("safetyUnavailable");
  }
  return captured;
}

/** Scan the whole outbound context, including history, filenames and text attachments. */
export async function prepareGuardedChat(context: Context, instructions: string, signal: AbortSignal, anonymize = true, inspection?: GuardInspection) {
  const parts: Part[] = [{id: "system", text: instructions, classification: "ai_allowed", direction: "system"}];
  let attachmentBytes = 0;
  let attachmentCount = 0;
  const drafts = context.map((message, index) => {
    const attachments = message.attachments.map(attachment => {
      if (!chatAttachmentMime(attachment.name)) throw new ChatProviderError("safetyUnsupportedFile");
      attachmentBytes += attachment.content.byteLength;
      attachmentCount++;
      if (!attachment.content.byteLength || attachment.content.byteLength > chatAttachmentLimit ||
          attachmentBytes > 3 * chatAttachmentLimit || attachmentCount > 12) throw new ChatProviderError("safetyLimit");
      return {name: attachment.name, content: Buffer.from(attachment.content).toString("base64")};
    });
    parts.push({id: `message_${index}`, text: message.content, attachments, classification: "ai_allowed", direction: message.role === "assistant" ? "output" : "input"});
    return {role: message.role, content: message.content, attachments: []};
  });
  const checked = await screen(parts, signal, anonymize, inspection);
  return {instructions: checked[0].text, context: drafts.map((draft, index) => ({...draft, content: checked[index + 1].text}))};
}

/** Responses are buffered until local inspection completes; no unchecked delta reaches the UI. */
export async function checkGuardedReply(content: string, summary: string, signal: AbortSignal, anonymize = true, inspection?: GuardInspection) {
  const parts: Part[] = [{id: "reply", text: content, classification: "ai_allowed", direction: "output"}];
  if (summary) parts.push({id: "summary", text: summary, classification: "ai_allowed", direction: "output"});
  const checked = await screen(parts, signal, anonymize, inspection);
  return {content: checked[0].text, summary: checked[1]?.text || ""};
}

/** Every tool result crosses the local retrieval gate before the next provider request. */
export async function checkToolResult(text: string, signal: AbortSignal, classification: "ai_allowed" | "internal_only" = "ai_allowed", anonymize = true, inspection?: GuardInspection) {
  return (await screen([{id: "tool_result", text, classification, direction: "retrieval"}], signal, anonymize, inspection))[0].text;
}

export async function checkToolFile(name: string, content: Uint8Array, signal: AbortSignal, anonymize = true, inspection?: GuardInspection) {
  return (await screen([{id: "tool_file", text: "", classification: "ai_allowed", direction: "retrieval",
    attachments: [{name, content: Buffer.from(content).toString("base64")}]}], signal, anonymize, inspection))[0].text;
}
