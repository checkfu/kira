import { inboxAsksSql } from "./InboxRules.ts"

/**
 * The workspace's tables. Each entry runs once, in order (see `migrate`).
 * Never edit one that has shipped: add another.
 */
export const MIGRATIONS: ReadonlyArray<string> = [
	`
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
-- The last number handed out, by what is numbered. A number is never used twice.
CREATE TABLE counters (name TEXT PRIMARY KEY, last INTEGER NOT NULL);
CREATE TABLE people (
	email TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	joined_at INTEGER NOT NULL,
	-- active, invited (until they sign in, for 7 days) or removed
	state TEXT NOT NULL DEFAULT 'active',
	invited_by TEXT,
	invited_at INTEGER,
	removed_at INTEGER
);
-- Apps a person connected over MCP. An agent acts for its owner while connected.
CREATE TABLE agents (
	id TEXT PRIMARY KEY,
	client TEXT NOT NULL,
	owner TEXT NOT NULL REFERENCES people (email),
	connected INTEGER NOT NULL,
	connected_at INTEGER NOT NULL,
	disconnected_at INTEGER,
	-- its person's choices: stopped for now, allowed to change things, and trusted
	paused INTEGER NOT NULL DEFAULT 0,
	may_write INTEGER NOT NULL DEFAULT 1,
	trusted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX agents_owner ON agents (owner, connected_at DESC);

-- Every change anyone made: a record's history, who did it, and what undo puts back.
CREATE TABLE changes (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	key TEXT NOT NULL UNIQUE,
	type TEXT NOT NULL,
	record TEXT NOT NULL,
	field TEXT NOT NULL,
	was TEXT,
	now TEXT,
	by TEXT NOT NULL,
	kind TEXT NOT NULL,
	on_behalf TEXT,
	door TEXT NOT NULL,
	at INTEGER NOT NULL,
	undoes INTEGER,
	-- written by an agent its person doesn't trust: outside content until a person changes it
	outside INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX changes_record ON changes (type, record, seq);
-- an agent's day of changes, read as its session
CREATE INDEX changes_by ON changes (by, at);

CREATE TABLE projects (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL,
	priority TEXT NOT NULL,
	lead TEXT,
	start INTEGER,
	target INTEGER,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	name TEXT GENERATED ALWAYS AS (lower(trim(title))) STORED
);
CREATE INDEX projects_listed ON projects (archived, created_at DESC, id);
CREATE INDEX projects_name ON projects (name);

CREATE TABLE issues (
	id TEXT PRIMARY KEY,
	number INTEGER NOT NULL UNIQUE,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL,
	priority TEXT NOT NULL,
	assignee TEXT,
	project TEXT,
	-- The issue this one duplicates; while set, its status is 'duplicate' and the one it had waits in status_before.
	original TEXT,
	status_before TEXT,
	-- The issue this one is a sub-issue of. A sub-issue's project is kept the same as its top issue's.
	parent TEXT,
	-- The issue whose archiving hid this one; restoring that issue brings this one back.
	archived_with TEXT,
	-- The agent doing the work, an agents id; the assignee stays responsible.
	delegate TEXT,
	-- The key it had where it was imported from, such as ENG-12: still found by it.
	old_key TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	-- Where a status and a priority sit on the board, so the board's order is an index's order.
	status_rank INTEGER GENERATED ALWAYS AS (CASE status WHEN 'in_progress' THEN 0 WHEN 'in_review' THEN 1 WHEN 'todo' THEN 2 WHEN 'backlog' THEN 3 WHEN 'triage' THEN 4 WHEN 'done' THEN 5 WHEN 'canceled' THEN 6 ELSE 7 END) STORED,
	priority_rank INTEGER GENERATED ALWAYS AS (CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END) STORED
);
CREATE INDEX issues_board ON issues (archived, status_rank, priority_rank, number DESC);
CREATE INDEX issues_project ON issues (project, archived, status_rank, priority_rank, number DESC);
CREATE INDEX issues_assignee ON issues (assignee, archived, number DESC);
CREATE INDEX issues_counts ON issues (archived, status);
CREATE INDEX issues_original ON issues (original) WHERE original IS NOT NULL;
CREATE INDEX issues_parent ON issues (parent, number) WHERE parent IS NOT NULL;
CREATE INDEX issues_old_key ON issues (old_key) WHERE old_key IS NOT NULL;

-- Computers people connected to run coding sessions on, with their own tools and logins.
-- Whether one is reachable now is not kept here. Nothing typed or shown in a terminal is kept at all.
CREATE TABLE machines (
	id TEXT PRIMARY KEY,
	owner TEXT NOT NULL REFERENCES people (email),
	name TEXT NOT NULL,
	connected_at INTEGER NOT NULL,
	last_seen_at INTEGER,
	revoked_at INTEGER
);
CREATE INDEX machines_owner ON machines (owner, connected_at DESC, id);

-- Coding sessions: Kira holds what each is for and whose it is. Checkfu runs it, or a terminal on its owner's machine.
CREATE TABLE code_sessions (
	id TEXT PRIMARY KEY,
	owner TEXT NOT NULL,
	title TEXT NOT NULL,
	prompt TEXT,
	project TEXT,
	harness TEXT NOT NULL,
	model TEXT,
	checkfu TEXT UNIQUE,
	-- on a person's machine: which, and its terminal there once the machine has started it
	machine TEXT REFERENCES machines (id),
	terminal TEXT,
	failure TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX code_sessions_owner ON code_sessions (owner, archived, created_at DESC, id);
CREATE INDEX code_sessions_project ON code_sessions (project);
CREATE UNIQUE INDEX code_sessions_terminal ON code_sessions (machine, terminal) WHERE terminal IS NOT NULL;

-- What people and agents say about an issue or project: its thread. A reply's parent is a message
-- with none, so threads go one level deep. Archiving a message retracts it.
CREATE TABLE messages (
	id TEXT PRIMARY KEY,
	home_type TEXT NOT NULL,
	home TEXT NOT NULL,
	parent TEXT,
	-- the person it is from, and who wrote it: that person, or an agent acting for them
	author TEXT NOT NULL,
	by TEXT NOT NULL,
	body TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX messages_home ON messages (home_type, home, created_at, id);

-- An update reports on a project: a health and its words. It never changes;
-- a project's health is its latest live update's, worked out when read.
CREATE TABLE updates (
	id TEXT PRIMARY KEY,
	project TEXT NOT NULL,
	author TEXT NOT NULL,
	by TEXT NOT NULL,
	health TEXT NOT NULL,
	description TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX updates_project ON updates (project, created_at, id);

-- A link joins two records: neither changes. Its id says what it joins; archived means off.
CREATE TABLE links (
	id TEXT PRIMARY KEY,
	source_type TEXT NOT NULL,
	source TEXT NOT NULL,
	kind TEXT NOT NULL,
	target_type TEXT NOT NULL,
	target TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX links_source ON links (source_type, source);
CREATE INDEX links_target ON links (target_type, target);

-- Search. The database keeps the words in step with the records, and drops them with the row.
CREATE VIRTUAL TABLE issue_words USING fts5(words, tokenize='trigram');
CREATE TRIGGER issue_words_added AFTER INSERT ON issues BEGIN
	INSERT INTO issue_words (rowid, words) VALUES (new.number, '-' || new.number || ' ' || new.title || ' ' || new.description);
END;
CREATE TRIGGER issue_words_changed AFTER UPDATE OF title, description ON issues BEGIN
	INSERT OR REPLACE INTO issue_words (rowid, words) VALUES (new.number, '-' || new.number || ' ' || new.title || ' ' || new.description);
END;
CREATE TRIGGER issue_words_removed AFTER DELETE ON issues BEGIN
	DELETE FROM issue_words WHERE rowid = old.number;
END;
CREATE VIRTUAL TABLE message_words USING fts5(words, tokenize='trigram');
CREATE TRIGGER message_words_added AFTER INSERT ON messages BEGIN
	INSERT INTO message_words (rowid, words) VALUES (new.rowid, new.body);
END;
CREATE TRIGGER message_words_changed AFTER UPDATE OF body ON messages BEGIN
	INSERT OR REPLACE INTO message_words (rowid, words) VALUES (new.rowid, new.body);
END;
CREATE TRIGGER message_words_removed AFTER DELETE ON messages BEGIN
	DELETE FROM message_words WHERE rowid = old.rowid;
END;
CREATE VIRTUAL TABLE project_words USING fts5(words, tokenize='trigram');
CREATE TRIGGER project_words_added AFTER INSERT ON projects BEGIN
	INSERT INTO project_words (rowid, words) VALUES (new.rowid, new.title);
END;
CREATE TRIGGER project_words_renamed AFTER UPDATE OF title ON projects BEGIN
	INSERT OR REPLACE INTO project_words (rowid, words) VALUES (new.rowid, new.title);
END;
CREATE TRIGGER project_words_removed AFTER DELETE ON projects BEGIN
	DELETE FROM project_words WHERE rowid = old.rowid;
END;

-- Personal state: a person's own marks on records, not history, never undone.
-- A star lists a record in its person's sidebar; it goes when the record does.
CREATE TABLE stars (
	person TEXT NOT NULL,
	record_type TEXT NOT NULL,
	record TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (person, record_type, record)
);
CREATE TRIGGER stars_issue_removed AFTER DELETE ON issues BEGIN
	DELETE FROM stars WHERE record_type = 'issue' AND record = old.id;
END;
CREATE TRIGGER stars_project_removed AFTER DELETE ON projects BEGIN
	DELETE FROM stars WHERE record_type = 'project' AND record = old.id;
END;

-- The gate log: a refused command leaves a line saying who, which command and why,
-- never what it was sent with. Not history, and not in a backup.
CREATE TABLE refusals (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	at INTEGER NOT NULL,
	by TEXT,
	kind TEXT,
	"for" TEXT,
	door TEXT,
	command TEXT NOT NULL,
	refused TEXT NOT NULL
);

-- Personal state about threads. A follow says the person hears of an issue's or project's
-- thread; following 0 is an unfollow, which stands until they post there again.
CREATE TABLE follows (
	person TEXT NOT NULL,
	subject_type TEXT NOT NULL,
	subject TEXT NOT NULL,
	following INTEGER NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (person, subject_type, subject)
);
CREATE INDEX follows_subject ON follows (subject_type, subject, following);
-- The time of the last message a person saw in a thread. It only moves forward.
-- A person's own choices about how they hear of things. No row means every default: on.
CREATE TABLE person_settings (
	person TEXT PRIMARY KEY,
	-- show a notice from the browser while Kira is open in a tab that isn't in front
	notify_browser INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE read_marks (
	person TEXT NOT NULL,
	subject_type TEXT NOT NULL,
	subject TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (person, subject_type, subject)
);
-- One notice per person and subject: unread, read or done. A new cause makes it unread again.
CREATE TABLE notices (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	person TEXT NOT NULL,
	subject_type TEXT NOT NULL,
	subject TEXT NOT NULL,
	state TEXT NOT NULL,
	UNIQUE (person, subject_type, subject)
);
-- Each change that caused a notice, and the message or update behind it. Retracting that
-- takes the cause down (live 0); a notice with no cause standing is withdrawn.
CREATE TABLE notice_causes (
	notice INTEGER NOT NULL REFERENCES notices (id),
	seq INTEGER NOT NULL,
	reason TEXT NOT NULL,
	source_type TEXT NOT NULL,
	source TEXT NOT NULL,
	live INTEGER NOT NULL,
	PRIMARY KEY (notice, seq)
);
CREATE INDEX notice_causes_source ON notice_causes (source_type, source);
CREATE TRIGGER notices_removed AFTER DELETE ON notices BEGIN
	DELETE FROM notice_causes WHERE notice = old.id;
END;
CREATE TRIGGER thread_issue_removed AFTER DELETE ON issues BEGIN
	DELETE FROM follows WHERE subject_type = 'issue' AND subject = old.id;
	DELETE FROM read_marks WHERE subject_type = 'issue' AND subject = old.id;
	DELETE FROM notices WHERE subject_type = 'issue' AND subject = old.id;
END;
CREATE TRIGGER thread_project_removed AFTER DELETE ON projects BEGIN
	DELETE FROM follows WHERE subject_type = 'project' AND subject = old.id;
	DELETE FROM read_marks WHERE subject_type = 'project' AND subject = old.id;
	DELETE FROM notices WHERE subject_type = 'project' AND subject = old.id;
END;
CREATE TRIGGER causes_message_removed AFTER DELETE ON messages BEGIN
	DELETE FROM notice_causes WHERE source_type = 'message' AND source = old.id;
END;
CREATE TRIGGER causes_update_removed AFTER DELETE ON updates BEGIN
	DELETE FROM notice_causes WHERE source_type = 'update' AND source = old.id;
END;

-- A held command and a person's yes or no to it. The command waits here word
-- for word and is erased (input NULL) once the approval is settled. Not history,
-- and not in a backup.
CREATE TABLE approvals (
	id TEXT PRIMARY KEY,
	agent TEXT NOT NULL,
	"for" TEXT NOT NULL,
	day TEXT NOT NULL,
	command TEXT NOT NULL,
	input TEXT,
	key TEXT NOT NULL,
	why TEXT NOT NULL,
	shown TEXT NOT NULL,
	state TEXT NOT NULL,
	asked_at INTEGER NOT NULL,
	answered_by TEXT,
	answered_at INTEGER,
	result TEXT
);
CREATE INDEX approvals_open ON approvals (state, asked_at);
CREATE INDEX approvals_session ON approvals (agent, day);

-- A file: a record whose bytes are in the blob store under its blob key, which nobody can guess
-- and that belongs to this one file. It has no home until its uploader attaches it.
CREATE TABLE files (
	id TEXT PRIMARY KEY,
	blob TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	kind TEXT NOT NULL,
	size INTEGER NOT NULL,
	digest TEXT NOT NULL,
	uploader TEXT NOT NULL,
	uploaded_at INTEGER NOT NULL,
	home_type TEXT,
	home TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX files_home ON files (home_type, home, uploaded_at);
-- The keys of bytes whose file row is gone (purged, or never attached): the server deletes them.
CREATE TABLE blobs_gone (blob TEXT PRIMARY KEY);
CREATE TRIGGER files_removed AFTER DELETE ON files BEGIN
	INSERT OR IGNORE INTO blobs_gone (blob) VALUES (old.blob);
END;
-- A member's emoji on a message. It goes when the message is erased.
CREATE TABLE emoji (
	message TEXT NOT NULL,
	emoji TEXT NOT NULL,
	member TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (message, emoji, member)
);
CREATE TRIGGER emoji_with_message AFTER DELETE ON messages BEGIN
	DELETE FROM emoji WHERE message = old.id;
END;
-- A thing in another app shown on an issue or a project: an address, attached once per record.
CREATE TABLE attachments (
	id TEXT PRIMARY KEY,
	home_type TEXT NOT NULL,
	home TEXT NOT NULL,
	address TEXT NOT NULL,
	app TEXT NOT NULL,
	title TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	UNIQUE (home_type, home, address)
);
-- A person outside the team, as an import or a mirror met them. Its id is its source and its id there.
CREATE TABLE contacts (
	id TEXT PRIMARY KEY,
	source TEXT NOT NULL,
	source_id TEXT NOT NULL,
	name TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
-- A person has looked over an agent's day of work, up to its change at this moment.
-- A change the agent makes later leaves the day unreviewed again.
CREATE TABLE session_reviews (
	agent TEXT NOT NULL,
	day INTEGER NOT NULL,
	through INTEGER NOT NULL,
	by TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (agent, day)
);
-- An import from another tool, and its own small state. Everything it writes is a change
-- keyed 'import:<id>:...', so one group undo takes it back. Its source's key is never here.
CREATE TABLE imports (
	id TEXT PRIMARY KEY,
	source TEXT NOT NULL,
	by TEXT NOT NULL,
	-- uploaded, running, done, failed or stopped
	state TEXT NOT NULL,
	done INTEGER NOT NULL DEFAULT 0,
	total INTEGER NOT NULL DEFAULT 0,
	-- what the source holds that needs a person's say: its people, and its private parts
	offered TEXT NOT NULL DEFAULT '{"people":[],"private":[]}',
	-- each outside person's member address, or null to keep them a contact
	people TEXT NOT NULL DEFAULT '{}',
	-- the private parts the importing person ticked in
	ticked TEXT NOT NULL DEFAULT '[]',
	counts TEXT NOT NULL DEFAULT '{}',
	why TEXT,
	started_at INTEGER NOT NULL,
	ended_at INTEGER
);
`,
	`
-- How a session's coding agent stands on its machine, as the machine last said:
-- working, waiting (it asks its person something), idle, or ended. Null until said.
ALTER TABLE code_sessions ADD COLUMN state TEXT;
`,
	`
-- An agent's session of one UTC day that was handed something from outside the team. What
-- it writes for the rest of that day is stamped outside, as an untrusted agent's is.
CREATE TABLE session_marks (
	agent TEXT NOT NULL,
	day TEXT NOT NULL,
	at INTEGER NOT NULL,
	-- what it was handed, as a person would name it: "KIR-12", a project's name
	why TEXT NOT NULL,
	PRIMARY KEY (agent, day)
);
`,
	`
-- A channel: a named place to talk. What is said in it are messages whose home it is.
-- No two live channels share a name, whatever its case.
CREATE TABLE channels (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	created_by TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX channels_title ON channels (lower(title)) WHERE archived = 0;
`,
	`
-- A doc: a page of text, at the top (home null, where it may name a project), on an issue
-- ('issue:<id>') or under another doc ('doc:<id>'). \`body\` is the digest of its text: history
-- carries digests, and each version's text is in doc_versions. \`text\` is the current one.
CREATE TABLE docs (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	text TEXT NOT NULL DEFAULT '',
	home TEXT,
	project TEXT,
	created_by TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX docs_home ON docs (home);
CREATE INDEX docs_project ON docs (project);
-- The text of each version a line of history still names, by its digest.
CREATE TABLE doc_versions (
	doc TEXT NOT NULL,
	digest TEXT NOT NULL,
	body TEXT NOT NULL,
	by TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (doc, digest)
);
CREATE VIRTUAL TABLE doc_words USING fts5(words, tokenize='trigram');
CREATE TRIGGER doc_words_added AFTER INSERT ON docs BEGIN
	INSERT INTO doc_words (rowid, words) VALUES (new.rowid, new.title || ' ' || new.text);
END;
CREATE TRIGGER doc_words_changed AFTER UPDATE OF title, text ON docs BEGIN
	INSERT OR REPLACE INTO doc_words (rowid, words) VALUES (new.rowid, new.title || ' ' || new.text);
END;
-- erased: its words and every version of its text go with it
CREATE TRIGGER docs_removed AFTER DELETE ON docs BEGIN
	DELETE FROM doc_words WHERE rowid = old.rowid;
	DELETE FROM doc_versions WHERE doc = old.id;
END;
`,
	`
-- The keys of a sitting's earlier saves, whose line the latest save rewrote: sent again, they
-- still answer. Cleared when the doc's next sitting begins.
CREATE TABLE doc_saves (
	key TEXT PRIMARY KEY,
	doc TEXT NOT NULL
);
CREATE INDEX doc_saves_doc ON doc_saves (doc);
CREATE TRIGGER doc_saves_removed AFTER DELETE ON docs BEGIN
	DELETE FROM doc_saves WHERE doc = old.id;
END;
`,
	`
-- Whether an agent may start a coding session on its person's machine without that person's
-- yes each time. Off until they turn it on.
ALTER TABLE agents ADD COLUMN may_start_code INTEGER NOT NULL DEFAULT 0;
`,
	`
-- The keys of lines of history that a later amend replaced (Records.amend): sent again, they
-- still answer. Retry bookkeeping for the field's current run of saves, not content: cleared
-- when the field's next run begins, and left out of backups. It takes over from doc_saves.
CREATE TABLE amended (
	key TEXT PRIMARY KEY,
	type TEXT NOT NULL,
	record TEXT NOT NULL,
	field TEXT NOT NULL
);
CREATE INDEX amended_field ON amended (type, record, field);
DROP TRIGGER doc_saves_removed;
DROP TABLE doc_saves;
`,
	`
-- Saved views: a person's own named lists (Views.ts). Personal state, like stars: outside
-- history. home is 'all', 'mine' or a project's id; chosen is the filter bar's picks as JSON.
CREATE TABLE views (
	id TEXT PRIMARY KEY,
	owner TEXT NOT NULL,
	name TEXT NOT NULL,
	home TEXT NOT NULL,
	tab TEXT NOT NULL,
	chosen TEXT NOT NULL,
	layout TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE INDEX views_owner ON views (owner, created_at);
-- a purged project's views go with it
CREATE TRIGGER views_project_removed AFTER DELETE ON projects BEGIN
	DELETE FROM views WHERE home = old.id;
END;
`,
	`
-- Messages that name an agent (AgentMentions.ts): the agent's own state, as notices are a
-- person's. Outside history. seen_at is set when the agent has been handed the message.
CREATE TABLE agent_mentions (
	agent TEXT NOT NULL,
	message TEXT NOT NULL,
	at INTEGER NOT NULL,
	seen_at INTEGER,
	PRIMARY KEY (agent, message)
);
CREATE INDEX agent_mentions_waiting ON agent_mentions (agent, seen_at, at);
-- a message that is gone names nobody
CREATE TRIGGER agent_mentions_message_removed AFTER DELETE ON messages BEGIN
	DELETE FROM agent_mentions WHERE message = old.id;
END;
-- an agent whose access ended reads nothing more: what named it is dropped
CREATE TRIGGER agent_mentions_agent_disconnected AFTER UPDATE OF connected ON agents
WHEN new.connected = 0 BEGIN
	DELETE FROM agent_mentions WHERE agent = old.id;
END;
CREATE TRIGGER agent_mentions_agent_removed AFTER DELETE ON agents BEGIN
	DELETE FROM agent_mentions WHERE agent = old.id;
END;
`,
	`
-- A doc's comments are messages whose home is the doc. A thread's first message names the
-- words it is about (spot_quote, and spot_at: their block's place then, a hint), and holds
-- whether the thread is settled.
ALTER TABLE messages ADD COLUMN spot_quote TEXT;
ALTER TABLE messages ADD COLUMN spot_at INTEGER;
ALTER TABLE messages ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0;
-- a purged doc's thread is nobody's to follow or to be told of
CREATE TRIGGER docs_removed_notices AFTER DELETE ON docs BEGIN
	DELETE FROM follows WHERE subject_type = 'doc' AND subject = old.id;
	DELETE FROM read_marks WHERE subject_type = 'doc' AND subject = old.id;
	DELETE FROM notices WHERE subject_type = 'doc' AND subject = old.id;
END;
`,
	`
-- Why a session's machine could not start it: one word from a closed set (CodeSessions.ts),
-- never the machine's own text. NULL for a session that started, or has not been tried.
ALTER TABLE code_sessions ADD COLUMN start_failed TEXT;
`,
	`
-- The message that asked for a coding session, when an agent started it for one that named
-- it: on the session, and on the question to its person while that waits. Only the message's
-- id: who asked, and where, are read from the message each time. A purged message asked nothing.
ALTER TABLE code_sessions ADD COLUMN asked_in TEXT;
ALTER TABLE approvals ADD COLUMN asked_in TEXT;
CREATE TRIGGER messages_removed_asked_in AFTER DELETE ON messages BEGIN
	UPDATE code_sessions SET asked_in = NULL WHERE asked_in = old.id;
	UPDATE approvals SET asked_in = NULL WHERE asked_in = old.id;
END;
`,
	`
-- A coding session runs in a terminal on its owner's machine, and nowhere else. The hosted
-- runner's columns go (model, checkfu, failure), and with them the sessions that had no machine.
-- A UNIQUE column cannot be dropped in place, so the table is made again and the rows moved.
-- The trigger that names this table is dropped first and put back after: a rename reads every trigger.
DROP TRIGGER messages_removed_asked_in;
CREATE TABLE code_sessions_kept (
	id TEXT PRIMARY KEY,
	owner TEXT NOT NULL,
	title TEXT NOT NULL,
	prompt TEXT,
	project TEXT,
	harness TEXT NOT NULL,
	-- which of its owner's machines, and its terminal there once the machine has started it
	machine TEXT NOT NULL REFERENCES machines (id),
	terminal TEXT,
	state TEXT,
	start_failed TEXT,
	asked_in TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
INSERT INTO code_sessions_kept
	(id, owner, title, prompt, project, harness, machine, terminal, state, start_failed, asked_in, archived, created_at, updated_at)
	SELECT id, owner, title, prompt, project, harness, machine, terminal, state, start_failed, asked_in, archived, created_at, updated_at
	FROM code_sessions WHERE machine IS NOT NULL;
DROP TABLE code_sessions;
ALTER TABLE code_sessions_kept RENAME TO code_sessions;
CREATE INDEX code_sessions_owner ON code_sessions (owner, archived, created_at DESC, id);
CREATE INDEX code_sessions_project ON code_sessions (project);
CREATE UNIQUE INDEX code_sessions_terminal ON code_sessions (machine, terminal) WHERE terminal IS NOT NULL;
CREATE TRIGGER messages_removed_asked_in AFTER DELETE ON messages BEGIN
	UPDATE code_sessions SET asked_in = NULL WHERE asked_in = old.id;
	UPDATE approvals SET asked_in = NULL WHERE asked_in = old.id;
END;
`,
	`
-- A doc's Body: its text as items, changed one part at a time (Body.ts, DocBody.ts). All three
-- tables are derived from docs.text, which every edit rewrites: a doc with no rows here gets
-- them from its text when it is first edited, and backups leave them out.
-- An item is one block; \`seq\` is the doc's edit count at the item's last change.
CREATE TABLE doc_items (
	doc TEXT NOT NULL,
	item TEXT NOT NULL,
	kind TEXT NOT NULL,
	place TEXT NOT NULL,
	content TEXT NOT NULL DEFAULT '',
	deleted TEXT NOT NULL DEFAULT '',
	seq INTEGER NOT NULL,
	PRIMARY KEY (doc, item)
);
-- The ops of a doc's open sitting, in the order applied: what a retry is recognised by and what
-- an undo within the sitting reads. They go when the next sitting begins.
CREATE TABLE doc_ops (
	doc TEXT NOT NULL,
	id TEXT NOT NULL,
	item TEXT NOT NULL,
	action TEXT NOT NULL,
	slot TEXT NOT NULL,
	before TEXT,
	after TEXT NOT NULL,
	kind TEXT,
	strict INTEGER NOT NULL DEFAULT 0,
	was TEXT,
	seq INTEGER NOT NULL,
	PRIMARY KEY (doc, id)
);
-- A doc's counters: its edit count, the count its open sitting began after, how many ops the
-- sitting holds, and whether the next edit must begin a new line of history.
CREATE TABLE doc_heads (
	doc TEXT PRIMARY KEY,
	seq INTEGER NOT NULL,
	began INTEGER NOT NULL,
	ops INTEGER NOT NULL DEFAULT 0,
	closed INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER docs_removed_body AFTER DELETE ON docs BEGIN
	DELETE FROM doc_items WHERE doc = old.id;
	DELETE FROM doc_ops WHERE doc = old.id;
	DELETE FROM doc_heads WHERE doc = old.id;
END;
`,
	`
-- Beats: how many times a reading moved. A reading is something a machine says that is no
-- change anyone made (how a session's agent stands, that a line came up): it writes no history,
-- yet open pages must read again. The pulse is the last change's number plus this.
CREATE TABLE beats (
	only INTEGER PRIMARY KEY CHECK (only = 1),
	count INTEGER NOT NULL
);
INSERT INTO beats (only, count) VALUES (1, 0);
`,
	`
-- How many blank lines a doc's text has before a block: with it the items say the text exactly.
ALTER TABLE doc_items ADD COLUMN gap TEXT NOT NULL DEFAULT '1';
`,
	`
-- A row of docs is a doc or a design file: the same placing, moving, putting away and finding.
ALTER TABLE docs ADD COLUMN kind TEXT NOT NULL DEFAULT 'doc';
-- A design file's canvas (Canvas.ts, DesignCanvas.ts): its pages, and its layers with one value
-- per CSS property. Unlike a doc's items these are the canvas itself, not made from a text, so
-- backups hold them. \`seq\` is the file's edit count at the row's last change.
CREATE TABLE design_pages (
	file TEXT NOT NULL,
	page TEXT NOT NULL,
	name TEXT NOT NULL,
	place TEXT NOT NULL,
	deleted INTEGER NOT NULL DEFAULT 0,
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, page)
);
CREATE TABLE design_layers (
	file TEXT NOT NULL,
	layer TEXT NOT NULL,
	kind TEXT NOT NULL,
	page TEXT,
	parent TEXT,
	place TEXT NOT NULL,
	name TEXT NOT NULL DEFAULT '',
	content TEXT NOT NULL DEFAULT '',
	deleted INTEGER NOT NULL DEFAULT 0,
	styles TEXT NOT NULL DEFAULT '{}',
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, layer)
);
CREATE INDEX design_layers_seq ON design_layers (file, seq);
-- The ids of the ops a file has applied, so one sent again does nothing. Old ones go; \`kept\`
-- in the head says from which edit on they are still known.
CREATE TABLE design_ops (
	file TEXT NOT NULL,
	id TEXT NOT NULL,
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, id)
);
CREATE TABLE design_heads (
	file TEXT PRIMARY KEY,
	seq INTEGER NOT NULL,
	kept INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER docs_removed_canvas AFTER DELETE ON docs BEGIN
	DELETE FROM design_pages WHERE file = old.id;
	DELETE FROM design_layers WHERE file = old.id;
	DELETE FROM design_ops WHERE file = old.id;
	DELETE FROM design_heads WHERE file = old.id;
END;
`,
	`
-- Bots: what was called an agent in these tables is a bot. The connected apps are bots, and
-- so will be the ones Kira runs. Names only: no row changes. (An actor's kind stays 'agent',
-- and a bot's id keeps its agent_ prefix: both are held in history and in tokens.)
DROP TRIGGER agent_mentions_message_removed;
DROP TRIGGER agent_mentions_agent_disconnected;
DROP TRIGGER agent_mentions_agent_removed;
DROP INDEX agent_mentions_waiting;
DROP INDEX agents_owner;
ALTER TABLE agents RENAME TO bots;
CREATE INDEX bots_owner ON bots (owner, connected_at DESC);
ALTER TABLE agent_mentions RENAME TO bot_mentions;
ALTER TABLE bot_mentions RENAME COLUMN agent TO bot;
CREATE INDEX bot_mentions_waiting ON bot_mentions (bot, seen_at, at);
CREATE TRIGGER bot_mentions_message_removed AFTER DELETE ON messages BEGIN
	DELETE FROM bot_mentions WHERE message = old.id;
END;
CREATE TRIGGER bot_mentions_bot_disconnected AFTER UPDATE OF connected ON bots
WHEN new.connected = 0 BEGIN
	DELETE FROM bot_mentions WHERE bot = old.id;
END;
CREATE TRIGGER bot_mentions_bot_removed AFTER DELETE ON bots BEGIN
	DELETE FROM bot_mentions WHERE bot = old.id;
END;
ALTER TABLE approvals RENAME COLUMN agent TO bot;
ALTER TABLE session_reviews RENAME COLUMN agent TO bot;
ALTER TABLE session_marks RENAME COLUMN agent TO bot;
`,
	`
-- The block a doc's comment was made on: its item in the doc's body (doc_items), when the
-- page knew it. A hint, like the words and the place: the item may be gone later.
ALTER TABLE messages ADD COLUMN spot_item TEXT;
`,
	// A design file's canvas is a field of its doc: the mark of the version shown. Each
	// version a line of history names is kept whole, so the line can be undone.
	`
ALTER TABLE docs ADD COLUMN canvas INTEGER NOT NULL DEFAULT 0;
CREATE TABLE design_versions (
	file TEXT NOT NULL,
	mark INTEGER NOT NULL,
	canvas TEXT NOT NULL,
	PRIMARY KEY (file, mark)
) WITHOUT ROWID;
DROP TRIGGER docs_removed_canvas;
CREATE TRIGGER docs_removed_canvas AFTER DELETE ON docs BEGIN
	DELETE FROM design_pages WHERE file = old.id;
	DELETE FROM design_layers WHERE file = old.id;
	DELETE FROM design_ops WHERE file = old.id;
	DELETE FROM design_heads WHERE file = old.id;
	DELETE FROM design_versions WHERE file = old.id;
END;
`,
	`
-- A suggestion (Suggestions.ts): changes to a doc's blocks that a bot holds out for a person
-- to take or leave, one hunk each. by made it, for author when a bot did. A hunk keeps
-- the block it is about and what that block read then; nothing of the doc is copied but that.
CREATE TABLE suggestions (
	id TEXT PRIMARY KEY,
	doc TEXT NOT NULL,
	by TEXT NOT NULL,
	author TEXT,
	summary TEXT NOT NULL,
	state TEXT NOT NULL DEFAULT 'open',
	created_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX suggestions_doc ON suggestions (doc, created_at);
CREATE TABLE suggestion_hunks (
	suggestion TEXT NOT NULL,
	i INTEGER NOT NULL,
	action TEXT NOT NULL,
	block TEXT,
	was TEXT,
	markdown TEXT,
	state TEXT NOT NULL DEFAULT 'open',
	decided_by TEXT,
	decided_at INTEGER,
	PRIMARY KEY (suggestion, i)
) WITHOUT ROWID;
-- a purged doc takes what was suggested for it
CREATE TRIGGER docs_removed_suggestions AFTER DELETE ON docs BEGIN
	DELETE FROM suggestion_hunks WHERE suggestion IN (SELECT id FROM suggestions WHERE doc = old.id);
	DELETE FROM suggestions WHERE doc = old.id;
END;
`,
	`
-- A suggestion is a record in history now, so a purge erases its row itself, before its doc's
-- row goes: its hunks go with the suggestion, whoever removes it.
-- Undoing a record's making archives it; for a suggestion that is withdrawing it, so it
-- carries the mark, and the time of its last change, that every record does.
ALTER TABLE suggestions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE suggestions ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER suggestions_removed AFTER DELETE ON suggestions BEGIN
	DELETE FROM suggestion_hunks WHERE suggestion = old.id;
END;
`,
	`
-- A coding session may run on the agents' host instead of a machine: then it has no machine,
-- and it has the model it runs on, the host's run once that has started, and why a start
-- failed. \`machine\` becomes optional, which a column cannot become in place, so the table is
-- made again and every row moved as it is.
-- The trigger that names this table is dropped first and put back after: a rename reads every trigger.
DROP TRIGGER messages_removed_asked_in;
CREATE TABLE code_sessions_kept (
	id TEXT PRIMARY KEY,
	owner TEXT NOT NULL,
	title TEXT NOT NULL,
	prompt TEXT,
	project TEXT,
	harness TEXT NOT NULL,
	-- which of its owner's machines, and its terminal there once the machine has started it; NULL on the host
	machine TEXT REFERENCES machines (id),
	terminal TEXT,
	state TEXT,
	start_failed TEXT,
	asked_in TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	-- on the host: the model, the host's run (one session, one run), and why its last start failed
	model TEXT,
	checkfu TEXT UNIQUE,
	failure TEXT
);
INSERT INTO code_sessions_kept
	(id, owner, title, prompt, project, harness, machine, terminal, state, start_failed, asked_in, archived, created_at, updated_at)
	SELECT id, owner, title, prompt, project, harness, machine, terminal, state, start_failed, asked_in, archived, created_at, updated_at
	FROM code_sessions;
DROP TABLE code_sessions;
ALTER TABLE code_sessions_kept RENAME TO code_sessions;
CREATE INDEX code_sessions_owner ON code_sessions (owner, archived, created_at DESC, id);
CREATE INDEX code_sessions_project ON code_sessions (project);
CREATE UNIQUE INDEX code_sessions_terminal ON code_sessions (machine, terminal) WHERE terminal IS NOT NULL;
CREATE TRIGGER messages_removed_asked_in AFTER DELETE ON messages BEGIN
	UPDATE code_sessions SET asked_in = NULL WHERE asked_in = old.id;
	UPDATE approvals SET asked_in = NULL WHERE asked_in = old.id;
END;
`,
	// a project's repository, which its coding sessions work on
	"ALTER TABLE projects ADD COLUMN repo TEXT;",
	`
-- A design's layer may be hidden (kept, not drawn) or locked (not picked or moved on the canvas).
ALTER TABLE design_layers ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE design_layers ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
`,
	`
-- where a project's coding sessions run on the agents' host, and the host's vaults whose secrets they get
ALTER TABLE projects ADD COLUMN environment TEXT;
ALTER TABLE projects ADD COLUMN vaults TEXT;
`,
	`
-- A saved view may be shared: every member sees it and may change it, each change a line of
-- history. Grouping and ordering are null until chosen, and the list's own then.
ALTER TABLE views ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;
ALTER TABLE views ADD COLUMN grouping TEXT;
ALTER TABLE views ADD COLUMN ordering TEXT;
ALTER TABLE views ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
`,
	`
-- what a bot said to a hosted session, waiting to be sent to the host; gone once sent, and never in a backup
CREATE TABLE code_says (
	id TEXT PRIMARY KEY,
	session TEXT NOT NULL,
	text TEXT NOT NULL,
	at INTEGER NOT NULL
);
-- when a session was last said something, and when something said to it was dropped unsent: its history says who, never what
ALTER TABLE code_sessions ADD COLUMN said INTEGER;
ALTER TABLE code_sessions ADD COLUMN unsent INTEGER;
`,
	`
-- an import read from a file the person uploaded holds the upload while it runs; once it ends,
-- the upload is swept like any other nobody attached
ALTER TABLE imports ADD COLUMN file TEXT;
`,
	`
-- A table: fields kept on it as one value (each change a line of its history, the schema's
-- version growing with each), at the top of the workspace (home null, where it may name a
-- project) or in a doc (home doc:<id>). Its rows are records whose cells are one value each,
-- read a page at a time in the order they were added.
CREATE TABLE data_tables (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	home TEXT,
	project TEXT,
	fields TEXT NOT NULL DEFAULT '[]',
	schema INTEGER NOT NULL DEFAULT 0,
	archived INTEGER NOT NULL DEFAULT 0,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX data_tables_home ON data_tables (home, archived, created_at);
CREATE TABLE data_rows (
	id TEXT PRIMARY KEY,
	table_id TEXT NOT NULL,
	cells TEXT NOT NULL DEFAULT '{}',
	schema INTEGER NOT NULL DEFAULT 0,
	assignee TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX data_rows_paging ON data_rows (table_id, archived, created_at, id);
`,
	`
-- A coding session may work on an issue: started from it, it is told the issue and its
-- thread, and the issue lists it. NULL for a session started from no issue.
ALTER TABLE code_sessions ADD COLUMN issue TEXT;
CREATE INDEX code_sessions_issue ON code_sessions (issue) WHERE issue IS NOT NULL;
`,
	// errors from the team's own Worker: a group per kind, its counts by release and ten
	// minutes, and a few scrubbed samples; counts and samples are kept 30 days
	`CREATE TABLE error_groups (
	id TEXT PRIMARY KEY,
	source TEXT NOT NULL,
	fingerprint TEXT NOT NULL,
	title TEXT NOT NULL,
	state TEXT NOT NULL DEFAULT 'open',
	how TEXT,
	first_release TEXT NOT NULL,
	last_release TEXT NOT NULL,
	resolved_release TEXT,
	spike_window INTEGER,
	opened INTEGER NOT NULL DEFAULT 1,
	project TEXT,
	assignee TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	overflow INTEGER NOT NULL DEFAULT 0,
	last_seen INTEGER NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX error_groups_new ON error_groups (source, overflow, created_at);
CREATE INDEX error_groups_seen ON error_groups (state, archived, last_seen);
CREATE TABLE error_counts (
	group_id TEXT NOT NULL,
	release TEXT NOT NULL,
	slot INTEGER NOT NULL,
	count INTEGER NOT NULL,
	PRIMARY KEY (group_id, release, slot)
);
CREATE INDEX error_counts_slot ON error_counts (slot);
CREATE TABLE error_samples (
	id INTEGER PRIMARY KEY,
	group_id TEXT NOT NULL,
	release TEXT NOT NULL,
	at INTEGER NOT NULL,
	message TEXT NOT NULL,
	text TEXT NOT NULL
);
CREATE INDEX error_samples_group ON error_samples (group_id, release, at);
CREATE INDEX error_samples_at ON error_samples (at);
`,
	// A design file's tokens (Canvas.ts): values its layers share by name, as `var(--name)`.
	// Kept as rows like its pages and layers, each with the edit count it last changed at.
	`
CREATE TABLE design_tokens (
	file TEXT NOT NULL,
	token TEXT NOT NULL,
	value TEXT NOT NULL,
	deleted INTEGER NOT NULL DEFAULT 0,
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, token)
) WITHOUT ROWID;
DROP TRIGGER docs_removed_canvas;
CREATE TRIGGER docs_removed_canvas AFTER DELETE ON docs BEGIN
	DELETE FROM design_pages WHERE file = old.id;
	DELETE FROM design_layers WHERE file = old.id;
	DELETE FROM design_tokens WHERE file = old.id;
	DELETE FROM design_ops WHERE file = old.id;
	DELETE FROM design_heads WHERE file = old.id;
	DELETE FROM design_versions WHERE file = old.id;
END;
`,
	`
-- A pull request the code host told of, on a project's repository: what it is called, where,
-- and how it stands. A reading, as a session's standing is: no history of its own. The issues
-- its body says it fixes are kept beside it; the moves they make are the issues' own history.
CREATE TABLE code_changes (
	id TEXT PRIMARY KEY,
	repo TEXT NOT NULL,
	number INTEGER NOT NULL,
	title TEXT NOT NULL,
	url TEXT NOT NULL,
	state TEXT NOT NULL,
	session TEXT,
	opened_at INTEGER NOT NULL,
	at INTEGER NOT NULL
);
CREATE INDEX code_changes_session ON code_changes (session) WHERE session IS NOT NULL;
CREATE TABLE code_change_fixes (
	change TEXT NOT NULL,
	issue TEXT NOT NULL,
	PRIMARY KEY (change, issue)
);
CREATE INDEX code_change_fixes_issue ON code_change_fixes (issue);
`,
	// an error group's issue, filed by the board when it spiked, and the day it last posted there
	`ALTER TABLE error_groups ADD COLUMN issue TEXT;
ALTER TABLE error_groups ADD COLUMN posted_day INTEGER;
`, // a pull request's head commit, and the checks the code host ran on it: readings, no history
	`
ALTER TABLE code_changes ADD COLUMN head TEXT;
-- when Kira first heard it was merged; at stays when it last heard anything of it
ALTER TABLE code_changes ADD COLUMN merged_at INTEGER;
CREATE TABLE code_change_checks (
	change TEXT NOT NULL,
	name TEXT NOT NULL,
	sha TEXT NOT NULL,
	status TEXT NOT NULL,
	conclusion TEXT,
	url TEXT,
	at INTEGER NOT NULL,
	PRIMARY KEY (change, name)
) WITHOUT ROWID;
`,
	// a deploy of the team's Workers, as kira first saw each version serve a call; an error
	// group resolved as quiet keeps the deploy that quieted it
	`CREATE TABLE deploys (
	id TEXT PRIMARY KEY,
	worker TEXT NOT NULL,
	version TEXT NOT NULL,
	number INTEGER NOT NULL,
	tag TEXT NOT NULL,
	message TEXT NOT NULL,
	sha TEXT,
	current INTEGER NOT NULL DEFAULT 1,
	first_seen INTEGER NOT NULL,
	last_seen INTEGER NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX deploys_version ON deploys (worker, version);
CREATE UNIQUE INDEX deploys_number ON deploys (worker, number);
CREATE INDEX deploys_seen ON deploys (worker, first_seen);
`,
	// a doc's text lines that people wrote: whether a bot still writes it directly is one look
	`CREATE INDEX changes_person_body ON changes (type, record) WHERE field = 'body' AND kind = 'person';
`,
	// the lake: fixed, read-only views of a few columns each, all a saved question may ask of
	// (Questions.ts); and dashboards, pages of charts that ask them
	`CREATE VIEW lake_issues AS
	SELECT status, priority, assignee, project, created_at, updated_at FROM issues WHERE archived = 0;
CREATE VIEW lake_sessions AS
	SELECT owner, project, harness, model, created_at FROM code_sessions WHERE archived = 0;
CREATE VIEW lake_changes AS SELECT type, field, by, kind, at FROM changes;
CREATE VIEW lake_error_counts AS
	SELECT error_groups.source AS source, error_counts.release AS release, error_counts.count AS count,
		error_counts.slot AS at
	FROM error_counts JOIN error_groups ON error_groups.id = error_counts.group_id;
CREATE TABLE dashboards (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	charts TEXT NOT NULL DEFAULT '[]',
	archived INTEGER NOT NULL DEFAULT 0,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX dashboards_listed ON dashboards (archived, created_at DESC, id);
`,
	`
-- A bot's memory: the one doc that lives under a bot, made the first time the bot asks for it. It never moves.
ALTER TABLE docs ADD COLUMN memory_of TEXT;
CREATE UNIQUE INDEX docs_memory_of ON docs (memory_of) WHERE memory_of IS NOT NULL;
`,
	`
-- A person's muted channels: a muted one tells them only of a mention. Personal, no history.
CREATE TABLE channel_mutes (
	person TEXT NOT NULL,
	channel TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (person, channel)
) WITHOUT ROWID;
-- The project a channel is about, if any: it shows on that project's page.
ALTER TABLE channels ADD COLUMN project TEXT;
CREATE INDEX channels_project ON channels (project) WHERE project IS NOT NULL;
-- a purged channel is nobody's to mute; a purged project is no channel's subject
CREATE TRIGGER channel_mutes_purged AFTER DELETE ON channels BEGIN
	DELETE FROM channel_mutes WHERE channel = old.id;
END;
CREATE TRIGGER channels_project_purged AFTER DELETE ON projects BEGIN
	UPDATE channels SET project = NULL WHERE project = old.id;
END;
`,
	`
-- A thread's replies, found from its top message: a person's threads count them.
CREATE INDEX messages_parent ON messages (parent, created_at) WHERE parent IS NOT NULL;
`,
	`
-- Components: a frame made to be used again, and instances drawn as one (Canvas.ts,
-- Instances.ts). An instance's content holds its own words for the component's texts.
ALTER TABLE design_layers ADD COLUMN component INTEGER NOT NULL DEFAULT 0;
ALTER TABLE design_layers ADD COLUMN master TEXT;
`,
	`
-- Automations: a trigger and steps that Checkfu runs; Kira keeps the record and decides.
CREATE TABLE automations (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	project TEXT,
	-- the newest version, and how many problems keep it from being turned on
	latest INTEGER NOT NULL DEFAULT 0,
	latest_digest TEXT,
	latest_problems INTEGER NOT NULL DEFAULT 0,
	-- the version that is on, or was last; who turned it on, and each outward step's policy
	live INTEGER,
	live_digest TEXT,
	turned_on INTEGER NOT NULL DEFAULT 0,
	turned_on_by TEXT,
	policies TEXT NOT NULL DEFAULT '{}',
	error_limit INTEGER NOT NULL DEFAULT 3,
	errors_in_row INTEGER NOT NULL DEFAULT 0,
	-- runs: the one in flight, how many triggers wait (at most 20), how many there have been
	run_in_flight TEXT,
	waiting INTEGER NOT NULL DEFAULT 0,
	runs INTEGER NOT NULL DEFAULT 0,
	-- the last schedule slot taken: a slot not later than it is never run
	last_slot INTEGER,
	-- Checkfu's copy: its id, and the digest last pushed to it
	checkfu_id TEXT,
	checkfu_digest TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX automations_listed ON automations (archived, created_at DESC, id);
CREATE INDEX automations_project ON automations (project) WHERE project IS NOT NULL;
-- What an automation does, one value per version, kept by its digest. Facts: never edited.
CREATE TABLE automation_versions (
	automation TEXT NOT NULL,
	number INTEGER NOT NULL,
	digest TEXT NOT NULL,
	definition TEXT NOT NULL,
	problems TEXT NOT NULL,
	by TEXT NOT NULL,
	outside INTEGER NOT NULL DEFAULT 0,
	at INTEGER NOT NULL,
	PRIMARY KEY (automation, number)
) WITHOUT ROWID;
-- Each delivery of a trigger, by its key: what makes it count once. Facts, kept a while.
CREATE TABLE automation_triggers (
	automation TEXT NOT NULL,
	key TEXT NOT NULL,
	outcome TEXT NOT NULL,
	why TEXT,
	run TEXT,
	at INTEGER NOT NULL,
	PRIMARY KEY (automation, key)
) WITHOUT ROWID;
CREATE INDEX automation_triggers_at ON automation_triggers (automation, at);
-- A run of an automation: Checkfu runs its steps, this is its record.
CREATE TABLE automation_runs (
	id TEXT PRIMARY KEY,
	automation TEXT NOT NULL,
	number INTEGER NOT NULL,
	version INTEGER NOT NULL,
	cause TEXT NOT NULL,
	trigger_key TEXT NOT NULL,
	for_person TEXT NOT NULL,
	outside INTEGER NOT NULL DEFAULT 0,
	dry INTEGER NOT NULL DEFAULT 0,
	budget INTEGER NOT NULL,
	spent INTEGER NOT NULL DEFAULT 0,
	depth INTEGER NOT NULL DEFAULT 0,
	before TEXT NOT NULL DEFAULT '[]',
	state TEXT NOT NULL,
	ended_how TEXT,
	waiting_on TEXT,
	checkfu_run TEXT,
	deadline INTEGER,
	counted INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	started_at INTEGER,
	ended_at INTEGER,
	UNIQUE (automation, number)
);
CREATE INDEX automation_runs_state ON automation_runs (state, automation);
-- a purged automation takes its versions, deliveries and runs with it
CREATE TRIGGER automations_purged AFTER DELETE ON automations BEGIN
	DELETE FROM automation_versions WHERE automation = old.id;
	DELETE FROM automation_triggers WHERE automation = old.id;
	DELETE FROM automation_runs WHERE automation = old.id;
END;
`,
	`
-- A run is a record whose facts the server writes: it needs the time of the last one.
ALTER TABLE automation_runs ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
`,
	`
-- Deliveries already taken from each sender, by the sender's own id for each: a replay is answered
-- as before and does nothing again. Kept thirty days, pruned as new ones come.
CREATE TABLE deliveries_seen (
	source TEXT NOT NULL,
	id TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (source, id)
);
CREATE INDEX deliveries_seen_at ON deliveries_seen (at);
-- An automation's webhook addresses: only a digest of each secret is kept. A new one retires the
-- one before, which still works for a short while so a sender being changed drops nothing.
CREATE TABLE automation_hooks (
	automation TEXT NOT NULL,
	secret_digest TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	retired_at INTEGER,
	PRIMARY KEY (automation, secret_digest)
);
CREATE TRIGGER automation_hooks_purged AFTER DELETE ON automations BEGIN
	DELETE FROM automation_hooks WHERE automation = old.id;
END;
-- when its webhook address was last made, for its history
ALTER TABLE automations ADD COLUMN hook_made_at INTEGER;
-- what a webhook delivered, for the run it started to read
ALTER TABLE automation_runs ADD COLUMN input TEXT;
`,
	`
-- the yes a run waits for at a step: the approval asked, and which step and visit it is for
ALTER TABLE automation_runs ADD COLUMN approval TEXT;
ALTER TABLE automation_runs ADD COLUMN approval_for TEXT;
`,
	`
-- What an automation tells the person who turned it on: it turned itself off, or it began dropping
-- triggers. The key makes each once: dropping is told once a day per automation.
CREATE TABLE automation_notices (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	person TEXT NOT NULL,
	automation TEXT NOT NULL,
	reason TEXT NOT NULL,
	why TEXT NOT NULL,
	key TEXT NOT NULL UNIQUE,
	state TEXT NOT NULL DEFAULT 'unread',
	at INTEGER NOT NULL
);
CREATE INDEX automation_notices_person ON automation_notices (person, state, at);
CREATE TRIGGER automation_notices_purged AFTER DELETE ON automations BEGIN
	DELETE FROM automation_notices WHERE automation = old.id;
END;
`,
	// A design file's fonts (Canvas.ts): family names its layers use, each drawn from a font file
	// attached to the design. Kept as rows like its tokens, each with the edit count it last
	// changed at.
	`
CREATE TABLE design_fonts (
	file TEXT NOT NULL,
	family TEXT NOT NULL,
	address TEXT NOT NULL,
	deleted INTEGER NOT NULL DEFAULT 0,
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, family)
) WITHOUT ROWID;
DROP TRIGGER docs_removed_canvas;
CREATE TRIGGER docs_removed_canvas AFTER DELETE ON docs BEGIN
	DELETE FROM design_pages WHERE file = old.id;
	DELETE FROM design_layers WHERE file = old.id;
	DELETE FROM design_tokens WHERE file = old.id;
	DELETE FROM design_fonts WHERE file = old.id;
	DELETE FROM design_ops WHERE file = old.id;
	DELETE FROM design_heads WHERE file = old.id;
	DELETE FROM design_versions WHERE file = old.id;
END;
`,
	// a channel's listener: the bot a person set to hear its unaddressed messages, or none
	`ALTER TABLE channels ADD COLUMN listener TEXT;`,
	`
-- An automation's dry twin on Checkfu: where its dry runs go, and the version's digest it holds.
ALTER TABLE automations ADD COLUMN dry_checkfu_id TEXT;
ALTER TABLE automations ADD COLUMN dry_sent TEXT;
-- what a dry run's outward steps would have sent, as JSON, secrets shown as such
ALTER TABLE automation_runs ADD COLUMN result TEXT;
`,
	`
-- A queue asks for the records its filters match: the lake's record views carry their ids, which
-- no dashboard is offered. When a queue is next to be asked, and when it last was.
DROP VIEW lake_issues;
CREATE VIEW lake_issues AS
	SELECT id, status, priority, assignee, project, created_at, updated_at FROM issues WHERE archived = 0;
DROP VIEW lake_sessions;
CREATE VIEW lake_sessions AS
	SELECT id, owner, project, harness, model, created_at FROM code_sessions WHERE archived = 0;
ALTER TABLE automations ADD COLUMN queue_due INTEGER;
ALTER TABLE automations ADD COLUMN queue_asked INTEGER;
`,
	`
-- First merged inside the entry before last, which stages that had already run it never ran
-- again: here as its own entry, each table and index only if it is not there yet, so a stage
-- that ran either form of that entry ends with them.
-- Bots that live in Kira: each is also a row in bots, its identity. What it is, as its person wrote
-- it, and what the agents' host made for it once it did: an agent, and a vault that keeps the key
-- the bot opens the door with. Only the key's digest is kept here.
CREATE TABLE IF NOT EXISTS hosted_bots (
	bot TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	emoji TEXT NOT NULL,
	instructions TEXT NOT NULL,
	model TEXT,
	door TEXT,
	agent TEXT,
	vault TEXT,
	key_digest TEXT UNIQUE,
	failure TEXT,
	behind INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
-- A member's conversations with their bot: each one session on the host, started with its first
-- message once the bot is made there.
CREATE TABLE IF NOT EXISTS bot_chats (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	title TEXT NOT NULL,
	first TEXT NOT NULL,
	run TEXT,
	failure TEXT,
	standing TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bot_chats_bot ON bot_chats (bot, person, updated_at);
CREATE INDEX IF NOT EXISTS bot_chats_unstarted ON bot_chats (run, failure, created_at);
`,
	`
-- An automation's runs by when they were made: its last result and what it spent today are read
-- from its newest runs, never by reading them all.
CREATE INDEX IF NOT EXISTS automation_runs_by_automation ON automation_runs (automation, created_at);
`,
	`
-- What an automation tells a person is a notice like any other: on the automation, its cause
-- saying why in words, at the moment it was told, once for its key. The old table's rows move over.
ALTER TABLE notice_causes ADD COLUMN why TEXT;
ALTER TABLE notice_causes ADD COLUMN at INTEGER;
ALTER TABLE notice_causes ADD COLUMN key TEXT;
CREATE UNIQUE INDEX notice_causes_key ON notice_causes (key) WHERE key IS NOT NULL;
INSERT INTO notices (person, subject_type, subject, state)
	SELECT person, 'automation', automation,
		CASE WHEN SUM(state = 'unread') > 0 THEN 'unread' WHEN SUM(state = 'read') > 0 THEN 'read' ELSE 'done' END
	FROM automation_notices GROUP BY person, automation;
INSERT INTO notice_causes (notice, seq, reason, source_type, source, live, why, at, key)
	-- each old row keeps its own place among its automation's causes: its id
	SELECT notices.id, a.id, a.reason,
		'automation', a.automation, 1, a.why, a.at, a.key
	FROM automation_notices AS a
	JOIN notices ON notices.person = a.person AND notices.subject_type = 'automation' AND notices.subject = a.automation;
CREATE TRIGGER automation_notices_gone AFTER DELETE ON automations BEGIN
	DELETE FROM notices WHERE subject_type = 'automation' AND subject = old.id;
END;
`,
	`
-- A person asked a run going to stop: the runner cancels it on Checkfu and ends it for them.
ALTER TABLE automation_runs ADD COLUMN stop_by TEXT;
`,
	`
-- What a bot that lives in Kira does on its own, on a schedule (BotTasks.ts): each time it comes
-- round it starts a chat with its words. Missed times are not caught up.
CREATE TABLE bot_tasks (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	prompt TEXT NOT NULL,
	cron TEXT NOT NULL,
	timezone TEXT NOT NULL,
	paused INTEGER NOT NULL DEFAULT 0,
	next_at INTEGER,
	last_chat TEXT,
	runs INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX bot_tasks_due ON bot_tasks (paused, next_at);
CREATE INDEX bot_tasks_bot ON bot_tasks (bot, person);
-- a chat a task started, and whether its person has heard what the bot answered
ALTER TABLE bot_chats ADD COLUMN task TEXT;
ALTER TABLE bot_chats ADD COLUMN told INTEGER NOT NULL DEFAULT 0;
CREATE INDEX bot_chats_unheard ON bot_chats (task, told, run);
-- what every bot is told changed (it can set itself tasks): each hears it before its next chat
UPDATE hosted_bots SET behind = 1 WHERE agent IS NOT NULL;
`,
	`
-- A person's rows, found by who they are assigned to: their open work reads them without
-- reading every table.
CREATE INDEX IF NOT EXISTS data_rows_assignee ON data_rows (assignee, archived);
`,
	`
-- What an import brings rows into: a table, for rows from a person's upload; null otherwise.
ALTER TABLE imports ADD COLUMN target TEXT;
`,
	`
-- A chat Kira woke its bot in, and when: a task's time came, or a coding session the bot started
-- stopped. Its bot's next answer goes to its person's inbox.
ALTER TABLE bot_chats ADD COLUMN woken_at INTEGER;
UPDATE bot_chats SET woken_at = created_at WHERE task IS NOT NULL AND told = 0;
CREATE INDEX bot_chats_woken ON bot_chats (woken_at) WHERE woken_at IS NOT NULL;
-- The coding sessions a bot that lives in Kira started from a chat: when one stops, the bot is
-- told in that chat, and answers its person there.
CREATE TABLE bot_code (
	code TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	chat TEXT NOT NULL,
	told INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX bot_code_waiting ON bot_code (told, created_at);
`,
	`
-- A bridge mirrors an outside chat workspace in (Bridge.ts). A bridged channel names where it is
-- from, '<system>:<its id there>'; a mirrored message the same, with when it was sent there, the
-- last edit taken and when it was deleted there. A placeholder holds a message not yet seen, for
-- an edit, a delete or a reply that came first.
ALTER TABLE channels ADD COLUMN bridged TEXT;
CREATE UNIQUE INDEX channels_bridged ON channels (bridged) WHERE bridged IS NOT NULL;
ALTER TABLE messages ADD COLUMN source TEXT;
ALTER TABLE messages ADD COLUMN sent_at INTEGER;
ALTER TABLE messages ADD COLUMN mirror_edited_at INTEGER;
ALTER TABLE messages ADD COLUMN mirror_deleted_at INTEGER;
ALTER TABLE messages ADD COLUMN placeholder INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX messages_source ON messages (source) WHERE source IS NOT NULL;
`,
	`
-- A connection: one outside server an agent was given (Connections.ts). Its credential is in the
-- agent's vault on Checkfu, never here. 'checked' holds what a passing check found, until a person
-- confirms it; 'tools_digest' is the board's digest of what they confirmed.
CREATE TABLE connections (
	id TEXT PRIMARY KEY,
	owner TEXT NOT NULL,
	server TEXT NOT NULL,
	signed_in_by TEXT,
	brings_outside INTEGER NOT NULL DEFAULT 1,
	own_account TEXT,
	tools_digest TEXT,
	attempt INTEGER NOT NULL DEFAULT 1,
	checked TEXT,
	checking_since INTEGER,
	state TEXT NOT NULL,
	why TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX connections_owner ON connections (owner, state);
CREATE INDEX connections_checking ON connections (checking_since) WHERE state = 'checking';
-- A tool a person confirmed on a connection, with its policy; a dropped one is archived, so off.
CREATE TABLE connection_tools (
	id TEXT PRIMARY KEY,
	connection TEXT NOT NULL,
	name TEXT NOT NULL,
	description TEXT NOT NULL,
	read_only INTEGER NOT NULL,
	policy TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX connection_tools_of ON connection_tools (connection, name);
`,
	`
-- A member's chats with their bot are sessions like any other: one table holds every piece of
-- agent work. A row with a bot is a chat its person has with that bot, on the agents' host; its
-- first words are its prompt and its host run its checkfu. How the bot last stood, the task that
-- woke it, and whether its person has heard its answer come with it.
ALTER TABLE code_sessions ADD COLUMN bot TEXT;
ALTER TABLE code_sessions ADD COLUMN standing TEXT;
ALTER TABLE code_sessions ADD COLUMN task TEXT;
ALTER TABLE code_sessions ADD COLUMN told INTEGER NOT NULL DEFAULT 0;
ALTER TABLE code_sessions ADD COLUMN woken_at INTEGER;
INSERT INTO code_sessions
	(id, owner, title, prompt, harness, checkfu, failure, bot, standing, task, told, woken_at, created_at, updated_at)
	SELECT id, person, title, first, 'pi', run, failure, bot, standing, task, told, woken_at, created_at, updated_at
	FROM bot_chats;
DROP INDEX IF EXISTS bot_chats_bot;
DROP INDEX IF EXISTS bot_chats_unstarted;
DROP INDEX IF EXISTS bot_chats_unheard;
DROP INDEX IF EXISTS bot_chats_woken;
DROP TABLE IF EXISTS bot_chats;
CREATE INDEX code_sessions_bot ON code_sessions (bot, owner, updated_at) WHERE bot IS NOT NULL;
CREATE INDEX code_sessions_unstarted_chats ON code_sessions (created_at) WHERE bot IS NOT NULL AND checkfu IS NULL AND failure IS NULL;
CREATE INDEX code_sessions_woken ON code_sessions (woken_at) WHERE woken_at IS NOT NULL;
`,
	`
-- A standing approval (Standing.ts): one bot may use one tool on one connection without a yes,
-- with the input fields fixed, for so many uses, until a day at most thirty days away. Each use
-- is kept as the input's digest and its fields' names, never their values.
CREATE TABLE standing_approvals (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	connection TEXT NOT NULL,
	tool TEXT NOT NULL,
	fixed TEXT NOT NULL,
	uses INTEGER NOT NULL,
	remaining INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	state TEXT NOT NULL,
	granted_by TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX standing_for ON standing_approvals (bot, connection, tool, state);
CREATE INDEX standing_of ON standing_approvals (connection, state);
CREATE TABLE standing_uses (
	standing TEXT NOT NULL,
	at INTEGER NOT NULL,
	digest TEXT NOT NULL,
	summary TEXT NOT NULL
);
CREATE INDEX standing_uses_of ON standing_uses (standing, at);
`,
	`
-- Why a session ended, said once when it does: finished, failed, stopped, at_budget, timed_out
-- or refused. Null before it ends, and for one that ended before this was kept.
ALTER TABLE code_sessions ADD COLUMN ended_why TEXT;
`,
	`
-- A session's seat: the bot that started it, the thread it was asked in, and the person it is
-- for. A seat holds one session at a time, so asking again there reaches the one already
-- working rather than starting another; a person's own sessions, asked in no thread, have none.
-- Sessions from before keep no seat. The board keeps the rule, not an index, so no old pair of
-- sessions can stop this from running.
ALTER TABLE code_sessions ADD COLUMN asked_by TEXT;
ALTER TABLE code_sessions ADD COLUMN thread TEXT;
CREATE INDEX code_sessions_seat ON code_sessions (thread, asked_by, owner) WHERE thread IS NOT NULL;
`,
	`
-- The counter an issue's number came from (Issues.ts ISSUE_COUNTER), kept beside the number
-- wherever the issue goes, so a team's own counter is a new key later. Every issue so far
-- counted on the workspace's one key.
ALTER TABLE issues ADD COLUMN counter TEXT NOT NULL DEFAULT 'issue';
`,
	`
-- Whether a session's person has looked over what it did, once it ended: set and undone as a
-- change of its own, like archived.
ALTER TABLE code_sessions ADD COLUMN reviewed INTEGER NOT NULL DEFAULT 0;
-- sessions that ended before this count as looked over: only those that end after it wait for it
UPDATE code_sessions SET reviewed = 1 WHERE state = 'ended';
`,
	`
-- A design file's text styles (Canvas.ts): named type its texts share, written through into
-- each text's styles. Rows like its tokens and fonts, each with the edit count it last changed at;
-- a layer names the one it uses.
CREATE TABLE design_text_styles (
	file TEXT NOT NULL,
	style TEXT NOT NULL,
	font_family TEXT NOT NULL,
	font_size TEXT NOT NULL,
	font_weight TEXT NOT NULL,
	line_height TEXT NOT NULL,
	letter_spacing TEXT NOT NULL,
	deleted INTEGER NOT NULL DEFAULT 0,
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, style)
) WITHOUT ROWID;
ALTER TABLE design_layers ADD COLUMN text_style TEXT;
DROP TRIGGER IF EXISTS docs_removed_canvas;
CREATE TRIGGER docs_removed_canvas AFTER DELETE ON docs BEGIN
	DELETE FROM design_pages WHERE file = old.id;
	DELETE FROM design_layers WHERE file = old.id;
	DELETE FROM design_tokens WHERE file = old.id;
	DELETE FROM design_fonts WHERE file = old.id;
	DELETE FROM design_text_styles WHERE file = old.id;
	DELETE FROM design_ops WHERE file = old.id;
	DELETE FROM design_heads WHERE file = old.id;
	DELETE FROM design_versions WHERE file = old.id;
END;
`,
	`
-- Where a click on a layer goes when its design is presented (Canvas.ts): a frame straight on
-- a page, by id, or nothing
ALTER TABLE design_layers ADD COLUMN link TEXT;
`,
	`
-- Where a comment on a design was pinned (Messages.ts, Spot.place): its page, and a point on it
-- in the page's own pixels. The pin stays there once its layer is deleted
ALTER TABLE messages ADD COLUMN spot_page TEXT;
ALTER TABLE messages ADD COLUMN spot_x REAL;
ALTER TABLE messages ADD COLUMN spot_y REAL;
`,
	`
-- What is drawn on a whiteboard (Whiteboards.ts): its shapes, each as the screen describes it,
-- inside another shape or on the board itself, in paint order among those beside it
CREATE TABLE whiteboard_shapes (
	doc TEXT NOT NULL,
	id TEXT NOT NULL,
	parent TEXT,
	place INTEGER NOT NULL,
	shape TEXT NOT NULL,
	PRIMARY KEY (doc, id)
) WITHOUT ROWID;
CREATE TRIGGER docs_removed_shapes AFTER DELETE ON docs BEGIN
	DELETE FROM whiteboard_shapes WHERE doc = old.id;
END;
`,
	`
-- Bots may search the web now: each bot already made is sent its new tools before its next chat.
UPDATE hosted_bots SET behind = 1 WHERE agent IS NOT NULL;
`,
	`
-- Where a person's clock is (an IANA time zone), as their browser last said: their bot sets its
-- tasks by it. NULL until they have talked to a bot.
ALTER TABLE person_settings ADD COLUMN timezone TEXT;
`,
	`
-- What each of a whiteboard's newest steps changed (Whiteboards.ts), so its line of history can
-- be undone: the shapes it touched, and how each was before it. That is null for a step too
-- large to keep; the shapes it touched are still named, so a later undo leaves them alone
CREATE TABLE whiteboard_steps (
	doc TEXT NOT NULL,
	mark INTEGER NOT NULL,
	touched TEXT NOT NULL,
	was TEXT,
	PRIMARY KEY (doc, mark)
) WITHOUT ROWID;
DROP TRIGGER docs_removed_shapes;
CREATE TRIGGER docs_removed_shapes AFTER DELETE ON docs BEGIN
	DELETE FROM whiteboard_shapes WHERE doc = old.id;
	DELETE FROM whiteboard_steps WHERE doc = old.id;
END;
`,
	`
-- What a search finds in a doc beyond its title and its text: a whiteboard's are the words on
-- its shapes (Whiteboards.ts). The index of a doc's words holds all three
ALTER TABLE docs ADD COLUMN words TEXT NOT NULL DEFAULT '';
DROP TRIGGER doc_words_added;
CREATE TRIGGER doc_words_added AFTER INSERT ON docs BEGIN
	INSERT INTO doc_words (rowid, words) VALUES (new.rowid, new.title || ' ' || new.text || ' ' || new.words);
END;
DROP TRIGGER doc_words_changed;
CREATE TRIGGER doc_words_changed AFTER UPDATE OF title, text, words ON docs BEGIN
	INSERT OR REPLACE INTO doc_words (rowid, words) VALUES (new.rowid, new.title || ' ' || new.text || ' ' || new.words);
END;
-- the whiteboards drawn before this are found by their words too
UPDATE docs SET words = substr(coalesce((
	SELECT group_concat(said, ' ') FROM (
		SELECT trim(json_extract(shape, '$.text')) AS said FROM whiteboard_shapes
		WHERE doc = docs.id AND instr(shape, '"text"') > 0 AND json_type(shape, '$.text') = 'text'
			AND trim(json_extract(shape, '$.text')) <> ''
		ORDER BY parent, place
	)
), ''), 1, 100000) WHERE kind = 'whiteboard';
`,
	`
-- A chat Kira started because messages name its bot: the time of the newest of them then. A bot
-- is woken again only for a mention newer than its last such chat's.
ALTER TABLE code_sessions ADD COLUMN named_at INTEGER;
CREATE INDEX code_sessions_named ON code_sessions (bot, named_at) WHERE named_at IS NOT NULL;
`,
	`
-- Files a person gave a chat before it started: each already on the host, placed in the chat's
-- session when it starts. Kept by the person who sent it, so no one adds to another's chat.
CREATE TABLE bot_chat_files (
	chat TEXT NOT NULL,
	person TEXT NOT NULL,
	file TEXT NOT NULL,
	path TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (chat, file)
) STRICT;
`,
	`
-- What a bot that lives in Kira does when a person says something in a channel: a chat starts
-- with its words when a message says its phrase. seen_at is the time of the newest message it
-- has taken in: only later ones start it.
CREATE TABLE bot_watches (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	prompt TEXT NOT NULL,
	phrase TEXT NOT NULL,
	paused INTEGER NOT NULL DEFAULT 0,
	seen_at INTEGER NOT NULL,
	last_chat TEXT,
	runs INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX bot_watches_bot ON bot_watches (bot, person);
`,
	`
-- A bot its person offers to teammates as a template: they may copy its name, instructions,
-- tasks and watches into a bot of their own. Never its memory, chats or connections.
ALTER TABLE hosted_bots ADD COLUMN offered INTEGER NOT NULL DEFAULT 0;
`,
	`
-- Why a run that failed failed, in words: what the host said, or why it never reached the host.
-- A person reads it on the run's row. Null for a run that did not fail, or failed before this.
ALTER TABLE automation_runs ADD COLUMN why TEXT;
`,
	`
-- Where on its machine a session works, as the machine last said: the folder itself, or a
-- worktree and branch of its own (SessionPlace in MachineWords.ts, as JSON). NULL on the host,
-- and for one whose machine has not said.
ALTER TABLE code_sessions ADD COLUMN place TEXT;
`,
	`
-- What a session on a machine changed in its worktree, as the machine last read it: its files
-- against where its branch began, names and line counts only (SessionWork in MachineWords.ts,
-- as JSON). NULL on the host, in a folder that is no repository, and before the machine said.
ALTER TABLE code_sessions ADD COLUMN work TEXT;
`,
	`
-- A direct conversation: a channel only its members read (Channels.ts, readable). Its members are
-- people, fixed when it starts; \`direct\` is their addresses, sorted and joined by commas, so the
-- same people starting one again open the one they have. NULL for every other channel.
ALTER TABLE channels ADD COLUMN direct TEXT;
CREATE UNIQUE INDEX channels_direct ON channels (direct) WHERE direct IS NOT NULL;
CREATE TABLE channel_members (
	channel TEXT NOT NULL,
	person TEXT NOT NULL,
	PRIMARY KEY (channel, person)
) STRICT;
CREATE INDEX channel_members_person ON channel_members (person);
CREATE TRIGGER channel_members_purged AFTER DELETE ON channels BEGIN
	DELETE FROM channel_members WHERE channel = old.id;
END;
`,
	`
-- What is kept of what a session's terminal on a machine showed: how many bytes, and when its
-- machine last sent them (SessionShown in MachineWords.ts, as JSON). The text is in the
-- workspace's bucket under a key made of the session's id. NULL when nothing is kept: on the
-- host, before the machine sent any, and once the session is archived and its bytes deleted.
ALTER TABLE code_sessions ADD COLUMN shown TEXT;
`,
	`
-- A bot its person shares with the workspace: every member may chat with it, each in chats of
-- their own, and only its person changes it. In a teammate's chat it acts for that teammate and
-- never its person, on a door key of the teammate's own: one row each, asked for at their first
-- chat and made by the server on the host (its vault holds the key; only the key's digest is here).
-- A row goes with what it stands on: the bot unshared or removed, or either person removed.
ALTER TABLE hosted_bots ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;
-- the person a bot uploaded a file for: a shared bot's uploads for one person aren't another's
ALTER TABLE files ADD COLUMN uploaded_for TEXT;
CREATE TABLE hosted_bot_keys (
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	vault TEXT,
	key_digest TEXT UNIQUE,
	failure TEXT,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (bot, person)
) STRICT;
-- key_digest's UNIQUE is the door's look-up by key (byKey); this one is a person leaving's
CREATE INDEX hosted_bot_keys_person ON hosted_bot_keys (person);
-- the host's vault of a key that went: the server drops it there, then the row
CREATE TABLE hosted_vaults_gone (vault TEXT PRIMARY KEY) STRICT;
CREATE TRIGGER hosted_bot_keys_gone BEFORE DELETE ON hosted_bot_keys
WHEN old.vault IS NOT NULL BEGIN
	INSERT OR IGNORE INTO hosted_vaults_gone (vault) VALUES (old.vault);
END;
-- in the same write as what it stands on, whatever changed it
CREATE TRIGGER hosted_bot_keys_unshared AFTER UPDATE OF shared ON hosted_bots
WHEN new.shared = 0 BEGIN
	DELETE FROM hosted_bot_keys WHERE bot = old.bot;
END;
CREATE TRIGGER hosted_bot_keys_bot_removed AFTER DELETE ON hosted_bots BEGIN
	DELETE FROM hosted_bot_keys WHERE bot = old.bot;
END;
CREATE TRIGGER hosted_bot_keys_bot_disconnected AFTER UPDATE OF connected ON bots
WHEN new.connected = 0 BEGIN
	DELETE FROM hosted_bot_keys WHERE bot = old.id;
END;
-- a person who leaves takes their keys, and their bots are shared no longer: a bot whose person
-- is gone answers no one. Back again, they share it again by choice, and teammates get new keys
CREATE TRIGGER hosted_bot_keys_person_left AFTER UPDATE OF state ON people
WHEN new.state != 'active' BEGIN
	UPDATE hosted_bots SET shared = 0
	WHERE shared = 1 AND bot IN (SELECT id FROM bots WHERE owner = old.email);
	DELETE FROM hosted_bot_keys
	WHERE person = old.email OR bot IN (SELECT id FROM bots WHERE owner = old.email);
END;
`,
	// labels: the workspace's list of them, and the ids each issue carries (sorted JSON, so the same
	// set is the same text). Two live labels never share a name, whatever its case.
	`
CREATE TABLE labels (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	color TEXT NOT NULL DEFAULT 'gray',
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX labels_name ON labels (lower(name)) WHERE archived = 0;
ALTER TABLE issues ADD COLUMN labels TEXT NOT NULL DEFAULT '[]';
`,
	// what a session on the host stops to ask its person before: 'never', as every one before, or
	// 'commands_and_files'
	`
ALTER TABLE code_sessions ADD COLUMN asks TEXT NOT NULL DEFAULT 'never';
`,
	// when a bot's, or an automation's, host was found not to know it any more (a host replaced) and
	// it was made there again: its page says so
	`
ALTER TABLE hosted_bots ADD COLUMN remade_at INTEGER;
ALTER TABLE automations ADD COLUMN remade_at INTEGER;
`,
	// a test of a draft: a dry run that stops after one step. Null for a run of the whole of it.
	`
ALTER TABLE automation_runs ADD COLUMN only_step TEXT;
`,
	// what a bot's chat has used of its model so far, in tokens, as its host last counted them
	`
ALTER TABLE code_sessions ADD COLUMN tokens INTEGER NOT NULL DEFAULT 0;
`,
	// the day an issue is due, as a number (20261231), or null for none
	`
ALTER TABLE issues ADD COLUMN due INTEGER;
`,
	// a private channel: only its members read it (Channels.ts, readable), each a row of
	// channel_members as a direct conversation's are; its maker is the first, and a member adds
	// others. 0 for every other channel, a direct conversation too (that one is held by `direct`).
	`
ALTER TABLE channels ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
`,
	// what each step of a run that kira runs itself took in and gave back, one row for each visit
	// of a step (a loop back visits again). A step that waits has a row with no `finished_at`;
	// what it waits for is in `output`. Gone with its run.
	`
CREATE TABLE IF NOT EXISTS automation_step_outputs (
	run TEXT NOT NULL,
	step TEXT NOT NULL,
	visit INTEGER NOT NULL,
	output TEXT,
	failed INTEGER NOT NULL DEFAULT 0,
	started_at INTEGER NOT NULL,
	finished_at INTEGER,
	PRIMARY KEY (run, step, visit)
) STRICT;
CREATE TRIGGER IF NOT EXISTS automation_step_outputs_with_run AFTER DELETE ON automation_runs BEGIN
	DELETE FROM automation_step_outputs WHERE run = old.id;
END;
`,
	// the automation that files an issue again and again: on the issue it was made from and on each
	// one it files (Repeats.ts). Null for an issue that doesn't repeat.
	`
ALTER TABLE issues ADD COLUMN repeats TEXT;
CREATE INDEX issues_repeats ON issues (repeats, number) WHERE repeats IS NOT NULL;
`,
	// when an issue is to have reached the status a rule wants (Slas.ts), which rule says so, and
	// what was told of it: null, 'soon' or 'breached'. All null for one no rule is for.
	`
ALTER TABLE issues ADD COLUMN sla_rule TEXT;
ALTER TABLE issues ADD COLUMN sla_by INTEGER;
ALTER TABLE issues ADD COLUMN sla_told TEXT;
CREATE INDEX issues_sla ON issues (sla_by) WHERE sla_by IS NOT NULL;
`,
	// what a saved view shows beyond its grouping and order (Views.ts ViewDisplay): properties
	// pressed off, a second grouping, sub-issues listed, empty groups drawn; '{}' is all plain
	`
ALTER TABLE views ADD COLUMN display TEXT NOT NULL DEFAULT '{}';
`,
	// the files a design's font is drawn from, once they have been read: each one's weight and slant,
	// and what the family can do (FontFile.ts). Null for a font of one file nobody has read.
	`
ALTER TABLE design_fonts ADD COLUMN faces TEXT;
`,
	// the color behind a design page's layers (Canvas.ts): a CSS color or a color token. Null draws
	// the canvas's own.
	`
ALTER TABLE design_pages ADD COLUMN background TEXT;
`,
	// what a whiteboard is drawn on, by name (Whiteboards.ts Background). Null for the plain sheet,
	// and for every doc that is not a whiteboard.
	`
ALTER TABLE docs ADD COLUMN background TEXT;
`,
	// the parts of a text drawn differently from the rest of it, beside its words, which stay plain
	// (Runs.ts). Null for a text drawn all alike, and for every other layer.
	`
ALTER TABLE design_layers ADD COLUMN runs TEXT;
`,
	// a secret a person's automations sign in with (AutomationSecrets.ts): its name, the address and
	// the header it is bound to, and where the agent service keeps its value. Never the value, nor
	// its digest: one of a short key can be guessed. A secret that goes, with its person too, has
	// its vault dropped on the host as a teammate's key has (hosted_vaults_gone).
	`
CREATE TABLE automation_secrets (
	owner TEXT NOT NULL,
	name TEXT NOT NULL,
	site TEXT NOT NULL,
	header TEXT NOT NULL,
	before TEXT NOT NULL,
	vault TEXT NOT NULL,
	credential TEXT NOT NULL,
	made_at INTEGER NOT NULL,
	replaced_at INTEGER,
	PRIMARY KEY (owner, name)
) STRICT;
CREATE TRIGGER automation_secrets_gone BEFORE DELETE ON automation_secrets BEGIN
	INSERT OR IGNORE INTO hosted_vaults_gone (vault) VALUES (old.vault);
END;
CREATE TRIGGER automation_secrets_person_left AFTER UPDATE OF state ON people
WHEN new.state != 'active' BEGIN
	DELETE FROM automation_secrets WHERE owner = old.email;
END;
`,
	// the automation run a change was made in, by its id: its line says so, and everything one run
	// changed is undone together. Null for a change no run made, and for every one before this
	`
ALTER TABLE changes ADD COLUMN via_run TEXT;
CREATE INDEX changes_via_run ON changes (via_run, seq) WHERE via_run IS NOT NULL;
`,
	// a channel's pinned messages: a pin is a record (made, taken off by archiving it, undone like any
	// change), one live pin for a message
	`
CREATE TABLE channel_pins (
	id TEXT PRIMARY KEY,
	channel TEXT NOT NULL,
	message TEXT NOT NULL,
	by TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX channel_pins_live ON channel_pins (message) WHERE archived = 0;
CREATE INDEX channel_pins_of_channel ON channel_pins (channel, archived, created_at);
`,
	// a frame's layout guides (LayerGuides.ts): the list of them as JSON, null for none. They are
	// drawn over the frame while it is designed and are in no export.
	`
ALTER TABLE design_layers ADD COLUMN guides TEXT;
`,
	// the whiteboard library (WhiteboardItems.ts): shapes put aside to use again, for the workspace.
	// One taken out is archived, so it can be put back.
	`
CREATE TABLE whiteboard_items (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	shapes TEXT NOT NULL,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0
) STRICT;
`,
	// where an issue stands in the manual order everyone shares (Issues.ts reorder): a place, as text
	// that sorts, with room between any two (Body.ts placeBetween). Null until it is put somewhere.
	`
ALTER TABLE issues ADD COLUMN place TEXT;
CREATE INDEX issues_place ON issues (place) WHERE place IS NOT NULL;
`,
	// what a design's token is for, in words (ThemeCss.ts). Null where nothing is said, as for every
	// token before this.
	`
ALTER TABLE design_tokens ADD COLUMN description TEXT;
`,
	// how big an issue is, in plain points (Issues.ts ESTIMATES): null for none
	`
ALTER TABLE issues ADD COLUMN estimate INTEGER;
`,
	// a bot asking its person for a secret: the words of the ask, never the value. The card in the
	// bot's chat sends the value to the agent service by the ask's id; saving closes it
	`
CREATE TABLE secret_asks (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	name TEXT NOT NULL,
	site TEXT NOT NULL,
	header TEXT NOT NULL,
	before TEXT NOT NULL,
	why TEXT NOT NULL,
	asked_at INTEGER NOT NULL,
	outside INTEGER NOT NULL DEFAULT 0,
	ended_at INTEGER,
	ended TEXT
) STRICT;
CREATE UNIQUE INDEX secret_asks_open ON secret_asks (person, bot, name) WHERE ended_at IS NULL;
`,
	// how a doc looks beside its name and at its top: one emoji, and a picture stored with a doc's
	// files, by its id (Docs.ts). Null for none, as for every doc before this.
	`
ALTER TABLE docs ADD COLUMN icon TEXT;
ALTER TABLE docs ADD COLUMN cover TEXT;
`,
	// a project's milestones (Milestones.ts): a name, a day it is meant to be done by, a place among the
	// project's (text that sorts, Body.ts placeBetween), archived to delete
	`
CREATE TABLE milestones (
	id TEXT PRIMARY KEY,
	project TEXT NOT NULL,
	name TEXT NOT NULL,
	target INTEGER,
	position TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX milestones_of_project ON milestones (project, archived, position);
`,
	// the milestone an issue belongs to, by id: read as none while it is archived or of another project
	`
ALTER TABLE issues ADD COLUMN milestone TEXT;
CREATE INDEX issues_milestone ON issues (milestone) WHERE milestone IS NOT NULL;
`,
	// a bot's one continuous conversation with each person: the chat of theirs marked main, one
	// for each bot and person. Reset conversation clears the mark (a change that can be undone,
	// unless a new one was started since); the next message makes the new one. Every other
	// chat, task run and watch run is an earlier conversation, as it was
	`
ALTER TABLE code_sessions ADD COLUMN main INTEGER;
CREATE UNIQUE INDEX code_sessions_main ON code_sessions (bot, owner) WHERE main = 1;
`,
	// when its owner asked for a session on their machine to end (CodeSessions.ts): its machine ends it, at
	// once or when it is back. Null for none, as for every session before this.
	`
ALTER TABLE code_sessions ADD COLUMN end_asked_at INTEGER;
`,
	// what its agent waits on, or how it came to rest, beside `state` (StandingDetail, as JSON): a
	// reading its machine sends, gone when the session ends. Null where its program says nothing.
	`
ALTER TABLE code_sessions ADD COLUMN standing_detail TEXT;
`,
	// how a table is shown, as one JSON value (TableViews.ts); null until someone arranges it
	`
ALTER TABLE data_tables ADD COLUMN views TEXT;
`,
	// how long a hosted coding session of a project may work before it is ended for it: its hours.
	// Null is the standard one hour (SESSION_HOURS_DEFAULT), so long work is possible on purpose
	`
ALTER TABLE projects ADD COLUMN session_hours INTEGER;
`,
	// what people say of the lines a session changed (CodeComments.ts), with the code as it was then
	// (cut at 2,000 characters: `cut`). `batch` is the message it goes to the agent in, `sent_at` when
	// the host took it. And which version of each file a person looked at: their own, with no history
	`
CREATE TABLE code_comments (
	id TEXT PRIMARY KEY,
	session TEXT NOT NULL,
	path TEXT NOT NULL,
	side TEXT NOT NULL,
	from_line INTEGER NOT NULL,
	to_line INTEGER NOT NULL,
	quoted TEXT NOT NULL,
	cut INTEGER NOT NULL DEFAULT 0,
	text TEXT NOT NULL,
	by TEXT NOT NULL,
	batch TEXT,
	sent_at INTEGER,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX code_comments_session ON code_comments (session, archived, created_at);
CREATE TABLE code_viewed (
	session TEXT NOT NULL,
	person TEXT NOT NULL,
	path TEXT NOT NULL,
	mark TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (session, person, path)
) STRICT, WITHOUT ROWID;
`,
	// runs still to stop on the host: over in kira, where a person stopped each while it was being
	// started, and the host failed to stop it. Each pass asks again; once it is stopped, or the host no
	// longer has it, the row goes. Apart from the run's own row: the host's run may spend whether or
	// not kira still holds its automation.
	`
CREATE TABLE host_runs_to_stop (
	checkfu_run TEXT PRIMARY KEY,
	run TEXT NOT NULL,
	since INTEGER NOT NULL
) STRICT;
CREATE INDEX host_runs_to_stop_run ON host_runs_to_stop (run);
`,
	// What a person wrote to a session whose agent was busy, kept until it can be sent: one table for
	// a session on the host, on a machine, and a bot's chat. `held` says why it is not sent by itself
	// (written while its machine was away); `sending_at` is when it was claimed to be sent, which with
	// the row still there says it may have been sent. The words go when it is sent or taken back.
	`
CREATE TABLE code_waiting (
	id TEXT PRIMARY KEY,
	session TEXT NOT NULL,
	text TEXT NOT NULL,
	pictures TEXT,
	by TEXT NOT NULL,
	at INTEGER NOT NULL,
	held TEXT,
	sending_at INTEGER
) STRICT;
CREATE INDEX code_waiting_session ON code_waiting (session, at);
`,
	// the terminals a session on a machine has besides its agent's (CodeTerminals.ts): what its owner
	// wants and what the machine last said. `role` is shell or agent, `tool` the agent's. A row goes when
	// its terminal is over
	`
CREATE TABLE code_terminals (
	id TEXT PRIMARY KEY,
	session TEXT NOT NULL,
	role TEXT NOT NULL,
	tool TEXT,
	title TEXT NOT NULL,
	terminal TEXT,
	state TEXT,
	close_asked_at INTEGER,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX code_terminals_of_session ON code_terminals (session, created_at);
`,
	// a short sound when a session of a person's comes to rest or asks: off until they turn it on
	`
ALTER TABLE person_settings ADD COLUMN notify_sound INTEGER NOT NULL DEFAULT 0;
`, // how far its agent's plan is, as its latest plan tool call set it (the screens' "3 of 7"): the
	// steps done and all of them. Null until it has a plan. Written only when the numbers change, and
	// never moves `updated_at`: that counts from when its run last moved, which a plan is not.
	`
ALTER TABLE code_sessions ADD COLUMN plan_done INTEGER;
ALTER TABLE code_sessions ADD COLUMN plan_all INTEGER;
`,
	// a project's saved prompts for its coding sessions, as JSON: see SavedPrompts.ts. None: null
	`
ALTER TABLE projects ADD COLUMN prompts TEXT;
`, // a project's cloud environment (CloudEnvironment.ts): what its sessions' machines have installed
	// and how they reach out, with the agent service's environment made for it, as one JSON value;
	// null until someone sets it. One column, so an undo puts back a setting with its own environment.
	`
ALTER TABLE projects ADD COLUMN cloud TEXT;
`,
	// an ask for a key may be for one of the bot's own connections: its id. Saving then puts the key
	// in the bot's vault as that connection's, if the connection is still the one the card showed
	`
ALTER TABLE secret_asks ADD COLUMN connection TEXT;
`,
	// what people and bots write on a pull request at the code host (PullComments.ts): words from
	// outside, kept until they are sent to its session's agent and after. `writer` is author, member,
	// bot or other; `batch` names the message one goes in, from when it is picked
	`
CREATE TABLE code_change_comments (
	id TEXT PRIMARY KEY,
	change TEXT NOT NULL,
	author TEXT NOT NULL,
	writer TEXT NOT NULL,
	verdict TEXT,
	body TEXT NOT NULL,
	path TEXT,
	line INTEGER,
	url TEXT,
	at INTEGER NOT NULL,
	batch TEXT,
	sent_at INTEGER
) STRICT;
CREATE INDEX code_change_comments_change ON code_change_comments (change, at);
-- each message Kira sent a session by itself about its pull request, which the limits count: sha is
-- the commit whose failed checks it told of, sent_at null until the host is known to have it
CREATE TABLE code_change_tells (
	batch TEXT PRIMARY KEY,
	change TEXT NOT NULL,
	session TEXT NOT NULL,
	sha TEXT,
	at INTEGER NOT NULL,
	sent_at INTEGER
) STRICT;
CREATE INDEX code_change_tells_session ON code_change_tells (session, at);
CREATE INDEX code_change_tells_change ON code_change_tells (change, at);
-- when Kira's next message about it is due; null with none
ALTER TABLE code_changes ADD COLUMN tell_at INTEGER;
CREATE INDEX code_changes_tell ON code_changes (tell_at) WHERE tell_at IS NOT NULL;
-- what a project does when a review asks for changes or checks fail: 'agent' tells the session's
-- agent, null asks its owner; and the bots whose comments count, by name
ALTER TABLE projects ADD COLUMN review_tells TEXT;
ALTER TABLE projects ADD COLUMN review_bots TEXT;
`,
	// what makes a new worktree of a project's repository ready on a person's machine (SetupWords.ts):
	// its script and the files to copy, null for none; and on a session, as JSON, what its machine last
	// said of it and what the machine's owner answered
	`
ALTER TABLE projects ADD COLUMN setup_script TEXT;
ALTER TABLE projects ADD COLUMN copy_files TEXT;
ALTER TABLE code_sessions ADD COLUMN setup TEXT;
ALTER TABLE code_sessions ADD COLUMN setup_answer TEXT;
`,
	// a session its person keeps at the top of their list (1), until they take it off
	`
ALTER TABLE code_sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
`,
	// files a person gave a session before it began (CODE-32): each already on the host, placed in its
	// run's uploads when the session starts. Kept by the person who sent it and for the id the page chose
	// for the session, so no one adds to another's; a file is held once (the host's file id is unique).
	`
CREATE TABLE code_start_files (
	session TEXT NOT NULL,
	person TEXT NOT NULL,
	file TEXT NOT NULL UNIQUE,
	path TEXT NOT NULL,
	name TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (session, file)
) STRICT;
CREATE INDEX code_start_files_age ON code_start_files (created_at);
`, // what a bot keeps from one conversation to the next (BotNotes.ts): notes by path, private to the
	// bot and its person, with a line of history for each change (a note's changes are not lines in
	// `changes`, which many readers see). A change with `was` null made the note, `now` null dropped
	// it; `kind` says who: the bot, its person, an undo (`undoes` names the line) or the move of
	// the old memory doc. Each bot's memory doc becomes the note memory.md of its owner, if it has
	// words and they fit; the doc is kept, untouched, and read by nobody
	`
CREATE TABLE bot_notes (
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	path TEXT NOT NULL,
	text TEXT NOT NULL,
	by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (bot, person, path)
) STRICT;
CREATE TABLE bot_note_history (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	path TEXT NOT NULL,
	was TEXT,
	now TEXT,
	by TEXT NOT NULL,
	kind TEXT NOT NULL,
	at INTEGER NOT NULL,
	undoes INTEGER
) STRICT;
CREATE INDEX bot_note_history_of ON bot_note_history (bot, person, path, seq);
INSERT INTO bot_notes (bot, person, path, text, by, created_at, updated_at)
SELECT d.memory_of, b.owner, 'memory.md', d.text, d.memory_of, d.updated_at, d.updated_at
FROM docs AS d JOIN bots AS b ON b.id = d.memory_of
WHERE d.memory_of IS NOT NULL AND trim(d.text) <> '' AND length(d.text) <= 100000;
INSERT INTO bot_note_history (bot, person, path, was, now, by, kind, at)
SELECT bot, person, path, NULL, text, bot, 'moved', created_at FROM bot_notes;
`,
	// how a project merges its sessions' pull requests (PullMerge.ts): squash, merge or rebase, null
	// for squash
	`
ALTER TABLE projects ADD COLUMN merge_method TEXT;
`,
	// where a session starts from, when it is not its project's base branch (SessionBase.ts, as JSON);
	// a project's base branch, null for the repository's default; and, kept from the code host's word
	// of a pull request, the branch it is from and whether that is in another repository: null when
	// nobody has said, which is not "not from a fork"
	`
ALTER TABLE code_sessions ADD COLUMN base TEXT;
ALTER TABLE projects ADD COLUMN base_branch TEXT;
ALTER TABLE code_changes ADD COLUMN head_branch TEXT;
ALTER TABLE code_changes ADD COLUMN fork INTEGER;
`,
	// where a task or a watch runs (ConversationRuns.ts): a chat of its own, as every one did until now,
	// or its person's conversation with the bot. New ones are made 'conversation'. Each run in the
	// conversation is a row, made once under a name of its task and its minute, which says where it
	// stands: due (waits for the conversation to rest), sent, answered, stopped, skipped (waited
	// longer than its interval: `why` says so), failed; with when it was due, sent and ended. Ended
	// runs are removed 30 days after they ended (ConversationRuns.prune). A run keeps the message it
	// sends, which is the task's words, or a watch's with the channel words that set it off.
	`
ALTER TABLE bot_tasks ADD COLUMN runs_in TEXT NOT NULL DEFAULT 'chat';
ALTER TABLE bot_watches ADD COLUMN runs_in TEXT NOT NULL DEFAULT 'chat';
CREATE TABLE bot_conversation_runs (
	id TEXT PRIMARY KEY,
	source TEXT NOT NULL,
	source_id TEXT NOT NULL,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	slot INTEGER NOT NULL,
	patience INTEGER NOT NULL,
	title TEXT NOT NULL,
	text TEXT NOT NULL,
	state TEXT NOT NULL,
	why TEXT,
	chat TEXT,
	created_at INTEGER NOT NULL,
	sent_at INTEGER,
	ended_at INTEGER
) STRICT;
CREATE INDEX bot_conversation_runs_state ON bot_conversation_runs (state, slot);
CREATE INDEX bot_conversation_runs_of ON bot_conversation_runs (source, source_id, slot);
CREATE INDEX bot_conversation_runs_chat ON bot_conversation_runs (chat, state);
`, // a session started with "Plan first": 1 until its person approves the plan its agent proposed (CODE-24),
	// 0 once approved, and for every session before this. It reads as a chip, not as a line of history.
	`
ALTER TABLE code_sessions ADD COLUMN planning INTEGER NOT NULL DEFAULT 0;
`, // a session started to Ask (CODE-33): it reads and answers, on the reading tools for the whole session; 0 for every
	// session before this and for one that does work
	`
ALTER TABLE code_sessions ADD COLUMN ask_only INTEGER NOT NULL DEFAULT 0;
`,
	// what starts a watch (BotWatches.ts): a phrase said in a channel, as every watch did until now; an
	// event in kira, named as the automations name theirs (`event`), with `field = value` lines
	// (`filters`, JSON); or a delivery to a webhook address of its own, of which only the digest of the
	// secret is kept (`hook_digest`). What a watch is to start on piles up as hits, which one run
	// names together; a run that holds words from outside says so (`outside`, kept 1 for the runs
	// before). Hits go when they are taken, and past 50 for a watch the oldest do.
	`
ALTER TABLE bot_watches ADD COLUMN kind TEXT NOT NULL DEFAULT 'phrase';
ALTER TABLE bot_watches ADD COLUMN event TEXT;
ALTER TABLE bot_watches ADD COLUMN filters TEXT;
ALTER TABLE bot_watches ADD COLUMN hook_digest TEXT;
ALTER TABLE bot_conversation_runs ADD COLUMN outside INTEGER NOT NULL DEFAULT 1;
CREATE TABLE bot_watch_hits (
	id TEXT PRIMARY KEY,
	watch TEXT NOT NULL,
	at INTEGER NOT NULL,
	words TEXT NOT NULL,
	outside INTEGER NOT NULL
) STRICT;
CREATE INDEX bot_watch_hits_watch ON bot_watch_hits (watch, at);
`,
	// what was done to a comment while its message was on its way (later: its new words; gone: taken
	// back), read only if the host turns that message away; and the events each repository's webhook is
	// known to send, "ping" with them once the host listed them (HookEvents.ts)
	`
ALTER TABLE code_change_comments ADD COLUMN later TEXT;
ALTER TABLE code_change_comments ADD COLUMN gone INTEGER NOT NULL DEFAULT 0;
CREATE TABLE code_hook_events (
	repo TEXT NOT NULL,
	event TEXT NOT NULL,
	PRIMARY KEY (repo, event)
) STRICT;
`,
	// what a person's machine does as it puts an archived session's worktree away: a script it runs
	// there first, once its owner allowed that text on it; and 1 to delete the session's branch when
	// all of it is on the remote
	`
ALTER TABLE projects ADD COLUMN archive_script TEXT;
ALTER TABLE projects ADD COLUMN delete_branch INTEGER NOT NULL DEFAULT 0;
`,
	// what each turn of a session, or of a bot's chat, cost (Costs.ts), in millionths of a dollar as the
	// agent service priced its model requests: micros is null when none of them had a price, unpriced is
	// how many had none, and at is when the last of them settled
	`
CREATE TABLE code_turn_costs (
	session TEXT NOT NULL,
	turn INTEGER NOT NULL,
	micros INTEGER,
	unpriced INTEGER NOT NULL DEFAULT 0,
	at INTEGER NOT NULL,
	PRIMARY KEY (session, turn)
) STRICT;
CREATE INDEX code_turn_costs_at ON code_turn_costs (at);
`,
	// KIR-466. When a chat's bot last answered, and the newest answer its person has opened: unread
	// is the first past the second. Both null for every chat from before, which reads as read. And
	// the bots a person muted: their answers go to no inbox, what needs a yes still does.
	`
ALTER TABLE code_sessions ADD COLUMN answered_at INTEGER;
ALTER TABLE code_sessions ADD COLUMN read_at INTEGER;
CREATE TABLE bot_mutes (
	person TEXT NOT NULL,
	bot TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (person, bot)
) STRICT, WITHOUT ROWID;
`,
	// how a task is set and goes (BotTasks.ts): `once`, set for one date and time, which it is done after;
	// `catch_up`, a time that came while kira was away is run once when back (off: it is skipped, and
	// says so in the task's runs); `failures`, its runs in a row that stopped short, which three
	// of pause it. Every task set before keeps what it had, but catches nothing up. A run says what
	// it is (`kind`): due, tried by hand, or missed
	`
ALTER TABLE bot_tasks ADD COLUMN once INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bot_tasks ADD COLUMN catch_up INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bot_tasks ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bot_conversation_runs ADD COLUMN kind TEXT NOT NULL DEFAULT 'due';
`,
	// a review of a session's changes (CodeReviews.ts): what a project looks for; on the session that
	// reviews, whose changes and how many findings it gave (null until it has); on a comment, the
	// review that found it (null for a person's). review_saw is what its reviewer was given, as JSON
	// (ReviewGiven): where from, so its findings are placed in that text, and which files were left out
	`
ALTER TABLE projects ADD COLUMN review_looks TEXT;
ALTER TABLE code_sessions ADD COLUMN reviews TEXT;
ALTER TABLE code_sessions ADD COLUMN review_found INTEGER;
ALTER TABLE code_sessions ADD COLUMN review_saw TEXT;
ALTER TABLE code_comments ADD COLUMN review TEXT;
CREATE INDEX code_sessions_reviews ON code_sessions (reviews) WHERE reviews IS NOT NULL;
`,
	// KIR-564. An undo, and an amend on the way in, ask of each line whether another undoes it.
	`
CREATE INDEX changes_undoes ON changes (undoes) WHERE undoes IS NOT NULL;
`,
	// one of a person's bots hands work to another of theirs (BotHandoffs.ts): the chat made for the
	// other bot, which bot handed it, the chat the first was working in, how deep it is (a bot handed
	// work hands on at most twice more) and when. The first bot is told when that chat stops
	`
CREATE TABLE bot_handoffs (
	id TEXT PRIMARY KEY,
	from_bot TEXT NOT NULL,
	to_bot TEXT NOT NULL,
	person TEXT NOT NULL,
	from_chat TEXT,
	depth INTEGER NOT NULL,
	at INTEGER NOT NULL
) STRICT;
CREATE INDEX bot_handoffs_day ON bot_handoffs (from_bot, at);
`,
	// group conversations (BotGroups.ts): two to six of a person's own bots, each talking in a chat of
	// its own (code_sessions.grp names the group that chat belongs to, so it is kept out of the bot's
	// own list). The turns are what the person said and to whom, and what a bot suggested, in order.
	`
CREATE TABLE bot_groups (
	id TEXT PRIMARY KEY,
	person TEXT NOT NULL,
	title TEXT NOT NULL,
	lead TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX bot_groups_person ON bot_groups (person, archived, updated_at);
CREATE TABLE bot_group_members (
	grp TEXT NOT NULL,
	bot TEXT NOT NULL,
	position INTEGER NOT NULL,
	chat TEXT,
	PRIMARY KEY (grp, bot)
) STRICT;
CREATE INDEX bot_group_members_chat ON bot_group_members (chat) WHERE chat IS NOT NULL;
CREATE TABLE bot_group_turns (
	grp TEXT NOT NULL,
	seq INTEGER NOT NULL,
	kind TEXT NOT NULL,
	bot TEXT NOT NULL,
	from_bot TEXT,
	text TEXT NOT NULL,
	state TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (grp, seq)
) STRICT;
ALTER TABLE code_sessions ADD COLUMN grp TEXT;
CREATE INDEX code_sessions_group ON code_sessions (grp) WHERE grp IS NOT NULL;
`,
	// KIR-520. The agent service's webhook, once a person registers it: its id, its signing secret
	// (kept in this workspace alone: a backup leaves it out), where it calls, and when a signed call
	// last came and when one was last found missing. One row at most.
	`
CREATE TABLE host_hook (
	only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
	webhook TEXT NOT NULL,
	secret TEXT NOT NULL,
	url TEXT NOT NULL,
	registered_at INTEGER NOT NULL,
	heard_at INTEGER,
	missed_at INTEGER
);
`,
	// a project's run script (RunWords.ts), and whether it has one run at a time on a machine ('yes');
	// and the run of it each session has, if any: what its owner wants, and what the machine last said
	// of it as JSON. One row a session at most
	`
ALTER TABLE projects ADD COLUMN run_script TEXT;
ALTER TABLE projects ADD COLUMN run_alone TEXT;
CREATE TABLE code_script_runs (
	session TEXT PRIMARY KEY,
	id TEXT NOT NULL UNIQUE,
	state TEXT NOT NULL,
	stop_asked_at INTEGER,
	created_at INTEGER NOT NULL
) STRICT;
`,
	// carrying a session on where its agent left it on its machine (CarryWords.ts): what its owner asked
	// for, or why it could not be, as JSON; and 1 while another program that says nothing of itself stands
	// in its agent's place, as a bare shell does once the computer started again
	`
ALTER TABLE code_sessions ADD COLUMN carry TEXT;
ALTER TABLE code_sessions ADD COLUMN agent_lost INTEGER NOT NULL DEFAULT 0;
`,
	// a shared bot's edit of its instructions waits as a draft until Publish (`draft`, null when none)
	// and what it is for says in a line (`purpose`); and the notes it proposes for its own memory
	// from a teammate's conversation (BotNoteProposals.ts), each kept once the teammate said yes,
	// until its person adds it as a note or dismisses it
	`
ALTER TABLE hosted_bots ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
ALTER TABLE hosted_bots ADD COLUMN draft TEXT;
CREATE TABLE bot_note_proposals (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	path TEXT NOT NULL,
	text TEXT NOT NULL,
	from_person TEXT NOT NULL,
	at INTEGER NOT NULL,
	state TEXT NOT NULL,
	ended_at INTEGER
) STRICT;
CREATE INDEX bot_note_proposals_bot ON bot_note_proposals (bot, state, at);
`,
	// a hosted session made from a turn of another (CODE-26): the session it was made from, and the place
	// of that turn's end in its events; both null for every other session
	`
ALTER TABLE code_sessions ADD COLUMN forked_from TEXT;
ALTER TABLE code_sessions ADD COLUMN forked_at INTEGER;
`,
	// a bot its person retired (HostedBots.ts): when, cleared when it is restored. Deleted for good,
	// its agent waits in hosted_agents_gone until the host has archived it, as its vault waits in
	// hosted_vaults_gone until the host has dropped it.
	`
ALTER TABLE hosted_bots ADD COLUMN retired_at INTEGER;
CREATE TABLE hosted_agents_gone (agent TEXT PRIMARY KEY) STRICT;
`,
	// the most each session of an automation's run was read to have spent, in millionths of a dollar
	// (RunSpends.ts): what stands when it can't be read again. It goes with its run.
	`
CREATE TABLE automation_run_spends (
	run TEXT NOT NULL,
	session TEXT NOT NULL,
	micros INTEGER NOT NULL,
	PRIMARY KEY (run, session)
) STRICT;
CREATE TRIGGER automation_run_spends_with_run AFTER DELETE ON automation_runs BEGIN
	DELETE FROM automation_run_spends WHERE run = old.id;
END;
`,
	// the most a session may spend, in millionths of a dollar (null: no limit), and how hard its agent
	// thinks (SpendLimits.ts). spend_limit_sent is the limit the agent service was last told; limit_stop
	// is why it stopped the session for its limit: null, 'reached' or 'unpriced'. A project's two are
	// what its new sessions start with
	`
ALTER TABLE code_sessions ADD COLUMN spend_limit INTEGER;
ALTER TABLE code_sessions ADD COLUMN spend_limit_sent INTEGER;
ALTER TABLE code_sessions ADD COLUMN effort TEXT;
ALTER TABLE code_sessions ADD COLUMN limit_stop TEXT;
ALTER TABLE projects ADD COLUMN spend_limit INTEGER;
ALTER TABLE projects ADD COLUMN effort TEXT;
`,
	// how many of an automation's copies on the agent service were let go: the next is asked for under
	// a key of its own, so the service can't answer with the one archived
	`
ALTER TABLE automations ADD COLUMN copies_gone INTEGER NOT NULL DEFAULT 0;
`,
	// a member's private conversation in a team chat app, linked to a bot (BotChatChannels.ts): the channel
	// on the agent service, whose it is, which conversation. Nothing secret: the app's token is in the
	// member's own vault and its signing secret went to the service
	`
CREATE TABLE bot_chat_channels (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	type TEXT NOT NULL,
	space TEXT NOT NULL,
	path TEXT NOT NULL,
	application TEXT NOT NULL,
	team TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	revoked_at INTEGER
) STRICT;
CREATE UNIQUE INDEX bot_chat_channels_live ON bot_chat_channels (bot, person) WHERE revoked_at IS NULL;
`,
	// a member's private conversation in a team chat app, linked to a project (ProjectChatApp.ts): the channel
	// on the agent service bound to the project's code agent, whose it is, which conversation. Nothing secret:
	// the app's token is in the member's own vault and its signing secret went to the service. And which of
	// the sessions kira took up a channel started (they say "From the chat app")
	`
CREATE TABLE project_chat_channels (
	id TEXT PRIMARY KEY,
	project TEXT NOT NULL,
	person TEXT NOT NULL,
	type TEXT NOT NULL,
	space TEXT NOT NULL,
	path TEXT NOT NULL,
	agent TEXT NOT NULL,
	application TEXT NOT NULL,
	team TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	revoked_at INTEGER
) STRICT;
CREATE UNIQUE INDEX project_chat_channels_live ON project_chat_channels (project, person) WHERE revoked_at IS NULL;
CREATE INDEX project_chat_channels_agent ON project_chat_channels (agent) WHERE revoked_at IS NULL;
CREATE TABLE chat_app_sessions (
	session TEXT PRIMARY KEY,
	channel TEXT NOT NULL,
	at INTEGER NOT NULL
) STRICT;
`,
	// what a bot suggests to its person, each a card in their conversation (BotSuggestions.ts): a task it
	// would do or an issue it would take, and what adding it made. Kept once answered, so one dismissed
	// is not suggested again. And each person's one main bot, with the task that checks in with them.
	`
CREATE TABLE bot_suggestions (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	kind TEXT NOT NULL,
	issue TEXT,
	words TEXT NOT NULL,
	cron TEXT,
	timezone TEXT,
	why TEXT NOT NULL,
	at INTEGER NOT NULL,
	state TEXT NOT NULL,
	ended_at INTEGER,
	made TEXT
) STRICT;
CREATE INDEX bot_suggestions_bot ON bot_suggestions (bot, person, state, at);
CREATE TABLE main_bots (
	person TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	task TEXT NOT NULL,
	at INTEGER NOT NULL
) STRICT;
`,
	// the most a bot may spend in a month, in millionths of a dollar (null: no limit), and the budget its
	// agent has for it on the agent service (BotBudgets.ts): what the service was last told, what it last
	// said was spent and when, and when to read that again
	`
ALTER TABLE hosted_bots ADD COLUMN spend_limit INTEGER;
CREATE TABLE bot_budgets (
	agent TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	budget TEXT NOT NULL,
	hard_limit INTEGER NOT NULL,
	spent INTEGER NOT NULL,
	read_at INTEGER NOT NULL,
	look_at INTEGER
) STRICT;
`,
	// a channel is read a page at a time (Messages.page): its own messages, replies left out, in time
	// order; and the sessions asked for in a page's messages
	`
CREATE INDEX messages_firsts ON messages (home_type, home, created_at, id) WHERE parent IS NULL;
CREATE INDEX code_sessions_asked_in ON code_sessions (asked_in) WHERE asked_in IS NOT NULL;
`,
	// where a file given to a session before it began waits (CODE-32): on the agents' host, as all of them
	// did, or in kira's own bucket ('kira') for a session on a person's machine, which fetches it
	`
ALTER TABLE code_start_files ADD COLUMN kept TEXT NOT NULL DEFAULT 'host';
`,
	// a person signing in to an app at its own page, for a connection (ConnectionSignIns.ts): who pressed, how
	// it stands, where to bring them back to, and what the app made of kira to finish with. Nothing secret: the
	// code and the tokens pass through to the bot's own vault and are written nowhere here
	`
CREATE TABLE connection_signins (
	id TEXT PRIMARY KEY,
	connection TEXT NOT NULL,
	person TEXT NOT NULL,
	state TEXT NOT NULL,
	why TEXT,
	return_to TEXT NOT NULL,
	client_id TEXT NOT NULL,
	token_endpoint TEXT NOT NULL,
	resource TEXT,
	scope TEXT,
	started_at INTEGER NOT NULL,
	ended_at INTEGER
) STRICT;
CREATE INDEX connection_signins_by_connection ON connection_signins (connection, person, started_at);
`,
	// a message that named a bot at its monthly limit (BotMentions.ts): when, and when its thread was
	// told so. What was held in a month that is over starts nothing by itself
	`
ALTER TABLE bot_mentions ADD COLUMN held_at INTEGER;
ALTER TABLE bot_mentions ADD COLUMN held_told INTEGER;
`,
	// skills (Skills.ts): how a job is done, for any bot that lives here. `saved` is the person who
	// saved it, null for a draft; `source` is where its words came from; `artifact`, `version` and
	// `held` are where the agent service keeps it and a digest of what that version holds. And the
	// skills each bot has, as a JSON list of their ids
	`
CREATE TABLE skills (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	use_when TEXT NOT NULL,
	text TEXT NOT NULL,
	saved TEXT,
	source TEXT,
	artifact TEXT,
	version INTEGER,
	held TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
ALTER TABLE hosted_bots ADD COLUMN skills TEXT NOT NULL DEFAULT '[]';
`,
	// what goes with a message that is yet to be sent and is not its words (SentWith.ts), as JSON: that
	// kira wrote it, and what it is told before it. Null for a person's plain words. The first message
	// of a chat or a session, and one that waits its turn
	`
ALTER TABLE code_sessions ADD COLUMN sent_with TEXT;
ALTER TABLE code_waiting ADD COLUMN sent_with TEXT;
`,
	// the proof of a sign-in and where the app sends people back (ConnectionSignIns.ts), kept until its
	// callback takes it: the workspace's object may sleep, and forget all it holds in memory, while a
	// person is at the app's own page. Null once taken, and for an attempt that began before this
	`
ALTER TABLE connection_signins ADD COLUMN verifier TEXT;
ALTER TABLE connection_signins ADD COLUMN redirect TEXT;
`,
	// what a bot held on the host when it was last told (HostedBots.ts `appliedOf`), and what its conversation
	// began with: the session on the host keeps the agent as it was made, so a change of skills or model
	// reaches only a conversation begun after it. Null for what began before this was kept
	`
ALTER TABLE hosted_bots ADD COLUMN applied TEXT;
ALTER TABLE code_sessions ADD COLUMN made_with TEXT;
`,
	// the agent service's own words for a start it refused (CodeSessions.ts `hostWordsOf`): what a person is told,
	// cut to a sentence, with no id or address in it. Null where none was kept: the old sentence stands
	`
ALTER TABLE code_sessions ADD COLUMN failure_words TEXT;
`,
	// the ruler guides dragged out across a design page (RulerGuides.ts), as JSON text. Null for a page
	// with none
	`
ALTER TABLE design_pages ADD COLUMN ruler_guides TEXT;
`,
	// a reply in a channel sent to the channel as well (Messages.ts alsoInChannel): the channel's pages
	// hold its own messages and these
	`
ALTER TABLE messages ADD COLUMN in_channel INTEGER NOT NULL DEFAULT 0;
DROP INDEX messages_firsts;
CREATE INDEX messages_firsts ON messages (home_type, home, created_at, id) WHERE parent IS NULL OR in_channel = 1;
`,
	// the workspace's issue templates (IssueTemplates.ts): a short list to start an issue from. `fields` is
	// the JSON text of what one fills in; a row it can't be read from is left out of the list
	`
CREATE TABLE issue_templates (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	fields TEXT NOT NULL,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
`,
	// a template is a record: removing one archives it, with a line of history an undo brings back
	// (IssueTemplates.ts), so it has the columns every record has
	`
ALTER TABLE issue_templates ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE issue_templates ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
`,
	// a notice put to sleep wakes at this time (ms), or sooner when something new happens on its record;
	// null for one that is not asleep (Notices.ts)
	`
ALTER TABLE notices ADD COLUMN snoozed_until INTEGER;
`,
	// the people in a project beside its lead: their emails, a space between each (Projects.ts)
	`
ALTER TABLE projects ADD COLUMN members TEXT;
`,
	// a parent's sub-issues in the order people put them in, apart from `place`, the order in All:
	// null until one of its parent's children is moved (Issues.ts reorder)
	`
ALTER TABLE issues ADD COLUMN sub_place TEXT;
`,
	// how a doc's page is laid out, as the JSON text `layoutText` writes (Docs.ts); null: narrow, full-size
	`
ALTER TABLE docs ADD COLUMN layout TEXT;
`,
	// the digest of an item's words as a delete's writer saw them, null for any other op (DocBody.ts)
	`
ALTER TABLE doc_ops ADD COLUMN seen TEXT;
`,
	// A workspace's model keys, as history (ModelKeys.ts): one row per credential, never a value.
	`
CREATE TABLE model_keys (
	id TEXT PRIMARY KEY,
	provider TEXT NOT NULL,
	by TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
`,
	// the bot kira made for a person the first time they opened Bots with none of their own: one
	// each, so retiring it keeps it retired and it is never made again (HostedBots.ts)
	`
CREATE TABLE hosted_bot_defaults (person TEXT PRIMARY KEY, bot TEXT NOT NULL);
`,
	// whether a project is a Code workspace: pasted from a repository URL (Projects.ts). A project
	// that had both a repository and issues stays visible in Issues; the backfill marks one by its
	// repository alone as a Code workspace
	`
ALTER TABLE projects ADD COLUMN code INTEGER NOT NULL DEFAULT 0;
UPDATE projects SET code = 1 WHERE repo IS NOT NULL AND id NOT IN
	(SELECT DISTINCT project FROM issues WHERE project IS NOT NULL);
`,
	// a connection is one of two kinds: an MCP server named by its tools, or an API app held by
	// the agent service's vault (a kind column; "mcp" for the rows it had before)
	`ALTER TABLE connections ADD COLUMN kind TEXT NOT NULL DEFAULT 'mcp';`,
	`ALTER TABLE connections ADD COLUMN catalog_id TEXT;`,
	`ALTER TABLE connections ADD COLUMN credential_id TEXT;`,
	// The one list reads only what waits on the person (InboxRules.ts): a notice they opened and
	// set aside under the old lists — read, never Done — stays out of the way, unless it is a
	// question, which stands until it is answered. Unread ones stay as they are.
	`
UPDATE notices SET state = 'done'
WHERE state = 'read' AND NOT EXISTS (
	SELECT 1 FROM notice_causes AS ask_c
	WHERE ask_c.notice = notices.id AND ask_c.live = 1 AND ${inboxAsksSql("notices", "ask_c")}
);
`,
	// a group's roster, its bots joined with a comma, in the order shown: the member rows follow
	// it, so an undo of it undoes them (BotGroups.ts)
	`
ALTER TABLE bot_groups ADD COLUMN members TEXT;
`,
	// which of a person's bots take a workspace connection's tools: their ids in the order taken,
	// so a bot's agent holds the ones it takes beside the ones given to it alone (BotTending.ts)
	`ALTER TABLE connections ADD COLUMN attached TEXT;`,
	// where a person last was, chat or group, so Bots opens on the conversation they last had
	// open or wrote in, not the one a bot's background answer moved (Opened.ts)
	`
CREATE TABLE conversation_opened (
	person TEXT NOT NULL,
	conversation TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (person, conversation)
) WITHOUT ROWID;
`,
	// the bot made for each person is named kira, as the product is spelled: a default bot still
	// named exactly kira is renamed, and its instructions say kira where they are still the text it
	// was made with. A bot its person renamed or rewrote is left as it is. The agents' host hears
	// of each before the bot's next chat.
	`
UPDATE hosted_bots SET
	instructions = 'You are kira, this workspace''s assistant. Keep answers short, ask before you change anything, and say what you did.',
	behind = CASE WHEN agent IS NOT NULL THEN 1 ELSE behind END
WHERE bot IN (SELECT bot FROM hosted_bot_defaults)
	AND instructions = 'You are Kira, this workspace''s assistant. Keep answers short, ask before you change anything, and say what you did.';
UPDATE bots SET client = 'kira'
WHERE client = 'Kira' AND id IN (SELECT bot FROM hosted_bots WHERE name = 'Kira' AND bot IN (SELECT bot FROM hosted_bot_defaults));
UPDATE hosted_bots SET
	name = 'kira',
	behind = CASE WHEN agent IS NOT NULL THEN 1 ELSE behind END
WHERE name = 'Kira' AND bot IN (SELECT bot FROM hosted_bot_defaults);
`,
	// the issue prefix is a field of the workspace's one row, so changing it is a line of history,
	// and every prefix the workspace has had is kept, each naming the same issues (Prefixes.ts);
	// the row of a workspace that picked its prefix moves here from its settings
	`
CREATE TABLE workspace (
	id TEXT PRIMARY KEY,
	prefix TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE prefixes (prefix TEXT PRIMARY KEY) STRICT;
INSERT INTO workspace (id, prefix, created_at, updated_at)
	SELECT 'workspace', value, 0, 0 FROM settings WHERE name = 'prefix';
INSERT INTO prefixes (prefix) SELECT value FROM settings WHERE name = 'prefix';
DELETE FROM settings WHERE name = 'prefix';
`,
	// what an automation's webhook has delivered: the last few, headers without their secrets, so
	// a draft can take its fields from one, with why one was not taken (a signature that didn't
	// match); they go with the automation. And the signing secret a checked address verifies
	// deliveries with: the check is made at the door, on this server, so the value is kept here —
	// the once a person gives it — never shown again, and never in a backup
	`
CREATE TABLE webhook_samples (
	automation TEXT NOT NULL,
	at INTEGER NOT NULL,
	headers TEXT NOT NULL,
	body TEXT NOT NULL,
	note TEXT,
	-- what the sender named the delivery, so one sent again arrives as the one it was
	delivery TEXT
) STRICT;
CREATE INDEX webhook_samples_of ON webhook_samples (automation, at);
CREATE TRIGGER webhook_samples_purged AFTER DELETE ON automations BEGIN
	DELETE FROM webhook_samples WHERE automation = old.id;
END;
-- the check is the automation's, not its maker's: it is taken over, and handed over, with the rest
CREATE TABLE webhook_verify_secrets (
	automation TEXT NOT NULL,
	name TEXT NOT NULL,
	value TEXT NOT NULL,
	PRIMARY KEY (automation, name)
) STRICT;
`,
	// Bot tasks become automations: each task that is not a main bot's check-in moves over as an
	// automation with a schedule and one chat step saying its words, where the words ran (its own
	// chat, or the conversation with its person), made by its bot, on by its person unless it was
	// paused. Its runs so far are the automation's, and a line of history says it moved: the slot
	// it was due at stays its to run, the versions are named so turning it on works, and the
	// person it was for made it, as TaskAdd writes them. The check-ins stay tasks, and the table
	// keeps serving them.
	`
ALTER TABLE automations ADD COLUMN made_by_bot TEXT;
ALTER TABLE bot_conversation_runs ADD COLUMN answer TEXT;
INSERT INTO automations (id, title, description, latest, latest_digest, latest_problems, live,
	live_digest, turned_on, turned_on_by, policies, error_limit, errors_in_row, runs, last_slot,
	made_by_bot, created_by, created_at, updated_at)
SELECT 'auto_' || t.id,
	CASE WHEN length(trim(substr(replace(t.prompt, char(10), ' '), 1, 60))) = 0 THEN 'Moved'
		ELSE trim(substr(replace(t.prompt, char(10), ' '), 1, 60)) END,
	'', 1, 'moved:' || t.id, 0, 1, 'moved:' || t.id, 1 - t.paused, t.person, '{}', 3, 0, t.runs,
	t.next_at - 1, t.bot, t.person, t.created_at, t.updated_at
FROM bot_tasks AS t
WHERE NOT EXISTS (SELECT 1 FROM main_bots WHERE task = t.id);
INSERT INTO automation_versions (automation, number, digest, definition, problems, by, outside, at)
SELECT 'auto_' || t.id, 1, 'moved:' || t.id, json_object(
		'trigger', json_object('kind', 'schedule', 'cron', t.cron, 'timezone', t.timezone,
			'once', CASE WHEN t.once = 1 THEN t.next_at ELSE json('null') END,
			'catchUp', json(CASE WHEN t.catch_up = 1 THEN 'true' ELSE 'false' END)),
		'start', 'chat',
		'steps', json_object('chat', json_object('kind', 'chat', 'prompt', t.prompt,
			'bot', t.bot,
			'runsIn', CASE WHEN t.runs_in = 'chat' THEN 'local' ELSE 'chat' END,
			'next', json('null'))),
		'bot', '', 'budget', 0),
	json('[]'), t.bot, 0, t.created_at
FROM bot_tasks AS t
WHERE NOT EXISTS (SELECT 1 FROM main_bots WHERE task = t.id);
INSERT INTO changes (key, type, record, field, was, now, by, kind, on_behalf, door, at, undoes, outside)
SELECT 'moved:' || t.id, 'automation', 'auto_' || t.id, 'created', NULL,
	json_object('title', trim(substr(replace(t.prompt, char(10), ' '), 1, 60)),
		'description', '', 'movedFrom', t.id),
	t.bot, 'agent', t.person, 'system', t.created_at, NULL, 0
FROM bot_tasks AS t
WHERE NOT EXISTS (SELECT 1 FROM main_bots WHERE task = t.id);
DELETE FROM bot_tasks
WHERE NOT EXISTS (SELECT 1 FROM main_bots WHERE task = bot_tasks.id);
`,
	// a confirmed tool keeps the schema of what it takes, as the check listed it, so a step that
	// picks it can offer its fields without asking the server again
	`ALTER TABLE connection_tools ADD COLUMN input_schema TEXT;`,

	// which of a person's bots take a workspace connection's tools, as rows beside the recorded
	// field: the field is the history (an undo of it undoes the rows), the rows are what reads
	// join (Connections.ts, Standing.ts)
	`
CREATE TABLE connection_bots (
	connection TEXT NOT NULL REFERENCES connections (id) ON DELETE CASCADE,
	bot TEXT NOT NULL,
	PRIMARY KEY (connection, bot)
) WITHOUT ROWID;
INSERT OR IGNORE INTO connection_bots (connection, bot)
SELECT c.id, je.value FROM connections AS c, json_each(c.attached) AS je
WHERE c.attached IS NOT NULL;
`,
	// what an agent not in a terminal said in a session, as feed events: the same words a hosted
	// session's feed carries, kept so its page reads one like the other (Machines.ts)
	`
CREATE TABLE session_events (session TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (session, seq));
`,
	// what a machine said it can do at its last hello (Machines.ts): an agent session that is not
	// a terminal starts only on a machine that has said it runs them
	`ALTER TABLE machines ADD COLUMN can_acp INTEGER NOT NULL DEFAULT 0;`,
	// which of the machine's agents runs a session that is not in a terminal (CodeSessions.ts)
	`ALTER TABLE code_sessions ADD COLUMN agent TEXT;`,
	// the name of the agent that runs a session that is not in a terminal, as its person knew it
	// when it started (CodeSessions.ts): the name lives on its machine, so it is kept here too, said
	// to everyone and while the machine is away. Null for a session that started before this
	`ALTER TABLE code_sessions ADD COLUMN agent_name TEXT;`,

	// a frame a design made of its own about what was added on empty canvas (DesignPage.ts): it is
	// carried with what it holds, for as long as it holds just that. Every layer keeps it, and the
	// frames made before it was kept are known by the name they were made with
	`
ALTER TABLE design_layers ADD COLUMN around INTEGER NOT NULL DEFAULT 0;
UPDATE design_layers SET around = 1 WHERE kind = 'frame' AND layer LIKE 'around-%';
`,
	// the deleted sessions a machine is still to forget, one row for each (CodeSessions.ts): written
	// with the purge, so a machine that is away then hears of it when it is next in touch; what the
	// machine says stayed is kept for its person, and it is asked again later
	`
CREATE TABLE code_forgets (
	machine TEXT NOT NULL,
	session TEXT NOT NULL,
	title TEXT NOT NULL,
	project TEXT,
	said TEXT,
	tried_at INTEGER,
	PRIMARY KEY (machine, session)
) STRICT;
`,
	// Components: what an instance changes of the layers its component draws, and
	// its values for the component's props, each by the path or prop's id, as the JSON text
	// CanvasStore writes and reads (Instances.ts, Canvas.ts)
	`
ALTER TABLE design_layers ADD COLUMN parts TEXT;
ALTER TABLE design_layers ADD COLUMN given TEXT;
`,
	// Components: a frame inside a component that instances may hold layers in; the JSON text
	// CanvasStore writes and reads keeps the flag (Instances.ts, Canvas.ts)
	`
ALTER TABLE design_layers ADD COLUMN opening INTEGER NOT NULL DEFAULT 0;
`,
	// Components: the inputs its instances may set, each by id with its kind and bindings, and
	// where the component lives in code, as the JSON text CanvasStore writes and reads
	// (Canvas.ts, InstanceEdits.ts)
	`
ALTER TABLE design_layers ADD COLUMN props TEXT;
ALTER TABLE design_layers ADD COLUMN source TEXT;
`,
	// a project is found by its description too, as an issue is (KIR-1078)
	`
DROP TRIGGER project_words_added;
DROP TRIGGER project_words_renamed;
CREATE TRIGGER project_words_added AFTER INSERT ON projects BEGIN
	INSERT INTO project_words (rowid, words) VALUES (new.rowid, new.title || ' ' || new.description);
END;
CREATE TRIGGER project_words_changed AFTER UPDATE OF title, description ON projects BEGIN
	INSERT OR REPLACE INTO project_words (rowid, words) VALUES (new.rowid, new.title || ' ' || new.description);
END;
INSERT OR REPLACE INTO project_words (rowid, words) SELECT rowid, title || ' ' || description FROM projects;
`,
	// a design is found by the words of its texts, as a whiteboard by its shapes' (CanvasStore.ts)
	`
UPDATE docs SET words = substr(coalesce((
	SELECT group_concat(said, ' ') FROM (
		SELECT trim(content) AS said FROM design_layers
		WHERE file = docs.id AND kind = 'text' AND deleted = 0 AND trim(content) <> ''
		ORDER BY page, parent, place
	)
), ''), 1, 100000) WHERE kind = 'design';
`,
	// the step whose filter ended a run, done: kept beside it, no longer as words in why
	`
ALTER TABLE automation_runs ADD COLUMN filtered_at TEXT;
UPDATE automation_runs SET filtered_at = substr(why, 10), why = NULL
	WHERE ended_how = 'done' AND why LIKE 'filtered:%';
`,
	// the yes a run waits for at a step, as one value (RunYes, AutomationRunTypes.ts): asked, with
	// its approval and the input it is for, or sent. Carried from approval and approval_for, which
	// said a step as "node:visit:input", and "node:visit:sent" once its answer went; they stay,
	// unread, for a release that still reads them
	`
ALTER TABLE automation_runs ADD COLUMN yes TEXT;
UPDATE automation_runs SET yes = CASE
	WHEN approval IS NOT NULL THEN json_object('_tag', 'Asked', 'approval', approval,
		'step', substr(approval_for, 1, instr(approval_for, ':') - 1),
		'visit', CAST(substr(substr(approval_for, instr(approval_for, ':') + 1), 1,
			instr(substr(approval_for, instr(approval_for, ':') + 1), ':') - 1) AS INTEGER),
		'input', substr(substr(approval_for, instr(approval_for, ':') + 1),
			instr(substr(approval_for, instr(approval_for, ':') + 1), ':') + 1))
	WHEN substr(approval_for, -5) = ':sent' THEN json_object('_tag', 'Sent',
		'step', substr(approval_for, 1, instr(approval_for, ':') - 1),
		'visit', CAST(substr(substr(approval_for, instr(approval_for, ':') + 1), 1,
			instr(substr(approval_for, instr(approval_for, ':') + 1), ':') - 1) AS INTEGER))
	END
WHERE approval_for IS NOT NULL AND instr(substr(approval_for, instr(approval_for, ':') + 1), ':') > 0;
`,
	// the run a person had a run from, as one value (RunFrom, AutomationRunTypes.ts), no longer read
	// out of its trigger key: "retry:<run>" is a retry of that run, "again:<run>:<key>" that run again
	`
ALTER TABLE automation_runs ADD COLUMN had_from TEXT;
UPDATE automation_runs SET had_from = json_object('_tag', 'Retry', 'of', substr(trigger_key, 7))
	WHERE substr(trigger_key, 1, 6) = 'retry:';
UPDATE automation_runs SET had_from = json_object('_tag', 'Again', 'of',
		substr(trigger_key, 7, instr(substr(trigger_key, 7), ':') - 1))
	WHERE substr(trigger_key, 1, 6) = 'again:' AND instr(substr(trigger_key, 7), ':') > 1;
`,
	// the line of the doc's history an accepted hunk wrote: undoing that line opens the hunk again
	`
ALTER TABLE suggestion_hunks ADD COLUMN decided_change INTEGER;
`,
	// the one who started the workspace, whom nobody else removes: the first who joined of those here
	`
ALTER TABLE people ADD COLUMN owner INTEGER NOT NULL DEFAULT 0;
UPDATE people SET owner = 1 WHERE email = (
	SELECT email FROM people WHERE state = 'active' ORDER BY joined_at, email LIMIT 1
);
`,
	// a session on a machine its person gave kira's tools: the digest of the one key it holds, and the
	// bot that each such session on a machine acts as
	`
ALTER TABLE code_sessions ADD COLUMN tools INTEGER NOT NULL DEFAULT 0;
ALTER TABLE code_sessions ADD COLUMN key_digest TEXT;
CREATE UNIQUE INDEX code_sessions_key ON code_sessions (key_digest);
ALTER TABLE machines ADD COLUMN bot TEXT REFERENCES bots (id);
`,
	`
ALTER TABLE bot_conversation_runs ADD COLUMN automation_visit TEXT;
ALTER TABLE bot_conversation_runs ADD COLUMN reply_seq INTEGER;
`,
	`
CREATE TABLE door_unchanged (
	key TEXT PRIMARY KEY,
	person TEXT NOT NULL,
	command TEXT NOT NULL,
	target TEXT NOT NULL
);
`,
	`
ALTER TABLE automation_runs ADD COLUMN examples TEXT;
`,
	`
CREATE TABLE restores (
	person TEXT NOT NULL,
	key TEXT NOT NULL,
	revision TEXT NOT NULL,
	lines TEXT NOT NULL,
	PRIMARY KEY (person, key)
);
`,
	`
CREATE TABLE bot_reply_pins (
	person TEXT NOT NULL,
	chat TEXT NOT NULL,
	turn TEXT NOT NULL,
	PRIMARY KEY (person, chat, turn)
);
`,
	`
ALTER TABLE design_tokens ADD COLUMN dark TEXT;
`,
	`
ALTER TABLE design_layers ADD COLUMN export_settings TEXT;
`,
	`
CREATE TABLE group_undos (
	person TEXT NOT NULL,
	key TEXT NOT NULL,
	target TEXT NOT NULL,
	result TEXT NOT NULL,
	PRIMARY KEY (person, key)
);
`,
	`
ALTER TABLE code_changes ADD COLUMN told_at INTEGER;
`,
	// the errors and the deploys of before: nothing has written them since that page went, and a
	// notice of one had nothing left to open
	`
DROP VIEW lake_error_counts;
DROP TABLE error_samples;
DROP TABLE error_counts;
DROP TABLE error_groups;
DROP TABLE deploys;
DELETE FROM notice_causes WHERE notice IN (SELECT id FROM notices WHERE subject_type = 'error');
DELETE FROM notices WHERE subject_type = 'error';
`,
	// who chose a session's title: 'prompt', its prompt's first line; 'asked', the same, once a model was
	// asked for a better one; 'model', what that answered; 'person', somebody chose it, as is taken
	// of every session from before. And what kira's own questions to a model cost, by what they were for
	`
ALTER TABLE code_sessions ADD COLUMN title_by TEXT NOT NULL DEFAULT 'person';
CREATE INDEX code_sessions_unnamed ON code_sessions (updated_at) WHERE title_by = 'prompt';
CREATE TABLE side_costs (
	session TEXT NOT NULL,
	purpose TEXT NOT NULL,
	micros INTEGER,
	unpriced INTEGER NOT NULL DEFAULT 0,
	at INTEGER NOT NULL,
	PRIMARY KEY (session, purpose)
) STRICT;
`,
	// a machine disconnected before that ended its sessions left them as they stood: they are said to be
	// over, as one disconnected now says it
	`
UPDATE notices SET state = 'read' WHERE state = 'unread' AND subject_type = 'code_session' AND subject IN (
	SELECT s.id FROM code_sessions AS s JOIN machines AS m ON m.id = s.machine
	WHERE m.revoked_at IS NOT NULL AND s.state IS NOT 'ended'
);
UPDATE code_sessions SET
	state = 'ended',
	standing_detail = NULL,
	start_failed = CASE WHEN terminal IS NULL THEN 'other' END,
	ended_why = CASE WHEN end_asked_at IS NULL THEN ended_why ELSE 'stopped' END
WHERE state IS NOT 'ended' AND machine IN (SELECT id FROM machines WHERE revoked_at IS NOT NULL);
`,
	// a bot may ask its person a question now: each already made is sent its new tool before its next chat
	`
UPDATE hosted_bots SET behind = 1 WHERE agent IS NOT NULL;
`,
	// what a person or an agent called a design's version, who did and when: one with a label is kept
	`
ALTER TABLE design_versions ADD COLUMN label TEXT;
ALTER TABLE design_versions ADD COLUMN labelled_by TEXT;
ALTER TABLE design_versions ADD COLUMN labelled_at INTEGER;
`,
	// what a session's person moved it to while a turn ran, for its next one
	`
ALTER TABLE code_sessions ADD COLUMN leeway_next TEXT;
`,
	// what was said in coding sessions and in chats with bots, and the index a search reads it by:
	// the index holds no copy of the words, and they are never changed, so it has no trigger for that.
	// `said_at` is when a conversation's row had last moved as its words were read (Said.ts)
	`
CREATE TABLE said (
	id INTEGER PRIMARY KEY,
	session TEXT NOT NULL,
	run TEXT NOT NULL,
	seq INTEGER NOT NULL,
	"by" TEXT NOT NULL,
	turn TEXT,
	text TEXT NOT NULL,
	at INTEGER NOT NULL,
	UNIQUE (session, run, seq)
) STRICT;
CREATE VIRTUAL TABLE said_words USING fts5(text, content='said', content_rowid='id', tokenize='trigram');
CREATE TRIGGER said_words_added AFTER INSERT ON said BEGIN
	INSERT INTO said_words (rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER said_words_removed AFTER DELETE ON said BEGIN
	INSERT INTO said_words (said_words, rowid, text) VALUES ('delete', old.id, old.text);
END;
ALTER TABLE code_sessions ADD COLUMN said_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX code_sessions_unread_words ON code_sessions (updated_at) WHERE updated_at > said_at;
`,
	// the emoji a person put on a bot's answers, and whether the bot has been told (BotReactions.ts)
	`
CREATE TABLE bot_reply_reactions (
	person TEXT NOT NULL,
	chat TEXT NOT NULL,
	turn TEXT NOT NULL,
	emoji TEXT NOT NULL,
	said TEXT NOT NULL,
	at INTEGER NOT NULL,
	told INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (person, chat, turn, emoji)
);
CREATE INDEX bot_reply_reactions_untold ON bot_reply_reactions (chat) WHERE told = 0;
`,
	// where a person keeps their conversations in the Bots sidebar (BotPlaces.ts): in a section of
	// theirs, or pinned where a place has none
	`
CREATE TABLE bot_sections (
	person TEXT NOT NULL,
	id TEXT NOT NULL,
	name TEXT NOT NULL,
	place INTEGER NOT NULL,
	folded INTEGER NOT NULL,
	PRIMARY KEY (person, id)
) STRICT, WITHOUT ROWID;
CREATE TABLE bot_places (
	person TEXT NOT NULL,
	item TEXT NOT NULL,
	section TEXT,
	PRIMARY KEY (person, item)
) STRICT, WITHOUT ROWID;
`,
	// secrets the server reads back, sealed with a key the database does not hold; the devices people
	// turned notices on for, and what each was told
	`
CREATE TABLE workspace_secrets (
	name TEXT PRIMARY KEY,
	sealed TEXT NOT NULL,
	made_at INTEGER NOT NULL
) STRICT;
CREATE TABLE push_devices (
	id TEXT PRIMARY KEY,
	person TEXT NOT NULL,
	endpoint TEXT NOT NULL,
	p256dh TEXT NOT NULL,
	auth TEXT NOT NULL,
	label TEXT NOT NULL,
	details INTEGER NOT NULL,
	made_at INTEGER NOT NULL,
	tries INTEGER NOT NULL DEFAULT 0,
	retry_at INTEGER
) STRICT;
CREATE TABLE push_shown (
	device TEXT NOT NULL,
	tag TEXT NOT NULL,
	mark INTEGER NOT NULL,
	showing INTEGER NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (device, tag)
) STRICT;
`,
	// how hard a bot thinks, as its person set it; null for the model's own
	`
ALTER TABLE hosted_bots ADD COLUMN effort TEXT;
`,
	// what a session's agent on a machine lets its person choose, as JSON; null until it has said
	`
ALTER TABLE code_sessions ADD COLUMN agent_options TEXT;
`,
	// a design token's values in modes other than dark, by the mode's name
	`
ALTER TABLE design_tokens ADD COLUMN modes TEXT;
`,
	// how much of its model's context a session fills, and what a turn's requests read and wrote: null
	// for what was kept before. A turn on a person's own plan has no price, and is not one that lacks it
	`
ALTER TABLE code_sessions ADD COLUMN context_used INTEGER;
ALTER TABLE code_sessions ADD COLUMN context_size INTEGER;
ALTER TABLE code_turn_costs ADD COLUMN input INTEGER;
ALTER TABLE code_turn_costs ADD COLUMN output INTEGER;
ALTER TABLE code_turn_costs ADD COLUMN cached INTEGER;
ALTER TABLE code_turn_costs ADD COLUMN model TEXT;
ALTER TABLE code_turn_costs ADD COLUMN billed TEXT NOT NULL DEFAULT 'workspace';
`,
	// links that open one thing, to look at, without a sign-in: each by the digest of its secret
	`
CREATE TABLE public_links (
	id TEXT PRIMARY KEY,
	digest TEXT NOT NULL UNIQUE,
	kind TEXT NOT NULL,
	item TEXT NOT NULL,
	version TEXT,
	kept TEXT,
	made_by TEXT NOT NULL,
	made_at INTEGER NOT NULL,
	expires_at INTEGER,
	opened_at INTEGER,
	revoked_at INTEGER,
	revoked_by TEXT
) STRICT;
`,
	// who opened a pull request, by the name the code host gives them; null where it has not said
	`
ALTER TABLE code_changes ADD COLUMN author TEXT;
`,
	// the workspace's own app on GitHub, the repositories it is on, and who is on GitHub's pages for it
	`
CREATE TABLE github_app (
	id INTEGER PRIMARY KEY,
	slug TEXT NOT NULL,
	name TEXT NOT NULL,
	client_id TEXT NOT NULL,
	made_by TEXT NOT NULL,
	made_at INTEGER NOT NULL,
	lost_at INTEGER
) STRICT;
CREATE TABLE github_repos (
	repo TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	installation INTEGER NOT NULL,
	private INTEGER NOT NULL,
	read_at INTEGER,
	retry_at INTEGER
) STRICT;
CREATE TABLE github_errands (
	digest TEXT PRIMARY KEY,
	person TEXT NOT NULL,
	errand TEXT NOT NULL,
	at INTEGER NOT NULL
) STRICT;
`,
	// a small picture of each design's first frame, in base64, and the mark of the canvas it is of
	`
CREATE TABLE design_thumbs (
	design TEXT PRIMARY KEY,
	mark INTEGER NOT NULL,
	kind TEXT NOT NULL,
	picture TEXT NOT NULL
) STRICT;
`,
	// the tokens the app gave projects' hosted sessions: where the agent service holds each, never the token
	`
CREATE TABLE github_lent (
	project TEXT PRIMARY KEY,
	repo TEXT NOT NULL,
	vault TEXT NOT NULL,
	credential TEXT NOT NULL,
	until INTEGER NOT NULL
) STRICT;
`,
	// what a chart may ask of: finished work, automations' runs, and what models cost (Questions.ts).
	// A finish is the last move to done that kira itself saw, read from the history while the issue is
	// done: an import knows no finish. A test of an automation is no run of it.
	//
	// Spend is each turn once, whoever it was for: a run's session that also has turns here is counted by
	// them, one that has none by the most it was read to have spent, once though several runs worked in
	// it. An amount nobody gave is null and says so in unpriced; on a person's own plan it is null alone.
	// No person, bot, title or session is a column: a chat with a bot is its person's.
	`
DROP VIEW lake_issues;
CREATE VIEW lake_issues AS
	SELECT id, status, priority, assignee, project, milestone, estimate, created_at, updated_at,
		unixepoch(substr(due, 1, 4) || '-' || substr(due, 5, 2) || '-' || substr(due, 7, 2)) * 1000 AS due,
		CASE WHEN status = 'done' THEN (
			SELECT line.at FROM changes AS line
			WHERE line.type = 'issue' AND line.record = issues.id AND line.door != 'import'
				AND ((line.field = 'status' AND line.now = '"done"')
					OR (line.field = 'created' AND json_extract(line.now, '$.status') = 'done'))
			ORDER BY line.seq DESC LIMIT 1
		) END AS finished_at
	FROM issues WHERE archived = 0;
CREATE VIEW lake_runs AS
	SELECT automation,
		CASE WHEN state != 'ended' THEN state WHEN filtered_at IS NOT NULL THEN 'filtered' ELSE ended_how END AS state,
		COALESCE(started_at, created_at) AS started_at,
		(ended_at - started_at) / 1000.0 AS seconds
	FROM automation_runs WHERE dry = 0 AND only_step IS NULL;
CREATE INDEX automation_run_spends_session ON automation_run_spends (session);
CREATE VIEW lake_spend AS
	SELECT kind, purpose, project, automation, model, billed, micros / 1000000.0 AS amount, unpriced,
		input AS input_tokens, output AS output_tokens, cached AS cached_tokens, at
	FROM (
		SELECT CASE WHEN run.automation IS NOT NULL THEN 'automation' WHEN session.bot IS NOT NULL THEN 'bot'
				ELSE 'session' END AS kind,
			NULL AS purpose, session.project, run.automation, turn.model, turn.billed, turn.micros,
			turn.unpriced, turn.input, turn.output, turn.cached, turn.at
		FROM code_turn_costs AS turn
			LEFT JOIN code_sessions AS session ON session.id = turn.session
			LEFT JOIN automation_runs AS run ON run.id = (
				SELECT spend.run FROM automation_run_spends AS spend WHERE spend.session = session.checkfu
				ORDER BY spend.run LIMIT 1
			)
		UNION ALL
		SELECT 'kira', side.purpose, session.project, NULL, NULL, 'workspace', side.micros, side.unpriced,
			NULL, NULL, NULL, side.at
		FROM side_costs AS side LEFT JOIN code_sessions AS session ON session.id = side.session
		UNION ALL
		SELECT 'automation', NULL, automations.project, run.automation, NULL, 'workspace',
			NULLIF(most.micros, 0), most.micros = 0, NULL, NULL, NULL,
			COALESCE(run.ended_at, run.started_at, run.created_at)
		FROM (SELECT session, run, MAX(micros) AS micros FROM automation_run_spends GROUP BY session) AS most
			JOIN automation_runs AS run ON run.id = most.run
			LEFT JOIN automations ON automations.id = run.automation
		WHERE NOT EXISTS (
			SELECT 1 FROM code_sessions AS session JOIN code_turn_costs AS turn ON turn.session = session.id
			WHERE session.checkfu = most.session
		)
	);
`,
	// the web page a bot's watch looks at: how often, when it is read next, and its words as last read
	`
CREATE TABLE bot_watch_pages (
	watch TEXT PRIMARY KEY,
	url TEXT NOT NULL,
	pick TEXT,
	every INTEGER NOT NULL,
	check_at INTEGER NOT NULL,
	text TEXT,
	checked_at INTEGER,
	changed_at INTEGER,
	fails INTEGER NOT NULL DEFAULT 0,
	fault TEXT
) STRICT;
`,
	// the version of the connector a machine last called with (Machines.ts)
	`ALTER TABLE machines ADD COLUMN connector TEXT;`,
	// whether each file's bytes are in both buckets (BlobCopies.ts)
	`
CREATE TABLE blob_copies (
	blob TEXT PRIMARY KEY,
	state TEXT NOT NULL CHECK (state IN ('new', 'kept', 'missing', 'failed', 'gone')),
	due INTEGER,
	gone_at INTEGER
) STRICT;
CREATE INDEX blob_copies_due ON blob_copies (due) WHERE due IS NOT NULL;
INSERT INTO blob_copies (blob, state, due) SELECT blob, 'new', 0 FROM files WHERE home IS NOT NULL;
CREATE TRIGGER files_kept AFTER INSERT ON files WHEN new.home IS NOT NULL BEGIN
	INSERT OR REPLACE INTO blob_copies (blob, state, due) VALUES (new.blob, 'new', 0);
END;
CREATE TRIGGER files_attached AFTER UPDATE OF home ON files WHEN old.home IS NULL AND new.home IS NOT NULL BEGIN
	INSERT OR REPLACE INTO blob_copies (blob, state, due) VALUES (new.blob, 'new', new.updated_at + 60000);
END;
CREATE TRIGGER files_copy_gone AFTER DELETE ON files BEGIN
	UPDATE blob_copies SET state = 'gone', due = NULL WHERE blob = old.blob;
END;
`,
	// what every bot here reads, what is proposed for it, and what a person says of themselves to their
	// own bots: the texts they had, the newest last
	`
CREATE TABLE shared_notes (
	id TEXT PRIMARY KEY,
	path TEXT NOT NULL,
	text TEXT NOT NULL,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE shared_note_proposals (
	id TEXT PRIMARY KEY,
	path TEXT NOT NULL,
	text TEXT NOT NULL,
	was TEXT,
	"by" TEXT NOT NULL,
	person TEXT NOT NULL,
	outside INTEGER NOT NULL,
	sent INTEGER NOT NULL,
	at INTEGER NOT NULL,
	state TEXT NOT NULL,
	ended_at INTEGER
) STRICT;
CREATE TABLE about_people (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	person TEXT NOT NULL,
	text TEXT NOT NULL,
	at INTEGER NOT NULL
) STRICT;
CREATE INDEX about_people_person ON about_people (person, seq);
`,
	// the model a session's person moved it to while a turn ran, until that turn is over (CodeLeeway.ts)
	`ALTER TABLE code_sessions ADD COLUMN model_next TEXT;`,
	// a design file's motions (Motion.ts): keyframes its layers play by name, in rows like its tokens
	`
CREATE TABLE design_motions (
	file TEXT NOT NULL,
	motion TEXT NOT NULL,
	steps TEXT NOT NULL,
	deleted INTEGER NOT NULL DEFAULT 0,
	seq INTEGER NOT NULL,
	PRIMARY KEY (file, motion)
) WITHOUT ROWID;
CREATE TRIGGER docs_removed_motions AFTER DELETE ON docs BEGIN
	DELETE FROM design_motions WHERE file = old.id;
END;
`,
	// a skill brought in from outside: the files beside its instructions (path, size and digest, as JSON)
	// and where it came from. What a file holds is kept once by its digest, however many versions name it
	`
ALTER TABLE skills ADD COLUMN files TEXT NOT NULL DEFAULT '[]';
ALTER TABLE skills ADD COLUMN origin TEXT;
CREATE TABLE skill_files (
	digest TEXT PRIMARY KEY,
	size INTEGER NOT NULL,
	encoding TEXT NOT NULL,
	content TEXT NOT NULL
) STRICT;
`,
	// the tables each read has asked, by its name (ReadSources.ts): what tells an open page which of
	// its reads a change leaves as they were
	`
CREATE TABLE read_sources (
	read TEXT NOT NULL,
	source TEXT NOT NULL,
	PRIMARY KEY (read, source)
) WITHOUT ROWID;
`,
	// what an import left behind and why, the first so many, and how many in all (Imports.ts)
	`
ALTER TABLE imports ADD COLUMN left_behind TEXT NOT NULL DEFAULT '[]';
ALTER TABLE imports ADD COLUMN left_in_all INTEGER NOT NULL DEFAULT 0;
`,
	// the runs of a busy automation whose rows are gone, in totals by the quarter of an hour they began
	// in (AutomationHistory.ts), and whether a run's steps are still kept. The view a chart asks of holds
	// both: `runs` is how many one row stands for, `timed` how many of them have a length, and
	// `seconds` their mean
	`
CREATE TABLE automation_totals (
	automation TEXT NOT NULL,
	state TEXT NOT NULL,
	quarter INTEGER NOT NULL,
	runs INTEGER NOT NULL,
	timed INTEGER NOT NULL,
	took INTEGER NOT NULL,
	PRIMARY KEY (automation, state, quarter)
) WITHOUT ROWID;
CREATE TRIGGER automation_totals_purged AFTER DELETE ON automations BEGIN
	DELETE FROM automation_totals WHERE automation = old.id;
END;
ALTER TABLE automation_runs ADD COLUMN steps_kept INTEGER NOT NULL DEFAULT 1;
DROP VIEW lake_runs;
CREATE VIEW lake_runs AS
	SELECT automation,
		CASE WHEN state != 'ended' THEN state WHEN filtered_at IS NOT NULL THEN 'filtered' ELSE ended_how END AS state,
		COALESCE(started_at, created_at) AS started_at,
		(ended_at - started_at) / 1000.0 AS seconds,
		1 AS runs, ended_at IS NOT NULL AND started_at IS NOT NULL AS timed
	FROM automation_runs WHERE dry = 0 AND only_step IS NULL
	UNION ALL
	SELECT automation, state, quarter, took / 1000.0 / NULLIF(timed, 0), runs, timed FROM automation_totals;
`,
	// what each person may do here (People.ts, Role), in place of who started the workspace. A workspace
	// always has an owner: with none left, whoever is here longest
	`
ALTER TABLE people ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
-- what everyone who is no owner becomes: this one line decides it
UPDATE people SET role = 'member';
UPDATE people SET role = 'owner' WHERE owner = 1 AND state = 'active';
UPDATE people SET role = 'owner' WHERE NOT EXISTS (
	SELECT 1 FROM people WHERE role = 'owner'
) AND email = (SELECT email FROM people WHERE state = 'active' ORDER BY joined_at, email LIMIT 1);
ALTER TABLE people DROP COLUMN owner;
`,
	// cycles (Cycles.ts): the periods issues are planned into, each with its first and last day in one
	// value, and the one an issue is in, by id: read as none while it is archived. A chart asks of it too
	`
CREATE TABLE cycles (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	days TEXT NOT NULL,
	closed INTEGER NOT NULL DEFAULT 0,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
) STRICT;
ALTER TABLE issues ADD COLUMN cycle TEXT;
CREATE INDEX issues_cycle ON issues (cycle) WHERE cycle IS NOT NULL;
DROP VIEW lake_issues;
CREATE VIEW lake_issues AS
	SELECT id, status, priority, assignee, project, milestone,
		(SELECT cycles.id FROM cycles WHERE cycles.id = issues.cycle AND cycles.archived = 0) AS cycle,
		estimate, created_at, updated_at,
		unixepoch(substr(due, 1, 4) || '-' || substr(due, 5, 2) || '-' || substr(due, 7, 2)) * 1000 AS due,
		CASE WHEN status = 'done' THEN (
			SELECT line.at FROM changes AS line
			WHERE line.type = 'issue' AND line.record = issues.id AND line.door != 'import'
				AND ((line.field = 'status' AND line.now = '"done"')
					OR (line.field = 'created' AND json_extract(line.now, '$.status') = 'done'))
			ORDER BY line.seq DESC LIMIT 1
		) END AS finished_at
	FROM issues WHERE archived = 0;
`,
	// who answers a message to a group that names nobody, what its person asks of every bot in it, the
	// instructions each bot was last told, and whether kira chose who a message went to (BotGroups.ts)
	`
ALTER TABLE bot_groups ADD COLUMN answers TEXT NOT NULL DEFAULT 'lead';
ALTER TABLE bot_groups ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
ALTER TABLE bot_group_members ADD COLUMN told_instructions TEXT NOT NULL DEFAULT '';
ALTER TABLE bot_group_turns ADD COLUMN picked INTEGER NOT NULL DEFAULT 0;
`,
	// a side question to a bot, by the conversation it was asked beside (HostedBots.ts)
	`
ALTER TABLE code_sessions ADD COLUMN aside_of TEXT;
ALTER TABLE code_sessions ADD COLUMN feed_after INTEGER NOT NULL DEFAULT 0;
CREATE INDEX code_sessions_asides ON code_sessions (updated_at) WHERE aside_of IS NOT NULL AND archived = 0;
`,
	// the tool servers a project's sessions are given, as JSON text (ToolServers.ts): names of variables
	// and connections, never a secret's value
	`
ALTER TABLE projects ADD COLUMN tool_servers TEXT;
`,
	// where the agent service keeps the text files a bot works on for one person (BotTending.ts): one
	// store each, in every conversation of theirs with it. One let go is the server's to drop there
	`
CREATE TABLE bot_folders (
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	store TEXT NOT NULL,
	made_at INTEGER NOT NULL,
	PRIMARY KEY (bot, person)
) STRICT;
CREATE TABLE host_folders_gone (store TEXT PRIMARY KEY) STRICT;
`,
	// files a bot keeps that are not text: the newest of each path it saved for its later conversations
	// with a person, as the agent service holds it (KeptFiles.ts). One deleted leaves its path and when,
	// so an older one of an earlier conversation does not come back in its place
	`
CREATE TABLE bot_kept_files (
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	path TEXT NOT NULL,
	file TEXT,
	size INTEGER NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (bot, person, path)
) STRICT;
`,
	// what a cost was for says which bot ran it and whose it is, so spend is split by either. Whose: who
	// an automation ran for, a bot's own person for any chat with it (never who chatted), else who
	// started the session
	`
DROP VIEW lake_spend;
CREATE VIEW lake_spend AS
	SELECT kind, purpose, project, automation, bot, person, model, billed, micros / 1000000.0 AS amount, unpriced,
		input AS input_tokens, output AS output_tokens, cached AS cached_tokens, at
	FROM (
		SELECT CASE WHEN run.automation IS NOT NULL THEN 'automation' WHEN session.bot IS NOT NULL THEN 'bot'
				ELSE 'session' END AS kind,
			NULL AS purpose, session.project, run.automation, session.bot,
			COALESCE(run.for_person, CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END) AS person,
			turn.model, turn.billed, turn.micros,
			turn.unpriced, turn.input, turn.output, turn.cached, turn.at
		FROM code_turn_costs AS turn
			LEFT JOIN code_sessions AS session ON session.id = turn.session
			LEFT JOIN bots ON bots.id = session.bot
			LEFT JOIN automation_runs AS run ON run.id = (
				SELECT spend.run FROM automation_run_spends AS spend WHERE spend.session = session.checkfu
				ORDER BY spend.run LIMIT 1
			)
		UNION ALL
		SELECT 'kira', side.purpose, session.project, NULL, session.bot,
			CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END,
			NULL, 'workspace', side.micros, side.unpriced, NULL, NULL, NULL, side.at
		FROM side_costs AS side LEFT JOIN code_sessions AS session ON session.id = side.session
			LEFT JOIN bots ON bots.id = session.bot
		UNION ALL
		SELECT 'automation', NULL, automations.project, run.automation, NULL, run.for_person, NULL, 'workspace',
			NULLIF(most.micros, 0), most.micros = 0, NULL, NULL, NULL,
			COALESCE(run.ended_at, run.started_at, run.created_at)
		FROM (SELECT session, run, MAX(micros) AS micros FROM automation_run_spends GROUP BY session) AS most
			JOIN automation_runs AS run ON run.id = most.run
			LEFT JOIN automations ON automations.id = run.automation
		WHERE NOT EXISTS (
			SELECT 1 FROM code_sessions AS session JOIN code_turn_costs AS turn ON turn.session = session.id
			WHERE session.checkfu = most.session
		)
	);
`,
	// the words of bots' notes and of the shared ones, as whole words with their endings off, for the
	// notes a message is about (BotRecall.ts): each index reads its notes and holds no copy. And which
	// notes a conversation was told, of which run of it, as they were saved then
	`
CREATE VIRTUAL TABLE bot_note_words USING fts5(path, text, content='bot_notes', tokenize='porter unicode61');
INSERT INTO bot_note_words (bot_note_words) VALUES ('rebuild');
CREATE TRIGGER bot_note_words_added AFTER INSERT ON bot_notes BEGIN
	INSERT INTO bot_note_words (rowid, path, text) VALUES (new.rowid, new.path, new.text);
END;
CREATE TRIGGER bot_note_words_removed AFTER DELETE ON bot_notes BEGIN
	INSERT INTO bot_note_words (bot_note_words, rowid, path, text) VALUES ('delete', old.rowid, old.path, old.text);
END;
CREATE TRIGGER bot_note_words_changed AFTER UPDATE OF path, text ON bot_notes BEGIN
	INSERT INTO bot_note_words (bot_note_words, rowid, path, text) VALUES ('delete', old.rowid, old.path, old.text);
	INSERT INTO bot_note_words (rowid, path, text) VALUES (new.rowid, new.path, new.text);
END;
CREATE VIRTUAL TABLE shared_note_words USING fts5(path, text, content='shared_notes', tokenize='porter unicode61');
INSERT INTO shared_note_words (shared_note_words) VALUES ('rebuild');
CREATE TRIGGER shared_note_words_added AFTER INSERT ON shared_notes BEGIN
	INSERT INTO shared_note_words (rowid, path, text) VALUES (new.rowid, new.path, new.text);
END;
CREATE TRIGGER shared_note_words_removed AFTER DELETE ON shared_notes BEGIN
	INSERT INTO shared_note_words (shared_note_words, rowid, path, text) VALUES ('delete', old.rowid, old.path, old.text);
END;
CREATE TRIGGER shared_note_words_changed AFTER UPDATE OF path, text ON shared_notes BEGIN
	INSERT INTO shared_note_words (shared_note_words, rowid, path, text) VALUES ('delete', old.rowid, old.path, old.text);
	INSERT INTO shared_note_words (rowid, path, text) VALUES (new.rowid, new.path, new.text);
END;
CREATE TABLE bot_recalled (
	chat TEXT NOT NULL,
	shared INTEGER NOT NULL,
	path TEXT NOT NULL,
	run TEXT NOT NULL,
	saved INTEGER NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (chat, shared, path)
) STRICT;
`,
	// a bot's note may have a last day, "2027-03-31": after it the bot is not given it (BotNotes.ts)
	`
ALTER TABLE bot_notes ADD COLUMN until TEXT;
`,
	// how a person hears a bot's answers read aloud: a voice of their device's, how fast, and whether
	// each is read as it is finished. Personal state, as a mute is
	`
CREATE TABLE bot_voices (
	person TEXT NOT NULL,
	bot TEXT NOT NULL,
	voice TEXT,
	speed REAL NOT NULL,
	aloud INTEGER NOT NULL,
	PRIMARY KEY (person, bot)
) STRICT, WITHOUT ROWID;
`,
	// which bots keep what they learn, and since when; and up to which of a conversation's words
	// (said.id) was read for it (BotLearning.ts)
	`
CREATE TABLE bot_learning (bot TEXT PRIMARY KEY, since INTEGER NOT NULL) STRICT;
CREATE TABLE bot_learned (session TEXT PRIMARY KEY, upto INTEGER NOT NULL) STRICT;
`,
	// what the first request to start a bot's conversation carried (ChatStart), until its session is
	// known: a start whose answer was lost is asked for again in the same words
	`
ALTER TABLE code_sessions ADD COLUMN starting TEXT;
`,
	// which connections a project's hosted sessions may use, and who said yes (ProjectTools.ts); and the
	// project's tool servers a session was started without
	`
ALTER TABLE projects ADD COLUMN tools_allowed TEXT;
ALTER TABLE code_sessions ADD COLUMN servers_off TEXT;
`,
	`
-- the shortcuts a person changed, by id, as JSON: only what differs from the app's own
ALTER TABLE person_settings ADD COLUMN keys TEXT NOT NULL DEFAULT '{}';
`,
	// how much a bot does without asking (BotMode in Outward.ts). One its person had stopped trusting
	// asks as it did; every other goes on as it was. bots.trusted follows it from here on
	`
ALTER TABLE hosted_bots ADD COLUMN mode TEXT NOT NULL DEFAULT 'free';
UPDATE hosted_bots SET mode = 'usual' WHERE bot IN (SELECT id FROM bots WHERE trusted = 2);
`,
	`
-- the colors a person picked for the app, and whether it wears them, as JSON; null until they do
ALTER TABLE person_settings ADD COLUMN theme TEXT;
`,
	// what a person calls an account, where one app is connected more than once (Connections.ts)
	`
ALTER TABLE connections ADD COLUMN label TEXT;
`,
	// when the copy a public link's guests see was made; null for a link that shows its item as it is
	`
ALTER TABLE public_links ADD COLUMN kept_at INTEGER;
`,
	// the folders of its repository a project's sessions check out (SetupWords.ts); null is all of it
	`
ALTER TABLE projects ADD COLUMN checkout_paths TEXT;
`,
	// what an app connected from outside kira sent a bot (BotAsks.ts), by the chat it started or the
	// message that waited to go to one; a digest of its words, so a key sent again is known; and
	// whether they count as words from outside
	`
CREATE TABLE bot_asks (
	id TEXT PRIMARY KEY,
	chat TEXT NOT NULL,
	app TEXT NOT NULL,
	person TEXT NOT NULL,
	digest TEXT NOT NULL,
	outside INTEGER NOT NULL,
	at INTEGER NOT NULL
) STRICT;
CREATE INDEX bot_asks_day ON bot_asks (app, at);
`,
	// which of the web, a browser and its computer a bot goes without, as JSON (BotTools.ts)
	`
ALTER TABLE hosted_bots ADD COLUMN tools_off TEXT NOT NULL DEFAULT '[]';
`,
	// the models a bot goes over to when its own gives out, as JSON; and each conversation on one: for
	// which turn it went over (the place of its end), from which model to which, and when it goes back
	`
ALTER TABLE hosted_bots ADD COLUMN backups TEXT NOT NULL DEFAULT '[]';
CREATE TABLE bot_model_moves (
	session TEXT NOT NULL,
	turn INTEGER NOT NULL,
	was TEXT NOT NULL,
	model TEXT NOT NULL,
	back_at INTEGER NOT NULL,
	PRIMARY KEY (session, turn)
) STRICT, WITHOUT ROWID;
`,
	// a watch on a connected app: what it asks, the agent service's copy of that, and the run asked for and
	// not answered yet. What a watch looks at goes with it, whoever deletes it, and its copy is then
	// archived there
	`
ALTER TABLE bot_watch_pages ADD COLUMN connection TEXT;
ALTER TABLE bot_watch_pages ADD COLUMN tool TEXT;
ALTER TABLE bot_watch_pages ADD COLUMN input TEXT;
ALTER TABLE bot_watch_pages ADD COLUMN copy TEXT;
ALTER TABLE bot_watch_pages ADD COLUMN sent TEXT;
ALTER TABLE bot_watch_pages ADD COLUMN run TEXT;
ALTER TABLE bot_watch_pages ADD COLUMN run_at INTEGER;
CREATE TABLE bot_watch_copies_gone (copy TEXT PRIMARY KEY) STRICT;
DELETE FROM bot_watch_pages WHERE watch NOT IN (SELECT id FROM bot_watches);
CREATE TRIGGER bot_watches_looked_at AFTER DELETE ON bot_watches BEGIN
	DELETE FROM bot_watch_pages WHERE watch = old.id;
END;
CREATE TRIGGER bot_watch_pages_copy_gone AFTER DELETE ON bot_watch_pages
WHEN old.copy IS NOT NULL BEGIN
	INSERT OR IGNORE INTO bot_watch_copies_gone (copy) VALUES (old.copy);
END;
`,
	// whether a bot's vault holds a secret of its own: neither its name nor anything of its value, which
	// the agent service keeps. What it asks before may follow from it (HostedBots.ts, holdsSecrets)
	`
ALTER TABLE hosted_bots ADD COLUMN secrets INTEGER NOT NULL DEFAULT 0;
`,
	// the keys people made for their own scripts, each a connected app (ScriptKeys.ts): the key's digest,
	// which no backup holds, so a workspace brought back from one has the app and a key that opens nothing
	`
CREATE TABLE script_keys (
	bot TEXT PRIMARY KEY,
	digest TEXT UNIQUE
) STRICT;
`,
	// a bot offering to use an app, as a card in its person's chat (ConnectionOffers.ts): the chat it
	// was in, and the connection its person began for it
	`
CREATE TABLE connection_offers (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	chat TEXT,
	app TEXT,
	name TEXT NOT NULL,
	address TEXT NOT NULL,
	why TEXT NOT NULL,
	asked_at INTEGER NOT NULL,
	outside INTEGER NOT NULL DEFAULT 0,
	connection TEXT,
	ended_at INTEGER,
	ended TEXT
) STRICT;
CREATE INDEX connection_offers_bot ON connection_offers (bot, person, asked_at);
`,
	// whether a secret a bot asked for is to be its own, for its commands, not its person's automations
	`
ALTER TABLE secret_asks ADD COLUMN own INTEGER NOT NULL DEFAULT 0;
`,
	// keys the agent service holds that kira let go of, until the service has removed them, and the
	// connections whose own have still to be found there (HostKeys.ts). Those disconnected before this
	// left theirs behind, so they are looked for too
	`
CREATE TABLE host_keys_gone (
	vault TEXT NOT NULL,
	credential TEXT NOT NULL,
	PRIMARY KEY (vault, credential)
) STRICT, WITHOUT ROWID;
CREATE TABLE connections_gone (connection TEXT PRIMARY KEY) STRICT, WITHOUT ROWID;
CREATE TRIGGER connections_gone_disconnected AFTER UPDATE OF state ON connections
WHEN new.state = 'disconnected' BEGIN
	INSERT OR IGNORE INTO connections_gone (connection) VALUES (new.id);
END;
INSERT INTO connections_gone (connection) SELECT id FROM connections WHERE state = 'disconnected';
`,
	`
-- a session its person let start others; the session that started one, and how that one worked, as JSON
-- (AgentBegins in MachineWords.ts); and the session that asked for a yes
ALTER TABLE code_sessions ADD COLUMN may_start INTEGER NOT NULL DEFAULT 0;
ALTER TABLE code_sessions ADD COLUMN started_by TEXT;
ALTER TABLE code_sessions ADD COLUMN begins TEXT;
CREATE INDEX code_sessions_started_by ON code_sessions (started_by) WHERE started_by IS NOT NULL;
ALTER TABLE approvals ADD COLUMN session TEXT;
`,
	// the session one goes on from, whether in that one's folder on its machine, and what its agent is
	// told of it as it begins: the conversation in words
	`
ALTER TABLE code_sessions ADD COLUMN continues TEXT;
ALTER TABLE code_sessions ADD COLUMN continues_here INTEGER NOT NULL DEFAULT 0;
ALTER TABLE code_sessions ADD COLUMN so_far TEXT;
`,
	// a chat app's link hears one person, by their own ID in the app, where it was to be one conversation
	`
ALTER TABLE bot_chat_channels RENAME COLUMN space TO sender;
ALTER TABLE project_chat_channels RENAME COLUMN space TO sender;
`,
	// what a second model said of the calls it looked at before a bot's person was asked (BotReviews.ts):
	// the app and the tool, never what the call held
	`
CREATE TABLE bot_reviews (
	session TEXT NOT NULL,
	call TEXT NOT NULL,
	address TEXT NOT NULL,
	tool TEXT NOT NULL,
	state TEXT NOT NULL,
	why TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (session, call)
) STRICT, WITHOUT ROWID;
`,
	// work a bot split among helpers that run side by side (BotHelpers.ts). A set is told to the bot
	// once, in the chat it was working in; `stop_at` is when its person asked for them all to stop. Each
	// helper is a chat of its own, and a hand-off (bot_handoffs) by the same id; `state` is how it ended
	`
CREATE TABLE bot_helper_sets (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	chat TEXT NOT NULL,
	asked_at INTEGER NOT NULL,
	stop_at INTEGER,
	told_at INTEGER
) STRICT;
CREATE INDEX bot_helper_sets_chat ON bot_helper_sets (chat, asked_at);
CREATE INDEX bot_helper_sets_open ON bot_helper_sets (asked_at) WHERE told_at IS NULL;
CREATE TABLE bot_helpers (
	session TEXT PRIMARY KEY,
	helper_set TEXT NOT NULL,
	place INTEGER NOT NULL,
	state TEXT NOT NULL DEFAULT 'running',
	said TEXT
) STRICT;
CREATE INDEX bot_helpers_set ON bot_helpers (helper_set, place);
`,
	// the conversation its person had with its agent on its machine before, by the agent's own name for it,
	// that a session opened; and whether it works in its project's folder as that is, with no worktree
	`
ALTER TABLE code_sessions ADD COLUMN conversation TEXT;
ALTER TABLE code_sessions ADD COLUMN in_place INTEGER NOT NULL DEFAULT 0;
CREATE INDEX code_sessions_conversation ON code_sessions (machine, conversation) WHERE conversation IS NOT NULL;
`,
	// when a pull request's reviews and comments are next to be read from the code host: null once they were
	`
ALTER TABLE code_changes ADD COLUMN talk_due INTEGER DEFAULT 0;
`,
	// the pictures bots make (BotPictures.ts), each kept in the conversation it was asked for in and paid
	// for by the workspace's own key: `micros` is the most it can cost until what it did cost is known.
	// A conversation with a bot is never deleted, so neither are its pictures
	`
CREATE TABLE bot_pictures (
	id TEXT PRIMARY KEY,
	session TEXT,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	name TEXT NOT NULL,
	prompt TEXT NOT NULL,
	shape TEXT NOT NULL,
	quality TEXT NOT NULL,
	model TEXT NOT NULL,
	state TEXT NOT NULL,
	micros INTEGER NOT NULL,
	why TEXT,
	blob TEXT,
	size INTEGER NOT NULL,
	at INTEGER NOT NULL,
	begun_at INTEGER
) STRICT;
CREATE INDEX bot_pictures_session ON bot_pictures (session, at) WHERE session IS NOT NULL;
CREATE INDEX bot_pictures_bot ON bot_pictures (bot, at);
CREATE INDEX bot_pictures_open ON bot_pictures (state) WHERE state IN ('asked', 'making');
CREATE TRIGGER bot_pictures_gone AFTER UPDATE OF blob ON bot_pictures
WHEN old.blob IS NOT NULL AND new.blob IS NULL BEGIN
	INSERT OR IGNORE INTO blobs_gone (blob) VALUES (old.blob);
END;
DROP VIEW lake_spend;
CREATE VIEW lake_spend AS
	SELECT kind, purpose, project, automation, bot, person, model, billed, micros / 1000000.0 AS amount, unpriced,
		input AS input_tokens, output AS output_tokens, cached AS cached_tokens, at
	FROM (
		SELECT CASE WHEN run.automation IS NOT NULL THEN 'automation' WHEN session.bot IS NOT NULL THEN 'bot'
				ELSE 'session' END AS kind,
			NULL AS purpose, session.project, run.automation, session.bot,
			COALESCE(run.for_person, CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END) AS person,
			turn.model, turn.billed, turn.micros,
			turn.unpriced, turn.input, turn.output, turn.cached, turn.at
		FROM code_turn_costs AS turn
			LEFT JOIN code_sessions AS session ON session.id = turn.session
			LEFT JOIN bots ON bots.id = session.bot
			LEFT JOIN automation_runs AS run ON run.id = (
				SELECT spend.run FROM automation_run_spends AS spend WHERE spend.session = session.checkfu
				ORDER BY spend.run LIMIT 1
			)
		UNION ALL
		SELECT 'kira', side.purpose, session.project, NULL, session.bot,
			CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END,
			NULL, 'workspace', side.micros, side.unpriced, NULL, NULL, NULL, side.at
		FROM side_costs AS side LEFT JOIN code_sessions AS session ON session.id = side.session
			LEFT JOIN bots ON bots.id = session.bot
		UNION ALL
		SELECT 'automation', NULL, automations.project, run.automation, NULL, run.for_person, NULL, 'workspace',
			NULLIF(most.micros, 0), most.micros = 0, NULL, NULL, NULL,
			COALESCE(run.ended_at, run.started_at, run.created_at)
		FROM (SELECT session, run, MAX(micros) AS micros FROM automation_run_spends GROUP BY session) AS most
			JOIN automation_runs AS run ON run.id = most.run
			LEFT JOIN automations ON automations.id = run.automation
		WHERE NOT EXISTS (
			SELECT 1 FROM code_sessions AS session JOIN code_turn_costs AS turn ON turn.session = session.id
			WHERE session.checkfu = most.session
		)
		UNION ALL
		SELECT 'bot', 'picture', session.project, NULL, picture.bot, bots.owner, picture.model, 'workspace',
			picture.micros, 0, NULL, NULL, NULL, picture.at
		FROM bot_pictures AS picture LEFT JOIN code_sessions AS session ON session.id = picture.session
			LEFT JOIN bots ON bots.id = picture.bot
		WHERE picture.state <> 'refused'
	);
`,
	// whether a bot may make pictures, which cost the workspace money: off until its person turns it on
	`
ALTER TABLE hosted_bots ADD COLUMN pictures INTEGER NOT NULL DEFAULT 0;
`,
	// a session on a machine whose person gave its agent a browser there
	`
ALTER TABLE code_sessions ADD COLUMN browser INTEGER NOT NULL DEFAULT 0;
`,
	// whether a bot may ask to make, change and retire its person's others; and which bot asked for one
	`
ALTER TABLE hosted_bots ADD COLUMN may_manage INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hosted_bots ADD COLUMN made_by TEXT;
`,
	// the terminals beside an agent's (C16): a session's page has its own shells now, which are written
	// nowhere, and a row left here held back the clearing of an archived session's worktree
	`
DROP TABLE code_terminals;
`,
	// whether members may open the app a run started
	`
ALTER TABLE code_script_runs ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;
`,
	// which websites a bot may read, ask about or never read, as JSON (BotSites.ts)
	`
ALTER TABLE hosted_bots ADD COLUMN sites TEXT NOT NULL DEFAULT '[]';
`,
	// the repositories a project has beside its first, and those a session of several was given
	// (ProjectRepos.ts)
	`
ALTER TABLE projects ADD COLUMN more_repos TEXT;
ALTER TABLE code_sessions ADD COLUMN repos TEXT;
`,
	// whether the agent service was last told that a chat app's link rests, its bot paused or at its limit
	`
ALTER TABLE bot_chat_channels ADD COLUMN held INTEGER NOT NULL DEFAULT 0;
`,
	// whom a bot's person chose to share it with, where it is not everyone's (hosted_bots.shared). Off
	// the list, in the same write, goes the key the bot acted for them by, as when it is unshared; and
	// someone who leaves is on no list, nor is anyone on a list of theirs
	`
CREATE TABLE hosted_bot_people (
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	added_at INTEGER NOT NULL,
	PRIMARY KEY (bot, person)
) STRICT, WITHOUT ROWID;
CREATE INDEX hosted_bot_people_person ON hosted_bot_people (person);
CREATE TRIGGER hosted_bot_people_off AFTER DELETE ON hosted_bot_people
WHEN NOT EXISTS (SELECT 1 FROM hosted_bots WHERE bot = old.bot AND shared = 1) BEGIN
	DELETE FROM hosted_bot_keys WHERE bot = old.bot AND person = old.person;
END;
CREATE TRIGGER hosted_bot_people_bot_removed AFTER DELETE ON hosted_bots BEGIN
	DELETE FROM hosted_bot_people WHERE bot = old.bot;
END;
CREATE TRIGGER hosted_bot_people_person_left AFTER UPDATE OF state ON people
WHEN new.state != 'active' BEGIN
	DELETE FROM hosted_bot_people
	WHERE person = old.email OR bot IN (SELECT id FROM bots WHERE owner = old.email);
END;
DROP TRIGGER hosted_bot_keys_unshared;
CREATE TRIGGER hosted_bot_keys_unshared AFTER UPDATE OF shared ON hosted_bots
WHEN new.shared = 0 BEGIN
	DELETE FROM hosted_bot_keys
	WHERE bot = old.bot AND person NOT IN (SELECT person FROM hosted_bot_people WHERE bot = old.bot);
END;
`,
	// the chat a bot was at work in when it asked for a secret, or for a yes: that one waits on its
	// person (HostedBotRows.ts). Null for one asked before this, and for a bot in no chat
	`
ALTER TABLE secret_asks ADD COLUMN chat TEXT;
ALTER TABLE approvals ADD COLUMN chat TEXT;
`,
	// a run from when a script went in a terminal: no connector shows those now, so it would stand as
	// going for good. Told without its terminal, it also kept a connector of v0.0.2 from reading any session
	`
DELETE FROM code_script_runs
WHERE CASE WHEN json_valid(state) THEN json_extract(state, '$.terminal') END IS NOT NULL;
`,
	// what deleted sessions cost, with none of their words, so a month's spend does not fall when one is
	// deleted: `host` is the agent service's id of one a run worked in, whose spend is then not counted
	// twice. And a doc erased for good leaves no copy of its words with its public links
	`
CREATE TABLE deleted_costs (
	kind TEXT NOT NULL,
	purpose TEXT,
	project TEXT,
	automation TEXT,
	person TEXT,
	model TEXT,
	billed TEXT NOT NULL,
	micros INTEGER,
	unpriced INTEGER NOT NULL,
	input INTEGER,
	output INTEGER,
	cached INTEGER,
	at INTEGER NOT NULL,
	host TEXT
) STRICT;
CREATE INDEX deleted_costs_host ON deleted_costs (host) WHERE host IS NOT NULL;
DROP VIEW lake_spend;
CREATE VIEW lake_spend AS
	SELECT kind, purpose, project, automation, bot, person, model, billed, micros / 1000000.0 AS amount, unpriced,
		input AS input_tokens, output AS output_tokens, cached AS cached_tokens, at
	FROM (
		SELECT CASE WHEN run.automation IS NOT NULL THEN 'automation' WHEN session.bot IS NOT NULL THEN 'bot'
				ELSE 'session' END AS kind,
			NULL AS purpose, session.project, run.automation, session.bot,
			COALESCE(run.for_person, CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END) AS person,
			turn.model, turn.billed, turn.micros,
			turn.unpriced, turn.input, turn.output, turn.cached, turn.at
		FROM code_turn_costs AS turn
			LEFT JOIN code_sessions AS session ON session.id = turn.session
			LEFT JOIN bots ON bots.id = session.bot
			LEFT JOIN automation_runs AS run ON run.id = (
				SELECT spend.run FROM automation_run_spends AS spend WHERE spend.session = session.checkfu
				ORDER BY spend.run LIMIT 1
			)
		UNION ALL
		SELECT 'kira', side.purpose, session.project, NULL, session.bot,
			CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END,
			NULL, 'workspace', side.micros, side.unpriced, NULL, NULL, NULL, side.at
		FROM side_costs AS side LEFT JOIN code_sessions AS session ON session.id = side.session
			LEFT JOIN bots ON bots.id = session.bot
		UNION ALL
		SELECT 'automation', NULL, automations.project, run.automation, NULL, run.for_person, NULL, 'workspace',
			NULLIF(most.micros, 0), most.micros = 0, NULL, NULL, NULL,
			COALESCE(run.ended_at, run.started_at, run.created_at)
		FROM (SELECT session, run, MAX(micros) AS micros FROM automation_run_spends GROUP BY session) AS most
			JOIN automation_runs AS run ON run.id = most.run
			LEFT JOIN automations ON automations.id = run.automation
		WHERE NOT EXISTS (
			SELECT 1 FROM code_sessions AS session JOIN code_turn_costs AS turn ON turn.session = session.id
			WHERE session.checkfu = most.session
		) AND NOT EXISTS (SELECT 1 FROM deleted_costs AS gone WHERE gone.host = most.session AND gone.purpose IS NULL)
		UNION ALL
		SELECT 'bot', 'picture', session.project, NULL, picture.bot, bots.owner, picture.model, 'workspace',
			picture.micros, 0, NULL, NULL, NULL, picture.at
		FROM bot_pictures AS picture LEFT JOIN code_sessions AS session ON session.id = picture.session
			LEFT JOIN bots ON bots.id = picture.bot
		WHERE picture.state <> 'refused'
		UNION ALL
		SELECT kind, purpose, project, automation, NULL, person, model, billed, micros, unpriced, input, output, cached, at
		FROM deleted_costs
	);
CREATE TRIGGER docs_removed_links AFTER DELETE ON docs BEGIN
	UPDATE public_links SET kept = NULL WHERE item = old.id AND kept IS NOT NULL;
END;
UPDATE public_links SET kept = NULL WHERE kept IS NOT NULL AND item NOT IN (SELECT id FROM docs);
`,
	// what runs a bot's conversations with its person: the coding tool on a machine of theirs it names
	// (BotEngine.ts), or none, the agent service; whether a machine's connector said it can run one; and
	// when the machine last said how the agent of such a conversation stands
	`
ALTER TABLE hosted_bots ADD COLUMN engine TEXT;
ALTER TABLE machines ADD COLUMN runs_bots INTEGER NOT NULL DEFAULT 0;
ALTER TABLE code_sessions ADD COLUMN stood_at INTEGER;
`,
	// the folders on its person's own machines a bot may work in (MachineFolders.ts), and each thing it did
	// there or was refused (MachineActs.ts); and when a conversation's person last spoke in it, none where
	// other words came since, as a bot works there only while they are in one
	`
ALTER TABLE hosted_bots ADD COLUMN machine_folders TEXT NOT NULL DEFAULT '[]';
ALTER TABLE code_sessions ADD COLUMN person_spoke_at INTEGER;
CREATE TABLE bot_machine_acts (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	machine TEXT NOT NULL,
	project TEXT NOT NULL,
	folder TEXT NOT NULL,
	kind TEXT NOT NULL,
	what TEXT NOT NULL,
	act TEXT,
	undoes TEXT,
	state TEXT NOT NULL,
	said TEXT,
	at INTEGER NOT NULL,
	begun_at INTEGER,
	done_at INTEGER
);
CREATE INDEX bot_machine_acts_bot ON bot_machine_acts (bot, at);
CREATE INDEX bot_machine_acts_undoes ON bot_machine_acts (undoes) WHERE undoes IS NOT NULL;
CREATE INDEX bot_machine_acts_open ON bot_machine_acts (state) WHERE state IN ('asked', 'sent');
`,
	// a program on its person's own machine that a bot running there has the confirmed tools of
	// (BotPrograms.ts); what is confirmed and what was found last are JSON lists of each tool's words
	`
CREATE TABLE bot_programs (
	id TEXT PRIMARY KEY,
	bot TEXT NOT NULL,
	machine TEXT NOT NULL,
	program TEXT NOT NULL,
	found TEXT,
	why TEXT,
	tools TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	removed_at INTEGER
);
CREATE INDEX bot_programs_bot ON bot_programs (bot, created_at);
`,
	// what the clocks, the webhooks and the pages ask most, each read by the rows it is of and not by
	// the whole table (test/QuickWhenFull.test.ts). A row written costs what a thousand read do, so none
	// is moved by each reading of a session, whose updated_at only that of failed starts is on
	`
CREATE INDEX code_sessions_going ON code_sessions (checkfu)
	WHERE bot IS NULL AND machine IS NULL AND checkfu IS NOT NULL AND state IS NOT 'ended';
CREATE INDEX code_sessions_unreached ON code_sessions (updated_at)
	WHERE failure = 'unreachable' AND checkfu IS NULL;
CREATE INDEX code_sessions_standing ON code_sessions (standing) WHERE bot IS NOT NULL;
CREATE INDEX code_sessions_machine ON code_sessions (machine, archived) WHERE machine IS NOT NULL;
CREATE INDEX code_sessions_continues ON code_sessions (continues) WHERE continues IS NOT NULL;
CREATE INDEX code_sessions_task ON code_sessions (task, created_at) WHERE task IS NOT NULL;
CREATE INDEX code_sessions_shown ON code_sessions (id)
	WHERE archived = 1 AND shown IS NOT NULL AND bot IS NULL;
CREATE INDEX files_unattached ON files (uploaded_at) WHERE home IS NULL;
CREATE INDEX said_session ON said (session);
CREATE INDEX issues_delegated ON issues (delegate)
	WHERE archived = 0 AND status NOT IN ('done', 'canceled', 'duplicate');
CREATE INDEX notice_causes_seq ON notice_causes (seq);
CREATE INDEX bot_mentions_held ON bot_mentions (held_at) WHERE held_at IS NOT NULL;
CREATE INDEX bot_group_turns_waiting ON bot_group_turns (grp)
	WHERE kind = 'said' AND state IN ('waiting', 'sending');
CREATE INDEX bot_conversation_runs_ended ON bot_conversation_runs (ended_at) WHERE ended_at IS NOT NULL;
CREATE INDEX code_changes_open ON code_changes (repo) WHERE state = 'open';
CREATE INDEX code_changes_head ON code_changes (head);
CREATE INDEX docs_designs ON docs (archived) WHERE kind = 'design';
`,
	// the coding tools a machine says can run a bot, a JSON list of their ids (BotMachines.ts)
	`
ALTER TABLE machines ADD COLUMN for_bots TEXT;
`,
	// a teammate taken off a bot loses their key in the same write, and keeps the vault it was in: put
	// back, they get a new key there, and the chats that began with that vault act for them again. It
	// is dropped once the bot is retired or either person leaves. And as a bot is retired or its person
	// leaves, who could use it then is written down: they alone go on reading their chats with it. Of
	// one that went before this with no record of who had it, everyone who had a chat still does.
	// key_vault is the vault a teammate's chat began with, which its session keeps: null for a person's
	// own bot, and for a chat from before this that began before the key its person has now
	`
ALTER TABLE code_sessions ADD COLUMN key_vault TEXT;
UPDATE code_sessions SET key_vault = (
	SELECT k.vault FROM hosted_bot_keys k
	WHERE k.bot = code_sessions.bot AND k.person = code_sessions.owner AND k.created_at <= code_sessions.created_at
) WHERE bot IS NOT NULL AND checkfu IS NOT NULL;
DROP TRIGGER hosted_bot_keys_unshared;
CREATE TRIGGER hosted_bot_keys_unshared AFTER UPDATE OF shared ON hosted_bots
WHEN new.shared = 0 BEGIN
	UPDATE hosted_bot_keys SET key_digest = NULL, failure = NULL
	WHERE bot = old.bot AND person NOT IN (SELECT person FROM hosted_bot_people WHERE bot = old.bot);
END;
DROP TRIGGER hosted_bot_people_off;
CREATE TRIGGER hosted_bot_people_off AFTER DELETE ON hosted_bot_people
WHEN NOT EXISTS (SELECT 1 FROM hosted_bots WHERE bot = old.bot AND shared = 1) BEGIN
	UPDATE hosted_bot_keys SET key_digest = NULL, failure = NULL
	WHERE bot = old.bot AND person = old.person;
END;
CREATE TABLE hosted_bot_readers (
	bot TEXT NOT NULL,
	person TEXT NOT NULL,
	PRIMARY KEY (bot, person)
) STRICT, WITHOUT ROWID;
INSERT INTO hosted_bot_readers (bot, person)
SELECT DISTINCT c.bot, c.owner FROM code_sessions c
JOIN hosted_bots h ON h.bot = c.bot JOIN bots b ON b.id = h.bot
WHERE b.connected = 0 AND c.owner <> b.owner AND (
	h.shared = 1
	OR EXISTS (SELECT 1 FROM hosted_bot_people l WHERE l.bot = h.bot AND l.person = c.owner)
	OR h.retired_at IS NULL
	OR NOT EXISTS (SELECT 1 FROM people p WHERE p.email = b.owner AND p.state = 'active')
);
CREATE TRIGGER hosted_bot_readers_ended AFTER UPDATE OF connected ON bots
WHEN old.connected = 1 AND new.connected = 0 BEGIN
	INSERT OR IGNORE INTO hosted_bot_readers (bot, person)
	SELECT DISTINCT c.bot, c.owner FROM code_sessions c JOIN hosted_bots h ON h.bot = c.bot
	WHERE c.bot = new.id AND c.owner <> new.owner AND (
		h.shared = 1
		OR EXISTS (SELECT 1 FROM hosted_bot_people l WHERE l.bot = h.bot AND l.person = c.owner)
	);
END;
-- before, as what a person shares is cleared in the write that says they left
CREATE TRIGGER hosted_bot_readers_person_left BEFORE UPDATE OF state ON people
WHEN old.state = 'active' AND new.state != 'active' BEGIN
	INSERT OR IGNORE INTO hosted_bot_readers (bot, person)
	SELECT DISTINCT c.bot, c.owner FROM code_sessions c
	JOIN hosted_bots h ON h.bot = c.bot JOIN bots b ON b.id = h.bot
	WHERE b.owner = old.email AND b.connected = 1 AND c.owner <> b.owner AND (
		h.shared = 1
		OR EXISTS (SELECT 1 FROM hosted_bot_people l WHERE l.bot = h.bot AND l.person = c.owner)
	);
END;
CREATE TRIGGER hosted_bot_readers_back AFTER UPDATE OF connected ON bots
WHEN old.connected = 0 AND new.connected = 1 BEGIN
	DELETE FROM hosted_bot_readers WHERE bot = new.id;
END;
`,
	// a bot shared now asks again for what its person let it do unasked on their computer: HostedBots.ts
	// does so as one is shared from here on. A quote in a folder's name is escaped, so only the rule matches
	`
UPDATE bot_programs SET tools = '[]', found = NULL,
	why = 'You confirmed its tools before this bot was shared, and others could change what the bot is told since. Check it, and tick the ones it may have.'
WHERE removed_at IS NULL AND tools <> '[]' AND bot IN (
	SELECT bot FROM hosted_bots WHERE shared = 1 UNION SELECT bot FROM hosted_bot_people
);
UPDATE hosted_bots SET behind = 1, machine_folders = replace(machine_folders, '"writes":"always"', '"writes":"each"')
WHERE instr(machine_folders, '"writes":"always"') > 0
	AND (shared = 1 OR bot IN (SELECT bot FROM hosted_bot_people));
`,
	// a copy has files of its own with the first's bytes (Files.ts, carry): the bytes go, and their copy
	// in the second bucket is let go of, with the last file that has them
	`
CREATE TABLE files_new (
	id TEXT PRIMARY KEY,
	blob TEXT NOT NULL,
	name TEXT NOT NULL,
	kind TEXT NOT NULL,
	size INTEGER NOT NULL,
	digest TEXT NOT NULL,
	uploader TEXT NOT NULL,
	uploaded_at INTEGER NOT NULL,
	home_type TEXT,
	home TEXT,
	archived INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	uploaded_for TEXT
);
INSERT INTO files_new (id, blob, name, kind, size, digest, uploader, uploaded_at, home_type, home, archived, created_at, updated_at, uploaded_for)
	SELECT id, blob, name, kind, size, digest, uploader, uploaded_at, home_type, home, archived, created_at, updated_at, uploaded_for FROM files;
DROP TABLE files;
ALTER TABLE files_new RENAME TO files;
CREATE INDEX files_home ON files (home_type, home, uploaded_at);
CREATE INDEX files_unattached ON files (uploaded_at) WHERE home IS NULL;
CREATE INDEX files_blob ON files (blob);
CREATE TRIGGER files_removed AFTER DELETE ON files
WHEN NOT EXISTS (SELECT 1 FROM files WHERE blob = old.blob) BEGIN
	INSERT OR IGNORE INTO blobs_gone (blob) VALUES (old.blob);
	UPDATE blob_copies SET state = 'gone', due = NULL WHERE blob = old.blob;
END;
CREATE TRIGGER files_kept AFTER INSERT ON files
WHEN new.home IS NOT NULL AND NOT EXISTS (SELECT 1 FROM files WHERE blob = new.blob AND id <> new.id) BEGIN
	INSERT OR REPLACE INTO blob_copies (blob, state, due) VALUES (new.blob, 'new', 0);
END;
CREATE TRIGGER files_attached AFTER UPDATE OF home ON files WHEN old.home IS NULL AND new.home IS NOT NULL BEGIN
	INSERT OR REPLACE INTO blob_copies (blob, state, due) VALUES (new.blob, 'new', new.updated_at + 60000);
END;
`,
	// undoing "Granted an approval ahead" once put the grant away and left it active, so its bot went on
	// using it: each still put away is revoked, with the line the board writes when it revokes one
	`
INSERT INTO changes (key, type, record, field, was, now, by, kind, on_behalf, door, at, undoes, outside)
SELECT 'standing:' || id || ':undone', 'standing', id, 'state', '"active"', '"revoked"',
	'standing', 'system', NULL, 'system', unixepoch() * 1000, NULL, 0
FROM standing_approvals WHERE archived = 1 AND state = 'active' ORDER BY created_at, id;
UPDATE standing_approvals SET state = 'revoked',
	updated_at = (SELECT at FROM changes WHERE key = 'standing:' || standing_approvals.id || ':undone')
WHERE archived = 1 AND state = 'active';
`,
	// a request with no price stops a bot that has a monthly limit, as the agent service says (BotBudgets.ts)
	`
ALTER TABLE bot_budgets ADD COLUMN unpriced INTEGER NOT NULL DEFAULT 0;
`,
	// what kira asked a model for a session is kept a day at a time (UTC), so a month counts its own alone.
	// What was added up before stays on the day it was last asked: which day each part was of is not known
	`
CREATE TABLE side_costs_before AS SELECT * FROM side_costs;
DROP TABLE side_costs;
CREATE TABLE side_costs (
	session TEXT NOT NULL,
	purpose TEXT NOT NULL,
	day INTEGER NOT NULL,
	micros INTEGER,
	unpriced INTEGER NOT NULL DEFAULT 0,
	at INTEGER NOT NULL,
	PRIMARY KEY (session, purpose, day)
) STRICT;
INSERT INTO side_costs (session, purpose, day, micros, unpriced, at)
	SELECT session, purpose, at / 86400000, micros, unpriced, at FROM side_costs_before;
DROP TABLE side_costs_before;
`,
	// up to which change of its bot's notes (bot_note_history.seq) a conversation has been told (BotRecall.ts)
	`
CREATE TABLE bot_note_tells (session TEXT PRIMARY KEY, seq INTEGER NOT NULL) STRICT;
`,
	// what an ask says to its person alone, beside what everybody may read (SessionEvents.ts). It goes when
	// the ask is over: with the session, or with the machine its agent ran on
	`
ALTER TABLE session_events ADD COLUMN whole TEXT;
CREATE INDEX session_events_whole ON session_events (session) WHERE whole IS NOT NULL;
CREATE TRIGGER asks_over_with_session AFTER UPDATE OF state, archived, machine ON code_sessions
WHEN new.state = 'ended' OR new.archived = 1 OR new.machine IS NOT old.machine BEGIN
	UPDATE session_events SET whole = NULL WHERE session = new.id AND whole IS NOT NULL;
END;
CREATE TRIGGER asks_over_with_machine AFTER UPDATE OF revoked_at ON machines
WHEN new.revoked_at IS NOT NULL BEGIN
	UPDATE session_events SET whole = NULL
	WHERE whole IS NOT NULL AND session IN (SELECT id FROM code_sessions WHERE machine = new.id);
END;
`,
	// when what a session's turns cost is to be read again (CostClock.ts)
	`
ALTER TABLE code_sessions ADD COLUMN costs_due INTEGER;
CREATE INDEX code_sessions_costs_due ON code_sessions (costs_due) WHERE costs_due IS NOT NULL;
`,
	// how much less than its limit the agent service was told for a bot: what its pictures cost this month
	`
ALTER TABLE bot_budgets ADD COLUMN less INTEGER NOT NULL DEFAULT 0;
`,
	// whether a chat with a bot works with its person's own things: their notes, earlier chats, kept files
	// and apps, on the bot's own key (HostedBots.ts). 0 unless the write that makes the chat says so: one
	// that somebody else's words woke is bare, on a key of its own, in hosted_bot_keys under the bot's
	// person. A chat that began before this has the person's things and says so; one not begun is bare where
	// a message or an issue woke it. The bare key does not go as the bot is unshared: it is no teammate's
	`
ALTER TABLE code_sessions ADD COLUMN personal INTEGER NOT NULL DEFAULT 0;
UPDATE code_sessions SET personal = 1
WHERE bot IS NOT NULL AND owner = (SELECT b.owner FROM bots b WHERE b.id = code_sessions.bot)
	AND (checkfu IS NOT NULL OR starting IS NOT NULL OR (named_at IS NULL AND issue IS NULL));
INSERT OR IGNORE INTO hosted_bot_keys (bot, person, created_at)
SELECT s.bot, s.owner, MIN(s.created_at) FROM code_sessions s
JOIN hosted_bots h ON h.bot = s.bot JOIN bots b ON b.id = s.bot AND b.connected = 1
WHERE s.personal = 0 AND s.checkfu IS NULL AND s.failure IS NULL GROUP BY s.bot, s.owner;
DROP TRIGGER hosted_bot_keys_unshared;
CREATE TRIGGER hosted_bot_keys_unshared AFTER UPDATE OF shared ON hosted_bots
WHEN new.shared = 0 BEGIN
	UPDATE hosted_bot_keys SET key_digest = NULL, failure = NULL
	WHERE bot = old.bot AND person NOT IN (SELECT person FROM hosted_bot_people WHERE bot = old.bot)
		AND person <> (SELECT owner FROM bots WHERE id = old.bot);
END;
`,
	// when a bot, a key or a conversation last could not be begun for the agent service's being away, which
	// is all its failure is then; since when the service has said nothing of a session, and when it last
	// spoke again after a while of that (HostAway.ts)
	`
ALTER TABLE hosted_bots ADD COLUMN away_at INTEGER;
ALTER TABLE hosted_bot_keys ADD COLUMN away_at INTEGER;
ALTER TABLE code_sessions ADD COLUMN away_at INTEGER;
CREATE INDEX code_sessions_away ON code_sessions (away_at) WHERE away_at IS NOT NULL;
CREATE TABLE host_silences (session TEXT PRIMARY KEY, since INTEGER, spoke_at INTEGER) STRICT;
`,
	// what a workspace reads often and has a year of: automations' runs in the order they are listed
	// (RunList.ts) and by when they spent, messages by when they were said; and what was spent reads the
	// runs of the period it is asked of, not all there ever were
	`
CREATE INDEX automation_runs_listed ON automation_runs (
	(state = 'ended'), (CASE state WHEN 'ended' THEN -COALESCE(ended_at, created_at) ELSE created_at END), id);
CREATE INDEX automation_runs_spent ON automation_runs (COALESCE(ended_at, started_at, created_at));
CREATE INDEX messages_newest ON messages (created_at, id);
DROP VIEW lake_spend;
CREATE VIEW lake_spend AS
	SELECT kind, purpose, project, automation, bot, person, model, billed, micros / 1000000.0 AS amount, unpriced,
		input AS input_tokens, output AS output_tokens, cached AS cached_tokens, at
	FROM (
		SELECT CASE WHEN run.automation IS NOT NULL THEN 'automation' WHEN session.bot IS NOT NULL THEN 'bot'
				ELSE 'session' END AS kind,
			NULL AS purpose, session.project, run.automation, session.bot,
			COALESCE(run.for_person, CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END) AS person,
			turn.model, turn.billed, turn.micros,
			turn.unpriced, turn.input, turn.output, turn.cached, turn.at
		FROM code_turn_costs AS turn
			LEFT JOIN code_sessions AS session ON session.id = turn.session
			LEFT JOIN bots ON bots.id = session.bot
			LEFT JOIN automation_runs AS run ON run.id = (
				SELECT spend.run FROM automation_run_spends AS spend WHERE spend.session = session.checkfu
				ORDER BY spend.run LIMIT 1
			)
		UNION ALL
		SELECT 'kira', side.purpose, session.project, NULL, session.bot,
			CASE WHEN session.bot IS NULL THEN session.owner ELSE bots.owner END,
			NULL, 'workspace', side.micros, side.unpriced, NULL, NULL, NULL, side.at
		FROM side_costs AS side LEFT JOIN code_sessions AS session ON session.id = side.session
			LEFT JOIN bots ON bots.id = session.bot
		UNION ALL
		SELECT 'automation', NULL, automations.project, run.automation, NULL, run.for_person, NULL, 'workspace',
			NULLIF(most.micros, 0), most.micros = 0, NULL, NULL, NULL,
			COALESCE(run.ended_at, run.started_at, run.created_at)
		FROM automation_runs AS run CROSS JOIN automation_run_spends AS most ON most.run = run.id
			LEFT JOIN automations ON automations.id = run.automation
		WHERE NOT EXISTS (
			SELECT 1 FROM automation_run_spends AS other WHERE other.session = most.session
				AND (other.micros > most.micros OR (other.micros = most.micros AND other.rowid < most.rowid))
		) AND NOT EXISTS (
			SELECT 1 FROM code_sessions AS session JOIN code_turn_costs AS turn ON turn.session = session.id
			WHERE session.checkfu = most.session
		) AND NOT EXISTS (SELECT 1 FROM deleted_costs AS gone WHERE gone.host = most.session AND gone.purpose IS NULL)
		UNION ALL
		SELECT 'bot', 'picture', session.project, NULL, picture.bot, bots.owner, picture.model, 'workspace',
			picture.micros, 0, NULL, NULL, NULL, picture.at
		FROM bot_pictures AS picture LEFT JOIN code_sessions AS session ON session.id = picture.session
			LEFT JOIN bots ON bots.id = picture.bot
		WHERE picture.state <> 'refused'
		UNION ALL
		SELECT kind, purpose, project, automation, NULL, person, model, billed, micros, unpriced, input, output, cached, at
		FROM deleted_costs
	);
`,
	`
-- A coding session deleted for good before its history was erased with it: its lines hold nothing
-- now, as an erased issue's do. The lines stay, with who did what and when. Only a session whose
-- row is gone: a bot's chat is in the same table and is never deleted, so its lines are as they were.
UPDATE changes SET was = NULL, now = NULL
WHERE type = 'code_session' AND (was IS NOT NULL OR now IS NOT NULL)
	AND NOT EXISTS (SELECT 1 FROM code_sessions WHERE code_sessions.id = changes.record);
-- and the words of the comments that went with one: a comment has no row only once its session is gone
UPDATE changes SET was = NULL, now = NULL
WHERE type = 'code_comment' AND (was IS NOT NULL OR now IS NOT NULL)
	AND NOT EXISTS (SELECT 1 FROM code_comments WHERE code_comments.id = changes.record);
`,
	`
-- What a session was called is not kept once it is deleted for good: a machine forgets it by its id.
ALTER TABLE code_forgets DROP COLUMN title;
`,
	`
CREATE INDEX doc_versions_newest ON doc_versions (doc, at DESC, digest);
`,
	`
ALTER TABLE bot_note_history ADD COLUMN was_until TEXT;
`,
	// Local days and rolling periods can split a UTC day. Earlier totals have only their last recorded time.
	`
CREATE TABLE side_costs_daily AS SELECT session, purpose, micros, unpriced, at FROM side_costs;
DROP TABLE side_costs;
CREATE TABLE side_costs (
	session TEXT NOT NULL,
	purpose TEXT NOT NULL,
	micros INTEGER,
	unpriced INTEGER NOT NULL DEFAULT 0,
	at INTEGER NOT NULL
) STRICT;
INSERT INTO side_costs (session, purpose, micros, unpriced, at)
	SELECT session, purpose, micros, unpriced, at FROM side_costs_daily;
DROP TABLE side_costs_daily;
CREATE INDEX side_costs_session ON side_costs (session, at);
`,
	// Keep the stored milestone for undo, but count it only while it belongs to this issue's project.
	`
DROP VIEW lake_issues;
CREATE VIEW lake_issues AS
	SELECT id, status, priority, assignee, project,
		(SELECT milestones.id FROM milestones WHERE milestones.id = issues.milestone
			AND milestones.archived = 0 AND milestones.project IS issues.project) AS milestone,
		(SELECT cycles.id FROM cycles WHERE cycles.id = issues.cycle AND cycles.archived = 0) AS cycle,
		estimate, created_at, updated_at,
		unixepoch(substr(due, 1, 4) || '-' || substr(due, 5, 2) || '-' || substr(due, 7, 2)) * 1000 AS due,
		CASE WHEN status = 'done' THEN (
			SELECT line.at FROM changes AS line
			WHERE line.type = 'issue' AND line.record = issues.id AND line.door != 'import'
				AND ((line.field = 'status' AND line.now = '"done"')
					OR (line.field = 'created' AND json_extract(line.now, '$.status') = 'done'))
			ORDER BY line.seq DESC LIMIT 1
		) END AS finished_at
	FROM issues WHERE archived = 0;
`,
	// A backup may name an attachment before the second bucket has its bytes. Protect outstanding
	// copies from before the upgrade too, since any of them may already be in a backup.
	`
CREATE TABLE backup_files_waiting (
	blob TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	size INTEGER NOT NULL,
	digest TEXT NOT NULL
) STRICT;
INSERT OR IGNORE INTO backup_files_waiting (blob, kind, size, digest)
	SELECT f.blob, f.kind, f.size, f.digest FROM files f
	JOIN blob_copies c ON c.blob = f.blob WHERE c.due IS NOT NULL;
DROP TRIGGER files_removed;
CREATE TRIGGER files_removed AFTER DELETE ON files
WHEN NOT EXISTS (SELECT 1 FROM files WHERE blob = old.blob) BEGIN
	INSERT OR IGNORE INTO blobs_gone (blob) VALUES (old.blob);
	UPDATE blob_copies SET state = 'gone',
		due = CASE WHEN EXISTS (SELECT 1 FROM backup_files_waiting WHERE blob = old.blob) THEN due END
	WHERE blob = old.blob;
END;
`,
	// A restore checks the attachments it seeded, even if the workspace changes before the alarm.
	`
CREATE TABLE restore_files (
	id TEXT PRIMARY KEY,
	blob TEXT NOT NULL,
	name TEXT NOT NULL
) STRICT;
CREATE INDEX restore_files_blob ON restore_files (blob);
`,
	// A session stopped at its plan's limit goes on by itself once `not_before` is past: one row of what
	// waits, which its person asked for. Put away or over, it goes on no more, whoever brought that about.
	`
ALTER TABLE code_waiting ADD COLUMN not_before INTEGER;
CREATE UNIQUE INDEX code_waiting_resume ON code_waiting (session) WHERE not_before IS NOT NULL;
CREATE TRIGGER code_waiting_resume_over AFTER UPDATE OF state, archived, end_asked_at ON code_sessions
WHEN new.state = 'ended' OR new.archived = 1 OR new.end_asked_at IS NOT NULL BEGIN
	DELETE FROM code_waiting WHERE session = new.id AND not_before IS NOT NULL;
END;
`,
]
