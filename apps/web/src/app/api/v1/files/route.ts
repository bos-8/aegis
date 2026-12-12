import {LOGGED_ACCESS} from "@/schemas/access";
import {getAccess} from "@/server/auth/access";
import {getAuthConfig} from "@/server/auth/config";
import {createDocument} from "@/server/file-catalog";
import {MAX_FILE_UPLOAD_BYTES} from "@/schemas/file-upload";
import {jsonNoStore} from "@/server/http";

const active = new Set<string>();
export async function POST(request: Request) {
  if (request.headers.get("origin") !== getAuthConfig().AUTH_BASE_URL) return jsonNoStore({status:"denied"},403);
  const access = await getAccess(LOGGED_ACCESS);
  if (access.status !== "allowed" || !access.context.actorUuid) return jsonNoStore({status:"denied"},401);
  const owner = access.context.actorUuid;
  if (active.has(owner)) return jsonNoStore({status:"busy"},429);
  if (request.headers.get("content-type") !== "application/octet-stream" || Number(request.headers.get("content-length")) > MAX_FILE_UPLOAD_BYTES)
    return jsonNoStore({status:"invalid"},400);
  let name: string;
  try {name = decodeURIComponent(request.headers.get("x-file-name") ?? "").normalize("NFC").trim();} catch {return jsonNoStore({status:"invalid"},400);}
  if (!name || name.length > 255 || name === "." || name === ".." || /[\\/\p{Cc}]/u.test(name)) return jsonNoStore({status:"invalid"},400);
  const reader = request.body?.getReader();
  if (!reader) return jsonNoStore({status:"invalid"},400);
  active.add(owner);
  let expired = false;
  const timer = setTimeout(() => {expired = true; void reader.cancel().catch(() => undefined);},30_000);
  try {
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const {value,done} = await reader.read();if(done)break;
      length += value.byteLength;
      if (length > MAX_FILE_UPLOAD_BYTES) return jsonNoStore({status:"tooLarge"},413);
      chunks.push(value);
    }
    if (expired || length === 0) return jsonNoStore({status:"invalid"},400);
    await createDocument(name,new Uint8Array(Buffer.concat(chunks,length)),owner);
    return jsonNoStore({status:"ok"});
  } catch {return jsonNoStore({status:"failed"},503);}
  finally {clearTimeout(timer);active.delete(owner);await reader.cancel().catch(() => undefined);reader.releaseLock();}
}
