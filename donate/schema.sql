CREATE TABLE IF NOT EXISTS members(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE,
  owner INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
-- Times are in milliseconds. test is 1 for Midtrans sandbox payments, which never mix with real ones.
CREATE TABLE IF NOT EXISTS donations(
  id TEXT PRIMARY KEY, member INTEGER NOT NULL REFERENCES members(id), amount INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','paid','failed','refunded')),
  created INTEGER NOT NULL, paid INTEGER, url TEXT, test INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS by_member ON donations(member,created);
-- The owner claims this row once with the OWNER_KEY secret, then adds everyone else.
INSERT OR IGNORE INTO members(id,name,owner) VALUES(1,'Owner',1);
