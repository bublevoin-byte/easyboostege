-- Preserve the recorded whole-attempt help fact when raw answer detail expires.
-- NULL means the old detail was unavailable; [] means it recorded no help.
ALTER TABLE grammar_mission_receipts
  ADD COLUMN recorded_support_kinds JSONB
  CHECK (recorded_support_kinds IS NULL OR jsonb_typeof(recorded_support_kinds) = 'array');

UPDATE grammar_mission_receipts AS receipt
SET recorded_support_kinds = COALESCE((
  SELECT jsonb_agg(to_jsonb(event.value->>'kind') ORDER BY event.ordinality)
  FROM jsonb_array_elements(receipt.detail->'supportEvents')
    WITH ORDINALITY AS event(value, ordinality)
), '[]'::jsonb)
WHERE receipt.detail IS NOT NULL
  AND jsonb_typeof(receipt.detail->'supportEvents') = 'array'
  AND (receipt.detail->>'unknownLocalHistory') IS DISTINCT FROM 'true';

CREATE INDEX grammar_mission_receipts_raw_expiry_idx
  ON grammar_mission_receipts (accepted_at)
  WHERE detail IS NOT NULL;
