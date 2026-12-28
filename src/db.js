import { q, nowSec } from "./core.js";

const schemaReady = new Set();

export async function ensureSchema(env) {
  if (!env || !env.DB || schemaReady.has(env.DB)) return;
  const statements = [
    "ALTER TABLE users ADD COLUMN badges_json TEXT DEFAULT '[]'",
    "ALTER TABLE users ADD COLUMN frame_json TEXT DEFAULT '{}'",
    "ALTER TABLE users ADD COLUMN font_json TEXT DEFAULT '{}'",
    "ALTER TABLE app ADD COLUMN paused INTEGER DEFAULT 0",
    "ALTER TABLE app ADD COLUMN pause_text TEXT DEFAULT ''",
    "ALTER TABLE app ADD COLUMN reserve_pct INTEGER DEFAULT 50",
    "ALTER TABLE withdrawals ADD COLUMN claimed_at INTEGER DEFAULT 0",
    "ALTER TABLE withdrawals ADD COLUMN grant_state TEXT DEFAULT ''",
    "ALTER TABLE withdrawals ADD COLUMN grant_attempts INTEGER DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS counters (id INTEGER PRIMARY KEY CHECK (id = 1), exposure_reserved INTEGER NOT NULL DEFAULT 0)",
    "INSERT OR IGNORE INTO counters (id, exposure_reserved) SELECT 1, COALESCE(SUM(max_payout), 0) FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)",
    "CREATE TABLE IF NOT EXISTS admin_actions (id TEXT PRIMARY KEY, actor_uid TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS rate_hits (bucket_key TEXT PRIMARY KEY, hits INTEGER NOT NULL DEFAULT 0, reset_at INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_rate_hits_reset ON rate_hits(reset_at)",
    "CREATE INDEX IF NOT EXISTS idx_admin_actions_at ON admin_actions(created_at)",
    "CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at)",
    "CREATE INDEX IF NOT EXISTS limits_day ON limits(day, wagered)",
    "CREATE INDEX IF NOT EXISTS rounds_created ON rounds(created_at DESC)",
    "CREATE INDEX IF NOT EXISTS rounds_settled ON rounds(settled_at DESC) WHERE status = 'settled'",
    "CREATE INDEX IF NOT EXISTS deposits_status_created ON deposits(status, created_at)",
    "CREATE INDEX IF NOT EXISTS users_last_seen ON users(last_seen DESC)",
    "ALTER TABLE users ADD COLUMN demo_mode INTEGER DEFAULT 0",
    "ALTER TABLE wallets ADD COLUMN demo_chips INTEGER DEFAULT 0",
    "ALTER TABLE rounds ADD COLUMN demo INTEGER DEFAULT 0",
    "ALTER TABLE wallets ADD COLUMN bonus_chips INTEGER DEFAULT 0",
    "ALTER TABLE rounds ADD COLUMN bonus_used INTEGER DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS promo_codes (id TEXT PRIMARY KEY, code_hash TEXT UNIQUE NOT NULL, type TEXT NOT NULL, amount INTEGER NOT NULL, max_uses INTEGER NOT NULL DEFAULT 1, used_count INTEGER DEFAULT 0, expires_at INTEGER NOT NULL, active INTEGER DEFAULT 1, created_by TEXT DEFAULT '', created_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS promo_redemptions (promo_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (promo_id, user_id))",
    // Backfill: every past promo credit left a ledger row with idem 'promo:<promoId36>:<userId36>'.
    "INSERT OR IGNORE INTO promo_redemptions (promo_id, user_id, created_at) SELECT substr(idem, 7, 36), substr(idem, -36), created_at FROM ledger WHERE kind = 'promo' AND idem LIKE 'promo:%' AND length(idem) = 79",
    "CREATE TABLE IF NOT EXISTS pvp_matches (id TEXT PRIMARY KEY, game TEXT NOT NULL, bet INTEGER NOT NULL, rake_bps INTEGER NOT NULL DEFAULT 500, creator_id TEXT NOT NULL, joiner_id TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'open', state_json TEXT NOT NULL DEFAULT '{}', server_seed TEXT DEFAULT '', server_seed_hash TEXT DEFAULT '', winner_id TEXT DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL DEFAULT 0, finished_at INTEGER DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_open ON pvp_matches(status, game, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_creator ON pvp_matches(creator_id, status)",
    "CREATE TABLE IF NOT EXISTS pvp_queue (user_id TEXT PRIMARY KEY, game TEXT NOT NULL, bet INTEGER NOT NULL, choice TEXT DEFAULT 'heads', created_at INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_queue ON pvp_queue(game, bet, created_at)",
    "ALTER TABLE pvp_matches ADD COLUMN version INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE pvp_queue ADD COLUMN heartbeat_at INTEGER NOT NULL DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS oauth_states (state_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL)",
    "ALTER TABLE oauth_states ADD COLUMN browser_hash TEXT DEFAULT ''",
    "CREATE TABLE IF NOT EXISTS auth_tickets (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, code_hash TEXT DEFAULT '')",
    "ALTER TABLE auth_tickets ADD COLUMN code_hash TEXT DEFAULT ''",
    "CREATE INDEX IF NOT EXISTS idx_auth_tickets_exp ON auth_tickets(expires_at)",
    "CREATE INDEX IF NOT EXISTS withdrawals_user_created ON withdrawals(user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_pvp_joiner ON pvp_matches(joiner_id, status)",
    "ALTER TABLE limits ADD COLUMN limit_extra INTEGER DEFAULT 0",
    "ALTER TABLE limits ADD COLUMN limit_steps INTEGER DEFAULT 0",
    "CREATE TABLE IF NOT EXISTS cicada_progress (user_id TEXT PRIMARY KEY, stage INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL DEFAULT 0, solved_at INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE IF NOT EXISTS cicada_winner (id INTEGER PRIMARY KEY CHECK (id = 1), user_id TEXT NOT NULL, at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS holiday_badges (user_id TEXT PRIMARY KEY, at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS chat_rains (id TEXT PRIMARY KEY, share INTEGER NOT NULL, slots INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS chat_rain_claims (rain_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (rain_id, user_id))",
    "CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'text', text TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)",
    "CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id, id)",
    "CREATE TABLE IF NOT EXISTS chat_reactions (message_id INTEGER NOT NULL, user_id TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id, emoji))",
    "CREATE TABLE IF NOT EXISTS chat_users (user_id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL DEFAULT 0, muted_until INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE IF NOT EXISTS chat_pin (id INTEGER PRIMARY KEY CHECK (id = 1), message_id INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS chess_games (user_id TEXT PRIMARY KEY, id TEXT NOT NULL, level TEXT NOT NULL, fen TEXT NOT NULL, positions_json TEXT NOT NULL DEFAULT '[]', moves_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 0)",
    "CREATE TABLE IF NOT EXISTS chess_rewards (user_id TEXT PRIMARY KEY, badge_at INTEGER NOT NULL DEFAULT 0, prize_status TEXT NOT NULL DEFAULT '', prize_at INTEGER NOT NULL DEFAULT 0, prize_game TEXT NOT NULL DEFAULT '[]', badge_status TEXT NOT NULL DEFAULT '', badge_asked_at INTEGER NOT NULL DEFAULT 0, badge_game TEXT NOT NULL DEFAULT '[]')",
    "ALTER TABLE chess_rewards ADD COLUMN badge_status TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE chess_rewards ADD COLUMN badge_asked_at INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE chess_rewards ADD COLUMN badge_game TEXT NOT NULL DEFAULT '[]'",
  ];
  let criticalOk = true;
  for (const sql of statements) {
    try {
      await q.run(env.DB, sql);
    } catch (error) {
      const critical = sql.includes("demo_mode") || sql.includes("demo_chips") || sql.includes("ADD COLUMN demo");
      if (critical && !String(error.message || error).toLowerCase().includes("duplicate")) criticalOk = false;
    }
  }
  if (criticalOk) schemaReady.add(env.DB);
}
