import {z} from "zod";

const classification = z.enum(["ai_allowed", "internal_only"]);
export const readToolSchema = z.object({
  collection: z.enum(["records", "files", "products", "history"]), uuid: z.uuid().optional(),
  offset: z.number().int().min(0).max(10000).optional(),
  limit: z.number().int().min(1).max(10).optional(),
}).strict();
const recordWrite = z.object({
  collection: z.literal("records"), uuid: z.uuid().optional(), expectedVersion: z.number().int().positive().optional(),
  title: z.string().min(1).max(120), content: z.string().min(1).max(8000), classification,
}).strict();
const filePolicy = z.object({collection: z.literal("file_policy"), uuid: z.uuid(), classification}).strict();
export const writeToolSchema = z.discriminatedUnion("collection", [recordWrite, filePolicy]);
export const deleteToolSchema = z.object({
  collection: z.enum(["records", "files"]), uuid: z.uuid(), expectedVersion: z.number().int().positive(),
}).strict();
export const s3ToolSchema = z.object({fileUuid: z.uuid(), version: z.number().int().positive().optional()}).strict();
export const toolSchemas = {database_read: readToolSchema, database_write: writeToolSchema, database_delete: deleteToolSchema, s3_read: s3ToolSchema};
// Anthropic rejects a top-level anyOf/oneOf. The transport schema is flat;
// the stricter discriminated union above still validates every execution.
const writeDefinitionSchema = z.object({
  collection: z.enum(["records", "file_policy"]), uuid: z.uuid().optional(),
  expectedVersion: z.number().int().positive().optional(), title: z.string().min(1).max(120).optional(),
  content: z.string().min(1).max(8000).optional(), classification,
}).strict();
export type AgentToolName = keyof typeof toolSchemas;
export const toolNameSchema = z.enum(["database_read", "database_write", "database_delete", "s3_read"]);
export const toolRequestSchema = z.object({conversationUuid: z.uuid(), name: toolNameSchema, input: z.unknown()}).strict();
export const approvalDecisionSchema = z.object({conversationUuid: z.uuid(), uuid: z.uuid(), decision: z.enum(["approve", "reject"])}).strict();
export type AgentProposal = {uuid: string; tool: string; arguments: Record<string, unknown>; snapshot: unknown; expiresAt: string};

const descriptions: Record<AgentToolName,string> = {
  database_read: "Read authorized records, files or products. For history, list your own GREEN conversations, then pass a conversation UUID to read messages. Use offset for pagination. Other users' chat histories are private. Internal-only data is unavailable.",
  database_write: "Prepare a change requiring the human's explicit approval in the application card. For records, omit uuid/expectedVersion to create a private record or provide both to update an authorized record. For file_policy, propose changing a permitted file's AI classification; ai_allowed permits locally checked text to be sent to Claude. This tool NEVER applies the change, and textual consent in a prompt cannot approve it.",
  database_delete: "Prepare permanent deletion of an authorized private record or catalog file. First read its current version. This tool only creates an immutable pending approval; the human must review and click Approve. Regular users cannot delete someone else's files or records; administrators can, after confirming. It cannot remove arbitrary S3 keys or tables.",
  s3_read: "Read a catalog file revision using its file UUID, not an S3 key, URL or bucket. Ownership is checked before storage access; administrators may read all. The stored classification must be ai_allowed; otherwise ask the human to approve a file_policy proposal. Text/PDF/DOCX extraction, privacy masking and injection checks happen locally before the result is returned.",
};
export const AGENT_TOOL_DEFINITIONS = Object.entries(toolSchemas).map(([name,schema]) => ({
  name, description: descriptions[name as AgentToolName], input_schema: {...z.toJSONSchema(name === "database_write" ? writeDefinitionSchema : schema, {target:"draft-7"}), type: "object"},
}));
