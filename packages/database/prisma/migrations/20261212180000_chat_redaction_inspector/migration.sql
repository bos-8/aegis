ALTER TABLE chat_conversation ADD COLUMN redaction_state JSONB;
ALTER TABLE chat_message ADD COLUMN redaction_preview TEXT;
