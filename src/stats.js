import { q, nowSec } from "./core.js";

const WEEK = 7 * 86400;

// What the player staked and got back over the last 7 days, per game.
// Demo and real chips are never mixed: the current mode decides which.
export async function handleStats(env, user) {
  const demo = user.demo_mode ? 1 : 0;
  const rows = (await q.all(
    env.DB,
    "SELECT game, COUNT(*) AS rounds, SUM(bet) AS bet, SUM(payout) AS payout FROM rounds " +
      "WHERE user_id = ? AND COALESCE(demo, 0) = ? AND status = 'settled' AND created_at >= ? GROUP BY game ORDER BY SUM(bet) DESC",
    user.id,
    demo,
    nowSec() - WEEK
  )).results || [];
  const games = rows.map((r) => ({ game: r.game, rounds: r.rounds, bet: r.bet || 0, payout: r.payout || 0 }));
  const total = games.reduce(
    (t, g) => ({ rounds: t.rounds + g.rounds, bet: t.bet + g.bet, payout: t.payout + g.payout }),
    { rounds: 0, bet: 0, payout: 0 }
  );
  return { ok: true, demo: !!demo, total, games };
}
