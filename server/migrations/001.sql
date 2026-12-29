CREATE TABLE IF NOT EXISTS vouchers (
  digest text PRIMARY KEY, institute text NOT NULL, moderator boolean NOT NULL DEFAULT false,
  expires timestamptz NOT NULL DEFAULT now()+interval '1 hour'
);
CREATE TABLE IF NOT EXISTS members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), digest text UNIQUE NOT NULL,
  alias text UNIQUE NOT NULL, institute text NOT NULL, moderator boolean NOT NULL,
  pub text NOT NULL, expires timestamptz NOT NULL DEFAULT now()+interval '24 hours',
  present_until timestamptz, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_expiry ON members(expires);
CREATE TABLE IF NOT EXISTS dialogs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), a uuid NOT NULL REFERENCES members, b uuid NOT NULL REFERENCES members,
  expires timestamptz NOT NULL, UNIQUE(a,b), CHECK(a<b)
);
CREATE INDEX IF NOT EXISTS dialog_b ON dialogs(b);
CREATE TABLE IF NOT EXISTS blocks (
  actor uuid REFERENCES members ON DELETE CASCADE, target uuid REFERENCES members ON DELETE CASCADE,
  PRIMARY KEY(actor,target)
);
CREATE INDEX IF NOT EXISTS block_target ON blocks(target);
CREATE TABLE IF NOT EXISTS messages (
  id serial PRIMARY KEY, room text NOT NULL, sender uuid NOT NULL REFERENCES members,
  nonce uuid NOT NULL, body text NOT NULL, reply int REFERENCES messages ON DELETE SET NULL,
  sent timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL,
  UNIQUE(sender,nonce)
);
CREATE INDEX IF NOT EXISTS history ON messages(room,id DESC);
CREATE INDEX IF NOT EXISTS message_expiry ON messages(expires);
CREATE INDEX IF NOT EXISTS replies ON messages(reply);
CREATE TABLE IF NOT EXISTS reads (
  member uuid REFERENCES members ON DELETE CASCADE, room text, cursor int NOT NULL,
  PRIMARY KEY(member,room)
);
CREATE TABLE IF NOT EXISTS files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner uuid NOT NULL REFERENCES members,
  room text NOT NULL, name text NOT NULL, bytes int NOT NULL, mime text,
  message int REFERENCES messages ON DELETE SET NULL, expires timestamptz NOT NULL DEFAULT now()+interval '1 hour'
);
CREATE INDEX IF NOT EXISTS file_message ON files(message);
CREATE INDEX IF NOT EXISTS file_owner ON files(owner);
CREATE INDEX IF NOT EXISTS file_expiry ON files(expires);
CREATE TABLE IF NOT EXISTS reports (
  message int REFERENCES messages ON DELETE CASCADE, actor uuid REFERENCES members,
  reason text NOT NULL, PRIMARY KEY(message,actor)
);
CREATE TABLE IF NOT EXISTS limits (
  bucket text PRIMARY KEY, hits int NOT NULL, expires timestamptz NOT NULL
);
