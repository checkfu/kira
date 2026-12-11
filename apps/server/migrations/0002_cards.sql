-- The card tables the list projections write. Each row keeps the columns
-- lists filter and sort on, and the whole card as JSON.
--
-- Every statement says IF NOT EXISTS: boards deployed before these files
-- made the same tables from code, and keep them.
CREATE TABLE IF NOT EXISTS task_cards (
	id TEXT PRIMARY KEY,
	number INTEGER NOT NULL,
	status TEXT NOT NULL,
	assignee TEXT,
	project TEXT,
	archived INTEGER NOT NULL,
	seq INTEGER NOT NULL,
	version INTEGER NOT NULL,
	card TEXT NOT NULL,
	pending TEXT
);

-- Every list reads a page in an index's order and counts from an index, so
-- what a read costs follows the page, not how many tasks there are.
--
-- The board's order ranks status and priority with the CASE expressions
-- below. CardDatabase.ts orders by the same expressions, letter for letter:
-- SQLite uses an index on an expression only for that very expression.
-- Migrations.test.ts holds the two together.
CREATE INDEX IF NOT EXISTS task_cards_newest ON task_cards (archived, number DESC);
CREATE INDEX IF NOT EXISTS task_cards_board ON task_cards (archived, (CASE status WHEN 'backlog' THEN 0 WHEN 'todo' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'in_review' THEN 3 WHEN 'done' THEN 4 WHEN 'canceled' THEN 5 WHEN 'duplicate' THEN 6 WHEN 'triage' THEN 7 ELSE 8 END), (CASE json_extract(card, '$.priority') WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 WHEN 'none' THEN 4 ELSE 5 END), number DESC);
CREATE INDEX IF NOT EXISTS task_cards_counts ON task_cards (archived, status);
CREATE INDEX IF NOT EXISTS task_cards_project_newest ON task_cards (project, archived, number DESC);
CREATE INDEX IF NOT EXISTS task_cards_project_board ON task_cards (project, archived, (CASE status WHEN 'backlog' THEN 0 WHEN 'todo' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'in_review' THEN 3 WHEN 'done' THEN 4 WHEN 'canceled' THEN 5 WHEN 'duplicate' THEN 6 WHEN 'triage' THEN 7 ELSE 8 END), (CASE json_extract(card, '$.priority') WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 WHEN 'none' THEN 4 ELSE 5 END), number DESC);
CREATE INDEX IF NOT EXISTS task_cards_project_counts ON task_cards (project, archived, status);
CREATE INDEX IF NOT EXISTS task_cards_assignee_newest ON task_cards (assignee, archived, number DESC);

CREATE TABLE IF NOT EXISTS project_cards (
	id TEXT PRIMARY KEY,
	cursor TEXT NOT NULL,
	archived INTEGER NOT NULL,
	seq INTEGER NOT NULL,
	version INTEGER NOT NULL,
	card TEXT NOT NULL,
	pending TEXT
);
CREATE INDEX IF NOT EXISTS project_cards_cursor ON project_cards (cursor DESC);
