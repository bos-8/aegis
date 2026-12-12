import { z } from "zod";

export const chatModeSchema = z.enum(["instant", "thinking"]);
export const chatTitleSchema = z.string().trim().min(1).max(120);
export const chatMessageLimit = 8000;
export const chatAttachmentLimit = 20 * 1024 * 1024;
export const chatDocumentTextLimit = 120_000;
export const chatDocumentPageLimit = 200;
export const chatAttachmentCount = 3;
export const chatHistoryPageSize = 30;
export const chatAttachmentMimeTypes: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".csv": "text/csv",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".json": "application/json",
};

export function chatAttachmentMime(name: string) {
  return chatAttachmentMimeTypes[/\.[^.]+$/.exec(name.toLowerCase())?.[0] ?? ""];
}

export type ChatMode = z.infer<typeof chatModeSchema>;
export type ChatSummary = { uuid: string; title: string; mode: ChatMode; updatedAt: Date };

const count = z.number().int().nonnegative();
export const chatGenerationSchema = z.object({
  anonymized: z.boolean().optional(),
  provider: z.enum(["openai", "anthropic"]).optional(),
  model: z.string(),
  requestedModel: z.string(),
  effort: z.enum(["none", "medium"]),
  summaryMode: z.literal("auto").nullable(),
  promptVersion: count,
  outputLimit: count,
  firstTextMs: count,
  totalMs: count,
  serviceTier: z.string().nullable(),
  responseId: z.string().nullable(),
  usage: z.object({
    input: count.nullable(), output: count.nullable(), total: count.nullable(),
    cached: count.nullable(), cacheWrite: count.nullable(), reasoning: count.nullable(),
  }).nullable(),
});

export type ChatGeneration = z.infer<typeof chatGenerationSchema>;
export type ChatMessage = {
  demoRed?: boolean;
  redaction?: ChatRedactionPreview;
  uuid: string;
  role: "user" | "assistant";
  mode: ChatMode;
  content: string;
  createdAt: Date;
  attachments: { uuid: string; name: string; size: number }[];
  generation?: ChatGeneration | null;
};

export type ChatSendError = "invalid" | "denied" | "missing" | "failed" | "limit" | "tooLarge" |
  "unsupportedFile" | "notConfigured" | "providerUnavailable" | "providerRejected" | "providerLimit" |
  "incomplete" | "timeout" | "busy" | "safetyBlocked" | "safetyUnavailable" | "safetyLimit" | "safetyUnsupportedFile";

export type ChatStreamEvent =
  | { type: "redaction"; messageUuid: string; preview: ChatRedactionPreview }
  | { type: "progress"; stage: ChatProcessingStage; status: "running" | "complete" | "skipped" }
  | { type: "approval"; proposal: import("./agent-tools.ts").AgentProposal }
  | { type: "saved"; conversation: ChatSummary; entry: ChatMessage }
  | { type: "text" | "summary"; delta: string }
  | { type: "done"; entry: ChatMessage }
  | { type: "error"; status: ChatSendError }
  | { type: "ping" };

export const chatProcessingStages = ["input", "provider", "output", "storage"] as const;
export type ChatProcessingStage = typeof chatProcessingStages[number];

export const documentPreviewSchema=z.object({
  name:z.string().min(1).max(255),source:z.string().max(chatDocumentTextLimit),
  masks:z.array(z.object({entity:z.string(),start:z.number().int().nonnegative(),end:z.number().int().positive(),token:z.string().regex(/^\[(?:[A-Z_]+_\d+|SECRET_REMOVED)\]$/)}).strict()).max(4096),
}).strict();
export type DocumentPreview=z.infer<typeof documentPreviewSchema>;
export const chatRedactionPreviewSchema = z.object({
  content: z.string().max(400_000),
  findings: z.array(z.object({entity: z.string().regex(/^[A-Z_]{1,40}$/), value: z.string().min(1).max(12_000),
    token: z.string().regex(/^\[[A-Z_]+_\d+\]$/)}).strict()).max(4096),
  document:documentPreviewSchema.optional(),
}).strict();
export type ChatRedactionPreview = z.infer<typeof chatRedactionPreviewSchema>;
