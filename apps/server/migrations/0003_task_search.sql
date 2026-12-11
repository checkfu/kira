-- What search reads: each task's key and title, indexed by every three
-- letters in a row, so a word is found anywhere in a title without reading
-- every title. Its rowid is the task's number. The card write keeps it.
CREATE VIRTUAL TABLE IF NOT EXISTS task_search USING fts5(words, tokenize='trigram');
