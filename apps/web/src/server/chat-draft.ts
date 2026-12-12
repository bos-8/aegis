import {z} from "zod";
import {chatAttachmentCount,chatAttachmentLimit,chatAttachmentMime,chatMessageLimit,chatModeSchema} from "../schemas/chat.ts";

export const maxBodyBytes = chatAttachmentCount * chatAttachmentLimit + 64 * 1024;
const draftSchema = z.object({
  uuid: z.uuid().optional(), requestUuid: z.uuidv4(), mode: chatModeSchema,
  content: z.string().trim().max(chatMessageLimit),
  anonymize: z.literal("true").default("true").transform(() => true),
});

export async function readDraft(request: Request) {
  const contentType = request.headers.get("content-type");
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) return { status: "invalid" } as const;
  const reader = request.body?.getReader();
  if (!reader) return { status: "invalid" } as const;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => undefined);
  }, 30_000);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) {
        await reader.cancel().catch(() => undefined);
        return { status: "tooLarge" } as const;
      }
      chunks.push(value);
    }
  } catch {
    return { status: "invalid" } as const;
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
  if (timedOut) return { status: "timeout" } as const;
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(Buffer.concat(chunks, length)), {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    return { status: "invalid" } as const;
  }
  const parsed = draftSchema.safeParse({
    uuid: form.get("uuid") ?? undefined, requestUuid: form.get("requestUuid"),
    mode: form.get("mode"), content: form.get("content"), anonymize: form.get("anonymize") ?? undefined,
  });
  const files = form.getAll("attachments");
  if (!parsed.success || files.length > chatAttachmentCount || (!parsed.data.content && !files.length))
    return { status: "invalid" } as const;
  const attachments = [];
  for (const file of files) {
    if (!(file instanceof File) || !file.size) return { status: "invalid" } as const;
    if (file.size > chatAttachmentLimit) return { status: "tooLarge" } as const;
    const name = file.name.normalize("NFC").trim();
    if (!name || name.length > 255 || name === "." || name === ".." || /[\\/\p{Cc}]/u.test(name))
      return { status: "invalid" } as const;
    if (!chatAttachmentMime(name)) return { status: "unsupportedFile" } as const;
    attachments.push({ name, size: file.size, content: new Uint8Array(await file.arrayBuffer()) });
  }
  return { status: "ok", draft: { ...parsed.data, attachments } } as const;
}

