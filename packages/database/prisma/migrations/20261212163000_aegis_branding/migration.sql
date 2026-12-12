-- Preserve prompt history and all customized prompts. Version only the stock
-- active assistant identity when upgrading an existing prototype checkout.
WITH stock AS (
  SELECT s.uuid, s.active_prompt_uuid,
    (SELECT COALESCE(MAX(v.version), 0) + 1 FROM llm_prompt_version v WHERE v.settings_uuid = s.uuid) AS next_version
  FROM llm_settings s
  JOIN llm_prompt_version p ON p.uuid = s.active_prompt_uuid
  WHERE s.key = 'chat'
    AND p.system_prompt = 'You are the Modulon assistant. Answer clearly in the user''s language. If you are unsure, say so.'
  FOR UPDATE OF s
), branded AS (
  INSERT INTO llm_prompt_version (uuid, settings_uuid, version, system_prompt)
  SELECT uuidv7(), uuid, next_version,
    'You are the AEGIS assistant, part of the Adaptive Enterprise Gateway for Information Sanitization. Answer clearly in the user''s language. If you are unsure, say so. Describe only implemented capabilities as available.'
  FROM stock
  RETURNING uuid, settings_uuid
)
UPDATE llm_settings s
SET active_prompt_uuid = branded.uuid, updated_at = CURRENT_TIMESTAMP
FROM branded, stock
WHERE s.uuid = branded.settings_uuid AND stock.uuid = s.uuid
  AND s.active_prompt_uuid = stock.active_prompt_uuid;
