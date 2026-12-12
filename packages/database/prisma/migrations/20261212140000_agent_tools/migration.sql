CREATE TYPE "AgentDataClassification" AS ENUM ('ai_allowed', 'internal_only');
CREATE TYPE "AgentApprovalStatus" AS ENUM ('pending', 'executing', 'applied', 'rejected', 'failed');
ALTER TABLE "file" ADD COLUMN "ai_classification" "AgentDataClassification" NOT NULL DEFAULT 'internal_only';
CREATE TABLE "agent_record" (
 "uuid" UUID PRIMARY KEY DEFAULT uuidv7(), "owner_uuid" UUID NOT NULL REFERENCES "user"("uuid") ON DELETE CASCADE,
 "title" VARCHAR(120) NOT NULL, "content" VARCHAR(8000) NOT NULL,
 "classification" "AgentDataClassification" NOT NULL DEFAULT 'internal_only', "version" INTEGER NOT NULL DEFAULT 1,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "agent_record_owner_uuid_updated_at_idx" ON "agent_record"("owner_uuid", "updated_at");
CREATE TABLE "agent_approval" (
 "uuid" UUID PRIMARY KEY DEFAULT uuidv7(), "owner_uuid" UUID NOT NULL REFERENCES "user"("uuid") ON DELETE CASCADE,
 "session_uuid" UUID NOT NULL, "conversation_uuid" UUID NOT NULL,
 "tool" VARCHAR(40) NOT NULL, "arguments" JSONB NOT NULL, "snapshot" JSONB,
 "status" "AgentApprovalStatus" NOT NULL DEFAULT 'pending', "result" JSONB,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expires_at" TIMESTAMPTZ(3) NOT NULL,
 "processed_at" TIMESTAMPTZ(3)
);
CREATE INDEX "agent_approval_owner_uuid_conversation_uuid_status_idx" ON "agent_approval"("owner_uuid", "conversation_uuid", "status");
CREATE INDEX "agent_approval_expires_at_idx" ON "agent_approval"("expires_at");
