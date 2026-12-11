-- Where sealed texts are kept: titles, descriptions, names. A text is the
-- JSON the vault sealed, named by the record it belongs to and its digest.
CREATE TABLE IF NOT EXISTS text (
	record TEXT NOT NULL,
	digest TEXT NOT NULL,
	body TEXT NOT NULL,
	PRIMARY KEY (record, digest)
);
