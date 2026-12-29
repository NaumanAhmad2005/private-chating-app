-- A deployment salt lets a password act as the room locator without transmitting it.
CREATE TABLE IF NOT EXISTS room_kdf (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 salt uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO room_kdf(singleton) VALUES(true) ON CONFLICT DO NOTHING;
ALTER TABLE public_rooms ADD COLUMN IF NOT EXISTS vault uuid,
 ADD COLUMN IF NOT EXISTS password_box text,
 ADD COLUMN IF NOT EXISTS link_digest text,
 ADD COLUMN IF NOT EXISTS link_box text;
CREATE UNIQUE INDEX IF NOT EXISTS room_vault ON public_rooms(vault);
CREATE UNIQUE INDEX IF NOT EXISTS room_link ON public_rooms(link_digest);
