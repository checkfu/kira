-- History (spec §5 Reading): every event, and one current row per record.
-- The History projection writes both; nothing else does.

-- One row per event, keyed by record and event number, so a repeat changes
-- nothing. A row History could not record keeps where the event sits and
-- why (problem), and gives way when the event is recorded.
CREATE TABLE IF NOT EXISTS history_events (
	record TEXT NOT NULL,
	seq INTEGER NOT NULL,
	id TEXT NOT NULL,
	type TEXT NOT NULL,
	name TEXT NOT NULL,
	at INTEGER NOT NULL,
	shard TEXT NOT NULL,
	position INTEGER NOT NULL,
	version INTEGER NOT NULL,
	stamp_by TEXT,
	stamp_kind TEXT,
	stamp_for TEXT,
	session TEXT,
	run TEXT,
	cause TEXT,
	door TEXT,
	hops INTEGER,
	outside INTEGER,
	undoes TEXT,
	top_job TEXT,
	opposite TEXT,
	undone_by TEXT,
	payload TEXT,
	problem TEXT,
	PRIMARY KEY (record, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS history_events_id ON history_events (id);
CREATE INDEX IF NOT EXISTS history_events_at ON history_events (at);
CREATE INDEX IF NOT EXISTS history_events_session ON history_events (session, at) WHERE session IS NOT NULL;
CREATE INDEX IF NOT EXISTS history_events_top_job ON history_events (top_job, at) WHERE top_job IS NOT NULL;
CREATE INDEX IF NOT EXISTS history_events_by ON history_events (stamp_by, at);
CREATE INDEX IF NOT EXISTS history_events_for ON history_events (stamp_for, at) WHERE stamp_for IS NOT NULL;
CREATE INDEX IF NOT EXISTS history_events_cause ON history_events (cause) WHERE cause IS NOT NULL;
CREATE INDEX IF NOT EXISTS history_events_undoes ON history_events (undoes) WHERE undoes IS NOT NULL;
CREATE INDEX IF NOT EXISTS history_events_not_recorded ON history_events (at) WHERE problem IS NOT NULL;

-- One current row per record. Each column moves only for a higher event
-- number (HistoryRowsOnlyMoveForward). project is the record's own field,
-- read only on a top's row; project_of_record is written by the
-- project-of-record reaction, never by History.
CREATE TABLE IF NOT EXISTS history_records (
	record TEXT PRIMARY KEY,
	type TEXT NOT NULL,
	top TEXT NOT NULL,
	seq INTEGER NOT NULL,
	event TEXT NOT NULL,
	updated INTEGER NOT NULL,
	created_seq INTEGER NOT NULL,
	created INTEGER NOT NULL,
	project TEXT,
	project_seq INTEGER NOT NULL,
	project_of_record TEXT,
	version INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS history_records_type ON history_records (type, updated DESC);
CREATE INDEX IF NOT EXISTS history_records_top ON history_records (top);
CREATE INDEX IF NOT EXISTS history_records_project ON history_records (project_of_record, updated DESC);
