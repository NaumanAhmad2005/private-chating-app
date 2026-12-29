-- Keep old channel data isolated. User rooms use a separate ID namespace from DMs.
CREATE TABLE IF NOT EXISTS public_rooms (
 id text PRIMARY KEY DEFAULT ('r:' || gen_random_uuid()::text),
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
 creator uuid REFERENCES members ON DELETE SET NULL,
 created timestamptz NOT NULL DEFAULT now(),
 expires timestamptz NOT NULL DEFAULT now()+interval '24 hours'
);
CREATE UNIQUE INDEX IF NOT EXISTS unique_room_name ON public_rooms(lower(name));
CREATE INDEX IF NOT EXISTS room_expiry ON public_rooms(expires);
