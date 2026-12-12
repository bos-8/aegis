import "server-only";
import {getAuthConfig} from "./auth/config.ts";

/** Read bounded same-origin JSON without echoing rejected payloads. */
export async function readAgentJson(request: Request) {
  if (request.headers.get("origin") !== getAuthConfig().AUTH_BASE_URL ||
      !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new Error("Invalid request");
  if (!request.body) throw new Error("Missing body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {for (;;) {const {value, done} = await reader.read(); if (done) break;
        length += value.byteLength; if (length > 64 * 1024) throw new Error("Body budget exceeded"); chunks.push(value);}})(),
      new Promise<never>((_, reject) => {timer = setTimeout(() => reject(new Error("Body deadline")), 5000); timer.unref();}),
    ]);
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { clearTimeout(timer); await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}
