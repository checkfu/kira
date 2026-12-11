-- A record's texts erased are erased from search too.
CREATE TRIGGER IF NOT EXISTS task_search_erased AFTER DELETE ON text BEGIN
	DELETE FROM task_search WHERE rowid = (SELECT number FROM task_cards WHERE id = old.record);
END;
