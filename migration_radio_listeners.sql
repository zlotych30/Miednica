-- Mennica Radio: aktywne słuchacze. Klient wysyła heartbeat co 15 sekund.
CREATE TABLE IF NOT EXISTS radio_listeners (
  client_id TEXT PRIMARY KEY,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_radio_listeners_last_seen ON radio_listeners(last_seen);
