import "server-only";
import {getDatabase} from "./database.ts";
import {getAuthConfig} from "./auth/config.ts";
import {ChatProviderError} from "./claude-chat.ts";
import {rewriteChatRedactions, sealChatPreview,openChatPreview} from "./chat-redaction-state.ts";
import type {AgentActor} from "./agent-tools.ts";
import type {GuardInspection} from "./guardrails.ts";
import type {ChatRedactionPreview} from "../schemas/chat.ts";

/** Local only: aliases contain keyed digests, original findings use authenticated encryption. */
export function createChatInspection(actor: AgentActor, context: {uuid?: string; role: string;attachments?:{name:string}[]}[],
  emit: (messageUuid: string, preview: ChatRedactionPreview) => void,
  database = getDatabase()): GuardInspection {
  const secret = getAuthConfig().AUTH_SECRET;
  const binding = `${actor.actorUuid}:${actor.conversationUuid}`;
  return {async references(parts) {
    const candidates=[...new Set(parts.flatMap(part=>part.text.match(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi)??[]).map(value=>value.toLowerCase()))];
    if(candidates.length>64)throw new ChatProviderError("safetyLimit");if(!candidates.length)return [];
    const where={uuid:{in:candidates}};
    const rows=await Promise.all([database.file.findMany({where,select:{uuid:true}}),database.agentRecord.findMany({where,select:{uuid:true}}),database.product.findMany({where,select:{uuid:true}})]);
    return [...new Set(rows.flat().map(row=>row.uuid))];
  },async rewrite(parts) {
    const updates: {uuid: string; preview: ChatRedactionPreview}[] = [];
    const safe = await database.$transaction(async tx => {
      if (!await tx.session.findFirst({where: {uuid: actor.sessionUuid, userUuid: actor.actorUuid, expiresAt: {gt: new Date()}}, select: {uuid: true}}))
        throw new ChatProviderError("denied");
      const [row] = await tx.$queryRaw<{redaction_state: unknown}[]>`
        SELECT redaction_state FROM chat_conversation
        WHERE uuid = ${actor.conversationUuid}::uuid AND owner_uuid = ${actor.actorUuid}::uuid FOR UPDATE
      `;
      if (!row) throw new ChatProviderError("denied");
      const rewritten = rewriteChatRedactions(parts, row.redaction_state, secret, binding);
      await tx.chatConversation.update({where: {uuid: actor.conversationUuid}, data: {redactionState: rewritten.state}});
      for (let index = 0; index < context.length; index++) {
        const source = context[index];
        let preview = rewritten.previews.get(`message_${index}`);
        if (!source.uuid || source.role !== "user" || !preview) continue;
        if(source.attachments?.some(file=>file.name.toLowerCase().endsWith('.pdf'))){
          const previous=await tx.chatMessage.findFirst({where:{uuid:source.uuid,conversationUuid:actor.conversationUuid},select:{redactionPreview:true}});
          if(previous?.redactionPreview){const saved=openChatPreview(previous.redactionPreview,secret,`${binding}:${source.uuid}`);if(saved.document)preview={...preview,document:saved.document};}
        }
        const changed = await tx.chatMessage.updateMany({where: {uuid: source.uuid, conversationUuid: actor.conversationUuid, role: "user"},
          data: {redactionPreview: sealChatPreview(preview, secret, `${binding}:${source.uuid}`)}});
        if (changed.count !== 1) throw new ChatProviderError("denied");
        updates.push({uuid: source.uuid, preview});
      }
      return rewritten.safe;
    });
    for (const update of updates) emit(update.uuid, update.preview);
    return safe;
  }};
}
