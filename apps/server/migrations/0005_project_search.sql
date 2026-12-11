-- What a project is found by: its name, trimmed and lowercased, written with
-- its card from the text the kit opened. Lists read names through the kit,
-- not by joining the text table.
CREATE TABLE IF NOT EXISTS project_search (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS project_search_name ON project_search (name);

-- Projects written before this table: their names, from the texts they hold.
INSERT OR IGNORE INTO project_search (id, name)
SELECT id, lower(trim(COALESCE((SELECT json_extract(body, '$') FROM text WHERE text.record = project_cards.id AND 'text.' || text.digest = json_extract(project_cards.card, '$.title.box')), '')))
FROM project_cards;

-- A record's texts erased are erased from search too.
CREATE TRIGGER IF NOT EXISTS project_search_erased AFTER DELETE ON text BEGIN
	DELETE FROM project_search WHERE id = old.record;
END;
