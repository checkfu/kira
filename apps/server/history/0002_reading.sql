-- Reading History (KIR-59): how far each shard has come, and records newest first.
CREATE INDEX IF NOT EXISTS history_events_shard ON history_events (shard, position);
CREATE INDEX IF NOT EXISTS history_records_created ON history_records (type, created DESC);
CREATE INDEX IF NOT EXISTS history_events_outside ON history_events (record) WHERE outside = 1;
