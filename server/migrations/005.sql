-- Legacy files have no scan record. Default to warning before download.
ALTER TABLE files ADD COLUMN IF NOT EXISTS unscanned boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS file_chunks (
  file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  part integer NOT NULL CHECK (part >= 0),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 262144),
  PRIMARY KEY(file_id, part)
);
