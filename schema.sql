CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  margy_uid TEXT UNIQUE,
  handle TEXT DEFAULT '',
  nickname TEXT DEFAULT '',
  avatar TEXT DEFAULT '',
  badges_json TEXT DEFAULT '[]',
  frame_json TEXT DEFAULT '{}',
  font_json TEXT DEFAULT '{}',
  coins INTEGER DEFAULT 0,
  coins_at INTEGER DEFAULT 0,
  access_token TEXT DEFAULT '',
  scope TEXT DEFAULT '',
  client_seed TEXT DEFAULT '',
  nonce INTEGER DEFAULT 0,
  mock INTEGER DEFAULT 0,
  self_exclude_until INTEGER DEFAULT 0,
  demo_mode INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS wallets (
  user_id TEXT PRIMARY KEY,
  chips INTEGER DEFAULT 0,
  demo_chips INTEGER DEFAULT 0,
  bonus_chips INTEGER DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  game TEXT NOT NULL,
  bet INTEGER NOT NULL,
  status TEXT NOT NULL,
  state_json TEXT DEFAULT '{}',
  result_json TEXT DEFAULT '{}',
  payout INTEGER DEFAULT 0,
  multiplier REAL DEFAULT 0,
  max_payout INTEGER DEFAULT 0,
  server_seed TEXT DEFAULT '',
  server_seed_hash TEXT DEFAULT '',
  client_seed TEXT DEFAULT '',
  nonce INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  settled_at INTEGER DEFAULT 0,
  idem TEXT UNIQUE,
  demo INTEGER DEFAULT 0,
  bonus_used INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS rounds_user ON rounds(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS rounds_status ON rounds(status, game);
CREATE INDEX IF NOT EXISTS rounds_created ON rounds(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS rounds_one_running ON rounds(user_id, game) WHERE status = 'running' AND game IN ('crash', 'mines');

CREATE TABLE IF NOT EXISTS deposits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  coins INTEGER NOT NULL,
  status TEXT NOT NULL,
  margy_ref TEXT DEFAULT '',
  idem TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deposits_user ON deposits(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS deposits_status_created ON deposits(status, created_at);

CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  chips INTEGER NOT NULL,
  fee INTEGER NOT NULL,
  coins INTEGER NOT NULL,
  status TEXT NOT NULL,
  margy_ref TEXT DEFAULT '',
  error TEXT DEFAULT '',
  idem TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  paid_at INTEGER DEFAULT 0,
  claimed_at INTEGER DEFAULT 0,
  grant_state TEXT DEFAULT '',
  grant_attempts INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS withdrawals_queue ON withdrawals(status, created_at);

CREATE TABLE IF NOT EXISTS counters (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  exposure_reserved INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO counters (id, exposure_reserved) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  delta INTEGER NOT NULL,
  ref TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  idem TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS app (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  budget_local INTEGER DEFAULT 0,
  budget_cached INTEGER DEFAULT 0,
  budget_at INTEGER DEFAULT 0,
  paused INTEGER DEFAULT 0,
  pause_text TEXT DEFAULT '',
  reserve_pct INTEGER DEFAULT 50
);
INSERT OR IGNORE INTO app (id, budget_local) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS rate_hits (
  bucket_key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_hits_reset ON rate_hits(reset_at);

CREATE TABLE IF NOT EXISTS admin_actions (
  id TEXT PRIMARY KEY,
  actor_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_actions_at ON admin_actions(created_at);

CREATE TABLE IF NOT EXISTS limits (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  wagered INTEGER DEFAULT 0,
  won INTEGER DEFAULT 0,
  lost INTEGER DEFAULT 0,
  limit_extra INTEGER DEFAULT 0,
  limit_steps INTEGER DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE INDEX IF NOT EXISTS limits_day ON limits(day, wagered);
CREATE INDEX IF NOT EXISTS users_last_seen ON users(last_seen DESC);

CREATE TABLE IF NOT EXISTS auth_tickets (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  code_hash TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_auth_tickets_exp ON auth_tickets(expires_at);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  browser_hash TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_at ON oauth_states(created_at);

CREATE TABLE IF NOT EXISTS promo_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER DEFAULT 0,
  expires_at INTEGER NOT NULL,
  active INTEGER DEFAULT 1,
  created_by TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promos_exp ON promo_codes(expires_at);

CREATE TABLE IF NOT EXISTS promo_redemptions (
  promo_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (promo_id, user_id)
);

CREATE TABLE IF NOT EXISTS pvp_matches (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  bet INTEGER NOT NULL,
  rake_bps INTEGER NOT NULL DEFAULT 500,
  creator_id TEXT NOT NULL,
  joiner_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  state_json TEXT NOT NULL DEFAULT '{}',
  server_seed TEXT DEFAULT '',
  server_seed_hash TEXT DEFAULT '',
  winner_id TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pvp_open ON pvp_matches(status, game, created_at);
CREATE INDEX IF NOT EXISTS idx_pvp_creator ON pvp_matches(creator_id, status);

CREATE TABLE IF NOT EXISTS pvp_queue (
  user_id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  bet INTEGER NOT NULL,
  choice TEXT DEFAULT 'heads',
  created_at INTEGER NOT NULL,
  heartbeat_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pvp_queue ON pvp_queue(game, bet, created_at);

CREATE INDEX IF NOT EXISTS withdrawals_user_created ON withdrawals(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pvp_joiner ON pvp_matches(joiner_id, status);

-- Challenge mode: chess against the mascot
CREATE TABLE IF NOT EXISTS chess_games (user_id TEXT PRIMARY KEY, id TEXT NOT NULL, level TEXT NOT NULL, fen TEXT NOT NULL, positions_json TEXT NOT NULL DEFAULT '[]', moves_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS chess_rewards (user_id TEXT PRIMARY KEY, badge_at INTEGER NOT NULL DEFAULT 0, prize_status TEXT NOT NULL DEFAULT '', prize_at INTEGER NOT NULL DEFAULT 0, prize_game TEXT NOT NULL DEFAULT '[]', badge_status TEXT NOT NULL DEFAULT '', badge_asked_at INTEGER NOT NULL DEFAULT 0, badge_game TEXT NOT NULL DEFAULT '[]');

-- Hidden quest
CREATE TABLE IF NOT EXISTS cicada_progress (user_id TEXT PRIMARY KEY, stage INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL DEFAULT 0, solved_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cicada_winner (id INTEGER PRIMARY KEY CHECK (id = 1), user_id TEXT NOT NULL, at INTEGER NOT NULL);

-- Chat
CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'text', text TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id, id);
CREATE TABLE IF NOT EXISTS chat_reactions (message_id INTEGER NOT NULL, user_id TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id, emoji));
CREATE TABLE IF NOT EXISTS chat_users (user_id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL DEFAULT 0, muted_until INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS chat_pin (id INTEGER PRIMARY KEY CHECK (id = 1), message_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chat_rains (id TEXT PRIMARY KEY, share INTEGER NOT NULL, slots INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chat_rain_claims (rain_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (rain_id, user_id));

CREATE TABLE IF NOT EXISTS holiday_badges (user_id TEXT PRIMARY KEY, at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS rounds_settled ON rounds(settled_at DESC) WHERE status = 'settled';
