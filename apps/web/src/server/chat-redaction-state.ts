import "server-only";
import {createCipheriv, createDecipheriv, createHmac, randomBytes} from "node:crypto";
import {z} from "zod";
import {chatRedactionPreviewSchema, type ChatRedactionPreview} from "../schemas/chat.ts";
import type {GuardPart} from "./guardrails.ts";
import {ChatProviderError} from "./claude-chat.ts";

const stateSchema = z.object({
  aliases: z.record(z.string().regex(/^[a-f0-9]{64}$/), z.string().regex(/^\[[A-Z_]+_\d+\]$/)),
  counts: z.record(z.string().regex(/^[A-Z_]+$/), z.number().int().min(0).max(8192)),
}).strict();
export function rewriteChatRedactions(parts: GuardPart[], stored: unknown, secret: string, binding: string) {
  const state = stateSchema.parse(stored ?? {aliases: {}, counts: {}});
  if (Object.keys(state.aliases).length > 8192) throw new ChatProviderError("safetyLimit");
  const previews = new Map<string, ChatRedactionPreview>();
  const safe = parts.map(part => {
    const characters = Array.from(part.text);
    const chunks: string[] = [];
    let cursor = 0;
    const findings = part.findings.map(finding => {
      const canonical = finding.value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
      const hash = createHmac("sha256", secret).update(JSON.stringify(["aegis-alias-v1", binding, finding.entity, canonical])).digest("hex");
      let token = state.aliases[hash];
      if (!token) {
        if (Object.keys(state.aliases).length >= 8192) throw new ChatProviderError("safetyLimit");
        const label = finding.entity === "ORGANIZATION" ? "FIRMA" : finding.entity;
        const ordinal = (state.counts[label] ?? 0) + 1;
        token = `[${label}_${ordinal}]`;
        if (Object.values(state.aliases).includes(token)) throw new Error("Invalid alias registry");
        state.counts[label] = ordinal;
        state.aliases[hash] = token;
      }
      chunks.push(characters.slice(cursor, finding.start).join(""), token);
      cursor = finding.end;
      return {entity: finding.entity, value: finding.value, token};
    });
    chunks.push(characters.slice(cursor).join(""));
    const text = chunks.join("");
    previews.set(part.id, chatRedactionPreviewSchema.parse({content: text, findings}));
    return {id: part.id, text};
  });
  return {state, safe, previews};
}

function key(secret: string) {
  return createHmac("sha256", secret).update("aegis-chat-preview-encryption-v1").digest();
}
export function sealChatPreview(preview: ChatRedactionPreview, secret: string, binding: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  cipher.setAAD(Buffer.from(binding));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(preview), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
export function openChatPreview(value: string, secret: string, binding: string): ChatRedactionPreview {
  if (value.length > 4_000_000) throw new Error("Preview limit exceeded");
  const [version, iv, tag, content, extra] = value.split(".");
  if (version !== "v1" || !iv || !tag || !content || extra) throw new Error("Invalid preview");
  const decipher = createDecipheriv("aes-256-gcm", key(secret), Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(binding));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(content, "base64url")), decipher.final()]).toString("utf8");
  return chatRedactionPreviewSchema.parse(JSON.parse(plaintext));
}
