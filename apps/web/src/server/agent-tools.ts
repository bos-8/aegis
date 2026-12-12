import "server-only";
import {historyPage} from "./agent-history.ts";
import {createHash} from "node:crypto";
import {z} from "zod";
import type {Prisma, PrismaClient} from "@modulon-poc/database";
import {getDatabase} from "./database.ts";
import {getFileStore} from "./files.ts";
import {deleteDocument} from "./file-catalog.ts";
import {checkToolFile, checkToolResult} from "./guardrails.ts";
import {ChatProviderError} from "./claude-chat.ts";
import {toolNameSchema, toolSchemas, writeToolSchema, deleteToolSchema, type AgentProposal} from "../schemas/agent-tools.ts";

export type AgentActor = {actorUuid: string; sessionUuid: string; conversationUuid: string; roleLevel: number};
class Denied extends Error {}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? String(item) : item));
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,item]) => [key, canonical(item)])) : value;
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(plain(value)))).digest("hex");
const proposalView = (row: {uuid: string; tool: string; arguments: unknown; snapshot: unknown; expiresAt: Date}): AgentProposal => ({
  uuid: row.uuid, tool: row.tool, arguments: plain(row.arguments), snapshot: plain(row.snapshot), expiresAt: row.expiresAt.toISOString(),
});

type Dependencies = {
  anonymize?: boolean;
  database?: PrismaClient; storage?: ReturnType<typeof getFileStore>; deleteFile?: typeof deleteDocument;
  guardText?: typeof checkToolResult; guardFile?: typeof checkToolFile;
};

/** Actor/session/role come from the server, never from model arguments. */
export function createAgentTools(actor: AgentActor, signal: AbortSignal, onProposal: (proposal: AgentProposal) => void = () => {}, deps: Dependencies = {}) {
  const db = deps.database ?? getDatabase();
  const administrator = actor.roleLevel >= 80;
  const recordScope = administrator ? {} : {ownerUuid: actor.actorUuid};
  const fileScope = administrator ? {} : {createdByUuid: actor.actorUuid};
  const guard: typeof checkToolResult = (text, requestSignal, classification = "ai_allowed") =>
    (deps.guardText ?? checkToolResult)(text, requestSignal, classification, deps.anonymize ?? true);
  const guardFile: typeof checkToolFile = (name, bytes, requestSignal) =>
    (deps.guardFile ?? checkToolFile)(name, bytes, requestSignal, deps.anonymize ?? true);
  async function authorize(client: Prisma.TransactionClient = db) {
    if (signal.aborted) throw signal.reason;
    if (!z.uuid().safeParse(actor.actorUuid).success || !z.uuid().safeParse(actor.sessionUuid).success ||
        !z.uuid().safeParse(actor.conversationUuid).success) throw new Denied();
    const [session, chat] = await Promise.all([
      client.session.findFirst({where: {uuid: actor.sessionUuid, userUuid: actor.actorUuid, expiresAt: {gt: new Date()}}, select: {uuid: true}}),
      client.chatConversation.findFirst({where: {uuid: actor.conversationUuid, ownerUuid: actor.actorUuid}, select: {uuid: true}}),
    ]);
    if (!session || !chat) throw new Denied();
  }
  async function target(client: Prisma.TransactionClient, collection: string, uuid: string) {
    const row = collection === "records"
      ? await client.agentRecord.findFirst({where: {uuid, ...recordScope}})
      : await client.file.findFirst({where: {uuid, deletingAt: null, ...fileScope}, include: {versions: {orderBy: {version: "desc"}, take: 1}}});
    if (!row) throw new Denied();
    return row;
  }
  async function snapshot(collection: string, uuid?: string, expectedVersion?: number, client: Prisma.TransactionClient = db) {
    if (!uuid) return null;
    const row = await target(client, collection, uuid);
    const version = "versions" in row ? row.versions[0]?.version : row.version;
    if (expectedVersion !== undefined && expectedVersion !== version) throw new Denied();
    return {hash: fingerprint(row), target: {uuid: row.uuid, name: "name" in row ? row.name : row.title,
      ownerUuid: "createdByUuid" in row ? row.createdByUuid : row.ownerUuid, version}};
  }
  async function propose(name: "database_write" | "database_delete", input: unknown) {
    const args = name === "database_write" ? writeToolSchema.parse(input) : deleteToolSchema.parse(input);
    if (name === "database_write" && args.collection === "records" && Boolean(args.uuid) !== Boolean(args.expectedVersion)) throw new Denied();
    const current = await snapshot(args.collection, args.uuid, "expectedVersion" in args ? args.expectedVersion : undefined);
    const row = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT uuid FROM chat_conversation WHERE uuid = ${actor.conversationUuid}::uuid FOR UPDATE`;
      if (await tx.agentApproval.count({where: {ownerUuid: actor.actorUuid, status: "pending", expiresAt: {gt: new Date()}}}) >= 20) throw new Denied();
      return tx.agentApproval.create({data: {ownerUuid: actor.actorUuid, sessionUuid: actor.sessionUuid,
        conversationUuid: actor.conversationUuid, tool: name, arguments: plain(args),
        ...(current && {snapshot: plain(current)}), expiresAt: new Date(Date.now() + 10 * 60_000)}});
    });
    onProposal(proposalView(row));
    return {status: "confirmation_required", approvalUuid: row.uuid};
  }
  async function execute(name: string, input: unknown): Promise<{content: string; isError: boolean}> {
    try {
      await authorize();
      const validName = toolNameSchema.parse(name);
      const args = toolSchemas[validName].parse(input);
      if (validName === "database_write" || validName === "database_delete") {
        return {content: JSON.stringify(await propose(validName, args)), isError: false};
      }
      let result: unknown;
      if (validName === "database_read") {
        const query = toolSchemas.database_read.parse(args);
        const take = query.limit ?? 5;
        if (query.collection === "history") {
          const rows=await historyPage(db,[actor.actorUuid],false,query);
          if(query.uuid&&!rows.length)throw new Denied();
          result={status:"ok",collection:"history",rows};
        } else if (query.collection === "records") {
          const rows = await db.agentRecord.findMany({where: {...recordScope, ...(query.uuid && {uuid: query.uuid}), classification: "ai_allowed"}, take, skip:query.offset,
            orderBy: {updatedAt: "desc"}, select: {uuid: true, title: true, content: true, version: true, classification: true}});
          result = {status: "ok", collection: "records", rows};
        } else if (query.collection === "files") {
          const rows = await db.file.findMany({where: {...fileScope, aiClassification: "ai_allowed", deletingAt: null, ...(query.uuid && {uuid: query.uuid})}, take, skip:query.offset,
            orderBy: {updatedAt: "desc"}, select: {uuid: true, name: true, aiClassification: true,
              versions: {orderBy: {version: "desc"}, take: 1, select: {version: true, size: true}}}});
          result = {status: "ok", collection: "files", rows: plain(rows)};
        } else {
          result = {status: "ok", collection: "products", rows: plain(await db.product.findMany({where: {...fileScope, ...(query.uuid && {uuid: query.uuid})}, take, skip:query.offset,
            orderBy: {updatedAt: "desc"}, select: {uuid: true, code: true, name: true, price: true, currency: true, status: true}}))};
        }
      } else {
        const query = toolSchemas.s3_read.parse(args);
        const file = await db.file.findFirst({where: {uuid: query.fileUuid, deletingAt: null, ...fileScope},
          select: {uuid: true, aiClassification: true, versions: {where: query.version ? {version: query.version} : {}, orderBy: {version: "desc"}, take: 1,
            select: {seaweedUuid: true, size: true, fileName: true, version: true}}, name: true}});
        if (!file) throw new Denied();
        if (file.aiClassification !== "ai_allowed") return {content: '{"status":"blocked","reason":"internal_only"}', isError: true};
        const version = file.versions[0];
        if (!version || version.size < BigInt(1) || version.size > BigInt(2 * 1024 * 1024)) throw new Denied();
        const bytes = await (deps.storage ?? getFileStore()).get(version.seaweedUuid, 2 * 1024 * 1024);
        const text = await guardFile(version.fileName ?? file.name, bytes, signal);
        result = {status: "ok", fileUuid: file.uuid, version: version.version, text};
      }
      const serialized = JSON.stringify(result);
      if (serialized.length > 12_000) return {content: '{"status":"too_large","hint":"Read one UUID or use limit=1"}', isError: true};
      // The server owns this JSON envelope, UUIDs, enum values and numeric metadata.
      // Screen every selected user-controlled field separately; classifying JSON
      // syntax as prose causes false positives and masking it can corrupt tool IDs.
      // S3 text has already crossed guardFile above, including local extraction.
      if (validName === "database_read") {
        const rows = (result as {rows: Record<string, unknown>[]}).rows;
        for (const row of rows) {
          if(Array.isArray(row.attachments))for(const attachment of row.attachments){
            attachment.name=await guard(attachment.name,signal);
          }
          for (const field of ["title", "content", "name", "code"]) {
            if (typeof row[field] === "string" && row[field]) row[field] = await guard(row[field], signal);
          }
        }
      }
      const checked = JSON.stringify(result);
      if (checked.length > 12_000) throw new ChatProviderError("safetyLimit");
      return {content: checked, isError: false};
    } catch (error) {
      if (error instanceof ChatProviderError || signal.aborted) throw error;
      return {content: JSON.stringify({status: error instanceof Denied ? "denied" : error instanceof z.ZodError ? "invalid" : "unavailable"}), isError: true};
    }
  }
  async function listApprovals() {
    await authorize();
    return (await db.agentApproval.findMany({where: {ownerUuid: actor.actorUuid, sessionUuid: actor.sessionUuid,
      conversationUuid: actor.conversationUuid, status: "pending", expiresAt: {gt: new Date()}}, orderBy: {createdAt: "asc"}, take: 20})).map(proposalView);
  }
  async function decide(uuid: string, decision: "approve" | "reject") {
    try {
      await authorize();
      const outcome = await db.$transaction(async tx => {
        await authorize(tx);
        const scope = {uuid, ownerUuid: actor.actorUuid, sessionUuid: actor.sessionUuid, conversationUuid: actor.conversationUuid};
        const claimed = await tx.agentApproval.updateMany({where: {...scope, status: "pending", expiresAt: {gt: new Date()}},
          data: {status: decision === "reject" ? "rejected" : "executing", processedAt: new Date()}});
        if (claimed.count !== 1) {
          const old = await tx.agentApproval.findFirst({where: scope, select: {status: true}});
          return {status: old?.status === "applied" ? "applied" : "denied"};
        }
        if (decision === "reject") return {status: "rejected"};
        const row = await tx.agentApproval.findUniqueOrThrow({where: {uuid}});
        const args = row.tool === "database_write" ? writeToolSchema.parse(row.arguments) : deleteToolSchema.parse(row.arguments);
        if (args.uuid) {
          if (args.collection === "records") await tx.$queryRaw`SELECT uuid FROM agent_record WHERE uuid = ${args.uuid}::uuid FOR UPDATE`;
          else await tx.$queryRaw`SELECT uuid FROM "file" WHERE uuid = ${args.uuid}::uuid FOR UPDATE`;
        }
        const current = await snapshot(args.collection, args.uuid, "expectedVersion" in args ? args.expectedVersion : undefined, tx);
        if (fingerprint(current) !== fingerprint(row.snapshot)) throw new Denied();
        if (row.tool === "database_delete" && args.collection === "files") return {status: "file_pending", args, snapshot: current};
        let result: unknown;
        if (row.tool === "database_write") {
          const write = writeToolSchema.parse(args);
          if (write.collection === "file_policy") {
            const changed = await tx.file.updateMany({where: {uuid: write.uuid, ...fileScope, deletingAt: null},
              data: {aiClassification: write.classification, updatedByUuid: actor.actorUuid}});
            if (changed.count !== 1) throw new Denied();
            result = {status: "ok", uuid: write.uuid};
          } else if (write.uuid) {
            const changed = await tx.agentRecord.updateMany({where: {uuid: write.uuid, version: write.expectedVersion, ...recordScope},
              data: {title: write.title, content: write.content, classification: write.classification, version: {increment: 1}}});
            if (changed.count !== 1) throw new Denied();
            result = {status: "ok", uuid: write.uuid};
          } else {
            result = {status: "ok", ...await tx.agentRecord.create({data: {ownerUuid: actor.actorUuid, title: write.title,
              content: write.content, classification: write.classification}, select: {uuid: true}})};
          }
        } else {
          const remove = deleteToolSchema.parse(args);
          const changed = await tx.agentRecord.deleteMany({where: {uuid: remove.uuid, version: remove.expectedVersion, ...recordScope}});
          if (changed.count !== 1) throw new Denied();
          result = {status: "ok", uuid: remove.uuid};
        }
        await tx.agentApproval.update({where: {uuid}, data: {status: "applied", result: plain(result)}});
        return {status: "applied"};
      });
      if (outcome.status !== "file_pending") return outcome;
      // Single-use claim is committed before the existing durable S3 deletion.
      // A crash/ambiguous failure never retries a destructive operation automatically.
      try {
        const file = await db.file.findFirst({where: {uuid: outcome.args!.uuid, ...fileScope}, select: {status: true}});
        if (!file) throw new Denied();
        const result = await (deps.deleteFile ?? deleteDocument)({uuid: outcome.args!.uuid!, expectedStatus: file.status,
          expectedVersion: outcome.snapshot!.target.version}, actor.actorUuid, administrator ? undefined : actor.actorUuid);
        await db.agentApproval.update({where: {uuid}, data: {status: result.status === "ok" ? "applied" : "failed", result: plain(result)}});
        return {status: result.status === "ok" ? "applied" : "failed"};
      } catch {
        await db.agentApproval.updateMany({where: {uuid, status: "executing"}, data: {status: "failed"}});
        return {status: "failed"};
      }
    } catch { return {status: "denied"}; }
  }
  return {execute, listApprovals, decide};
}
