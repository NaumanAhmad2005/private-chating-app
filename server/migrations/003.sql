-- Existing rows stay public. Keep the old table name for in-place upgrades.
ALTER TABLE public_rooms ADD COLUMN IF NOT EXISTS invite_digest text;
CREATE UNIQUE INDEX IF NOT EXISTS room_invite ON public_rooms(invite_digest) WHERE invite_digest IS NOT NULL;
-- Sharing a name with a private room must never reveal its existence.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_index WHERE indexrelid='unique_room_name'::regclass AND indpred IS NULL) THEN
    DROP INDEX unique_room_name;
    CREATE UNIQUE INDEX unique_room_name ON public_rooms(lower(name)) WHERE invite_digest IS NULL;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS room_members (
  room text REFERENCES public_rooms ON DELETE CASCADE,
  member uuid REFERENCES members ON DELETE CASCADE,
  PRIMARY KEY(room,member)
);
