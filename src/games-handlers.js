import { q, config, nowSec, nowMs, dayKey, json, HttpError, ensureWallet, appRow, fairFor, sanitizeRound } from "./core.js";
import { debitChips, creditChips, checkBet, checkDaily, dailyLimit, reserveExposure, releaseExposure, availableCap, processQueue, statePayload, reserveState } from "./wallet.js";
import { floatStream, sha256Hex, randomHex } from "./fair.js";
import * as G from "./games.js";
import { INSTANT_GAMES, INSTANT_TABLES, LADDER_GAMES, ladderMultiplier, ladderTraps } from "./instant.js";
import { randomId } from "./crypto.js";

export async function crashDeadline(row) {
  let result = {};
  let state = {};
  try {
    result = JSON.parse(row.result_json || "{}");
  } catch {}
  try {
    state = JSON.parse(row.state_json || "{}");
  } catch {}
  const point = Number(result.crashPoint) || 1;
  const startAt = Number(state.startAt) || row.created_at * 1000;
  return { point, startAt, crashAt: startAt + G.crashDuration(point) * 1000 };
}

export async function claimRound(env, roundId) {
  const res = await q.run(
    env.DB,
    "UPDATE rounds SET status = 'settling' WHERE id = ? AND status = 'running'",
    roundId
  );
  return res.meta.changes === 1;
}

export async function finalizeRound(env, round, payout, result, multiplier) {
  const db = env.DB;
  const t = nowSec();
  // Callers claim first (running -> settling); re-read so bet/max_payout/
  // bonus_used reflect later DB writes (e.g. blackjack double) and refuse
  // to settle a round that is no longer ours to settle.
  const fresh = await q.one(db, "SELECT * FROM rounds WHERE id = ?", round.id);
  if (!fresh || fresh.status !== "settling") {
    throw new HttpError("Игра уже завершена", 409);
  }
  const eff = fresh;
  const cap = Math.max(0, Math.floor(eff.max_payout || 0));
  const finalPayout = Math.max(0, Math.min(Math.floor(payout), cap));
  const bet = Math.floor(eff.bet);
  const won = Math.max(0, finalPayout - bet);
  const lost = Math.max(0, bet - finalPayout);
  const bonusUsed = Math.max(0, Math.floor(eff.bonus_used || 0));
  const bonusCredit = !eff.demo && bonusUsed > 0 ? Math.min(bonusUsed, finalPayout) : 0;
  const realCredit = eff.demo ? finalPayout : finalPayout - bonusCredit;
  const walletCol = eff.demo ? "demo_chips" : "chips";
  const batch = [
    db.prepare(
      "UPDATE rounds SET status = 'settled', payout = ?, result_json = ?, multiplier = ?, settled_at = ? WHERE id = ? AND status = 'settling'"
    ).bind(finalPayout, JSON.stringify(result), multiplier || 0, t, eff.id),
    db.prepare(
      `UPDATE wallets SET ${walletCol} = ${walletCol} + ?, bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?`
    ).bind(realCredit, bonusCredit, t, eff.user_id),
  ];
  if (!eff.demo) {
    batch.push(
      db.prepare(
        `INSERT INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(user_id, day) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost`
      ).bind(eff.user_id, dayKey(), won, lost),
      db.prepare(
        "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'game_settle', ?, ?, ?, ?, ?)"
      ).bind(
        randomId(),
        eff.user_id,
        finalPayout - bet,
        eff.id,
        `bonus_used=${bonusUsed},bonus_credit=${bonusCredit},real_credit=${realCredit}`,
        t,
        `game:${eff.id}:settle`
      )
    );
    if (cap > 0) {
      batch.push(
        db.prepare("UPDATE counters SET exposure_reserved = MAX(0, exposure_reserved - ?) WHERE id = 1").bind(cap)
      );
    }
  }
  await db.batch(batch);
  return { ...eff, status: "settled", payout: finalPayout, result_json: JSON.stringify(result), multiplier, settled_at: t };
}

export async function settleStaleCrash(env, userId = "") {
  const sql = userId
    ? "SELECT * FROM rounds WHERE user_id = ? AND game = 'crash' AND status = 'running'"
    : "SELECT * FROM rounds WHERE game = 'crash' AND status = 'running'";
  const rows = (await (userId ? q.all(env.DB, sql, userId) : q.all(env.DB, sql))).results || [];
  for (const row of rows) {
    let stored = {};
    try { stored = JSON.parse(row.result_json || "{}"); } catch {}
    if (!Number(stored.crashPoint)) continue;
    const deadline = await crashDeadline(row);
    let storedState = {};
    try { storedState = JSON.parse(row.state_json || "{}"); } catch {}
    const autoTarget = Number(storedState.autoTarget) || 0;
    const currentMult = G.crashMultiplierAt(nowMs() - deadline.startAt);
    if (autoTarget && autoTarget <= deadline.point && currentMult >= autoTarget) {
      if (!(await claimRound(env, row.id))) continue;
      const payout = Math.floor(row.bet * autoTarget);
      await finalizeRound(env, row, payout, { crashPoint: deadline.point, win: true, auto: true, cashoutAt: autoTarget }, autoTarget);
      continue;
    }
    if (nowMs() < deadline.crashAt) continue;
    if (!(await claimRound(env, row.id))) continue;
    await finalizeRound(env, row, 0, { crashPoint: deadline.point, win: false }, 1);
  }
}

export async function settleStuckInstant(env) {
  const rows =
    (await q.all(
      env.DB,
      "SELECT * FROM rounds WHERE game IN ('dice', 'slots', 'roulette', 'coinflip', 'upgrade', 'cases', 'pickaxe', 'plinko', 'wheel', 'suit', 'duel', 'scratch') AND status = 'running' AND created_at < ? LIMIT 20",
      nowSec() - 120
    )).results || [];
  for (const row of rows) {
    if (!(await claimRound(env, row.id))) continue;
    await finalizeRound(env, row, row.bet, { recovered: true }, 1);
  }
}

// Outcome of a hand settled with the cards as they are: the dealer draws to 17.
function bjResolve(bet, state, outcomeOverride = "") {
  const dealer = [...(state.dealer || [])];
  const deck = [...(state.deck || [])];
  if (!outcomeOverride && !G.bjIsBlackjack(state.player) && !G.bjIsBlackjack(dealer)) {
    while (G.bjValue(dealer).total < 17 && deck.length) dealer.push(deck.shift());
  }
  const payout = G.bjPayout(bet, state.player, dealer);
  const pv = G.bjValue(state.player).total;
  const dv = G.bjValue(dealer).total;
  const outcome =
    outcomeOverride ||
    (pv > 21
      ? "bust"
      : G.bjIsBlackjack(state.player)
        ? "blackjack"
        : dv > 21 || pv > dv
          ? "win"
          : pv === dv
            ? "push"
            : "lose");
  const result = {
    player: state.player,
    dealer,
    playerValue: pv,
    dealerValue: dv,
    outcome,
    win: payout > bet,
    blackjack: G.bjIsBlackjack(state.player),
  };
  const multiplier = bet ? Math.round((payout / bet) * 10000) / 10000 : 0;
  return { payout, result, multiplier };
}

// What an abandoned round is worth. Refunding it would let a player keep good
// hands and walk away from bad ones, so only rounds that revealed nothing
// (never dealt, or a minefield with no opened cell) get the bet back.
function abandonedOutcome(row) {
  let state = {};
  try { state = JSON.parse(row.state_json || "{}"); } catch {}
  const flags = { recovered: true, timeout: true };
  if (row.game === "blackjack" && state.player?.length && state.dealer?.length) {
    const hand = bjResolve(Math.floor(row.bet), state);
    return { ...hand, result: { ...hand.result, ...flags } };
  }
  // A stale 'settling' hilo or mines claim means the server died mid-move: refund.
  if (row.status === "running") {
    if (row.game === "hilo" && typeof state.secondRank === "number") {
      const result = {
        baseRank: state.baseRank,
        secondRank: state.secondRank,
        baseCard: state.baseCard,
        secondCard: { rank: G.BJ_RANKS[state.secondRank], suit: "♠" },
        dir: "",
        win: false,
        multiplier: 0,
        tie: false,
        ...flags,
      };
      return { payout: 0, result, multiplier: 0 };
    }
    if (row.game === "mines" && state.picks?.length) {
      const multiplier = G.minesMultiplier(state.picks.length, state.mines);
      const result = { mines: state.mines, picks: state.picks, deck: state.deck, multiplier, win: true, cashed: true, ...flags };
      return { payout: Math.floor(row.bet * multiplier), result, multiplier };
    }
  }
  if (row.status === "running" && LADDER_GAMES.includes(row.game) && state.picks?.length) {
    const multiplier = ladderMultiplier(row.game, state.level, state.picks.length);
    const result = { level: state.level, picks: state.picks, traps: state.traps, multiplier, win: true, cashed: true, ...flags };
    return { payout: Math.floor(row.bet * multiplier), result, multiplier };
  }
  return { payout: row.bet, result: { ...flags, stuckRefund: true }, multiplier: 1 };
}

export async function settleStuckRounds(env) {
  const rows =
    (await q.all(
      env.DB,
      "SELECT * FROM rounds WHERE game IN ('blackjack', 'mines', 'hilo', 'road', 'tower') AND status IN ('running', 'settling') AND created_at < ? LIMIT 20",
      nowSec() - 600
    )).results || [];
  for (const row of rows) {
    try {
      // 'settling' rows are stale claims whose owner died after claiming;
      // finalizeRound re-verifies the settling state before crediting.
      if (row.status === "running" && !(await claimRound(env, row.id))) continue;
      // re-read after the claim: a last move may have changed the state
      const fresh = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", row.id);
      const { payout, result, multiplier } = abandonedOutcome({ ...fresh, status: row.status });
      await finalizeRound(env, row, payout, result, multiplier);
    } catch {
      continue;
    }
  }
}

export async function settleCrashMissingPoint(env) {
  const rows =
    (await q.all(
      env.DB,
      "SELECT * FROM rounds WHERE game = 'crash' AND status IN ('running', 'settling') AND created_at < ? LIMIT 20",
      nowSec() - 600
    )).results || [];
  for (const row of rows) {
    let stored = {};
    try { stored = JSON.parse(row.result_json || "{}"); } catch {}
    if (Number(stored.crashPoint)) continue;
    try {
      if (row.status === "running" && !(await claimRound(env, row.id))) continue;
      await finalizeRound(env, row, row.bet, { recovered: true, stuckRefund: true, missingCrashPoint: true }, 1);
    } catch {
      continue;
    }
  }
}

export async function beginRound(env, user, game, bet, idem, extra = {}) {
  const cfg = config(env);
  const amount = checkBet(env, user, bet);
  const demo = !!user.demo_mode;
  if (!demo) await checkDaily(env, user.id, amount);
  const app = await appRow(env);
  if (app && app.paused) {
    throw new HttpError(app.pause_text || "Казино временно на паузе", 503, "paused");
  }
  let cap = demo ? cfg.maxWin : await availableCap(env, amount);
  const fair = await fairFor(env, user);
  const id = randomId();
  const key = String(idem || "").slice(0, 80) || id;
  const existing = await q.one(env.DB, "SELECT * FROM rounds WHERE idem = ?", key);
  if (existing) {
    if (existing.user_id !== user.id) throw new HttpError("Чужой ключ", 409);
    if (existing.game !== game || existing.bet !== amount) {
      throw new HttpError("Ключ уже использован с другими параметрами", 409);
    }
    if (!!existing.demo !== demo) {
      throw new HttpError("Раунд создан в другом режиме", 409);
    }
    return { round: existing, reused: true, cap, fair };
  }
  // Reserve exposure atomically before wagering/debiting; the reserved
  // amount becomes this round's max_payout and is released at settlement.
  let reservedExposure = 0;
  if (!demo) {
    cap = await reserveExposure(env, cap, amount);
    reservedExposure = cap;
  }
  let rollbackWager = async () => {};
  if (!demo) {
    const day = dayKey();
    await q.run(
      env.DB,
      "INSERT OR IGNORE INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, 0, 0)",
      user.id,
      day
    );
    const dailyCap = (await dailyLimit(env, user.id)).limit;
    const reserved = await q.run(
      env.DB,
      "UPDATE limits SET wagered = wagered + ? WHERE user_id = ? AND day = ? AND wagered + ? <= ?",
      amount,
      user.id,
      day,
      amount,
      dailyCap
    );
    if (!reserved.meta.changes) {
      await releaseExposure(env, reservedExposure);
      reservedExposure = 0;
      throw new HttpError(`Дневной лимит — ${dailyCap} фишек`, 400, "limit");
    }
    rollbackWager = async () => {
      await q.run(env.DB, "UPDATE limits SET wagered = MAX(0, wagered - ?) WHERE user_id = ? AND day = ?", amount, user.id, day);
    };
  }
  let bonusUsed = 0;
  try {
    if (demo) {
      await debitChips(env, user.id, amount, true);
    } else {
      const walletRow = await q.one(env.DB, "SELECT bonus_chips, chips FROM wallets WHERE user_id = ?", user.id);
      const bonusAvailable = Math.max(0, walletRow ? Math.floor(walletRow.bonus_chips || 0) : 0);
      bonusUsed = Math.min(bonusAvailable, amount);
      if (bonusUsed > 0) {
        const split = await q.run(
          env.DB,
          "UPDATE wallets SET bonus_chips = bonus_chips - ?, chips = chips - ?, updated_at = ? WHERE user_id = ? AND bonus_chips >= ? AND chips >= ?",
          bonusUsed,
          amount - bonusUsed,
          nowSec(),
          user.id,
          bonusUsed,
          amount - bonusUsed
        );
        if (!split.meta.changes) {
          bonusUsed = 0;
          await debitChips(env, user.id, amount, false);
        }
      } else {
        await debitChips(env, user.id, amount, false);
      }
    }
  } catch (debitError) {
    await rollbackWager();
    await releaseExposure(env, reservedExposure);
    reservedExposure = 0;
    throw debitError;
  }
  const t = nowSec();
  try {
    const insertBatch = [
      env.DB.prepare(
        `INSERT INTO rounds (id, user_id, game, bet, status, state_json, result_json, max_payout,
         server_seed, server_seed_hash, client_seed, nonce, created_at, idem, demo, bonus_used)
         VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        user.id,
        game,
        amount,
        JSON.stringify(extra.state || {}),
        JSON.stringify(extra.result || {}),
        cap,
        fair.serverSeed,
        fair.serverSeedHash,
        fair.clientSeed,
        fair.nonce,
        t,
        key,
        demo ? 1 : 0,
        bonusUsed
      ),
    ];
    if (!demo) {
      insertBatch.push(
        env.DB.prepare(
          "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'game_bet', ?, ?, ?, ?, ?)"
        ).bind(randomId(), user.id, -amount, id, `bonus_used=${bonusUsed}`, t, `game:${id}:bet`)
      );
    }
    await env.DB.batch(insertBatch);
  } catch (error) {
    if (!demo && bonusUsed > 0) {
      await q.run(env.DB, "UPDATE wallets SET bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?", bonusUsed, nowSec(), user.id);
      await creditChips(env, user.id, amount - bonusUsed, false);
    } else {
      await creditChips(env, user.id, amount, demo);
    }
    await rollbackWager();
    await releaseExposure(env, reservedExposure);
    reservedExposure = 0;
    if (String(error.message || error).includes("UNIQUE")) {
      const row = await q.one(env.DB, "SELECT * FROM rounds WHERE idem = ?", key);
      if (row && row.user_id === user.id) return { round: row, reused: true, cap: row.max_payout, fair };
    }
    throw error;
  }
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", id);
  return { round: row, reused: false, cap, fair };
}

export async function finishInstant(env, round, payout, result, multiplier) {
  // Claim first (running -> settling): if the stuck-round sweeper already
  // claimed and refunded this round, do not credit a second time.
  if (!(await claimRound(env, round.id))) {
    throw new HttpError("Игра уже завершена", 409);
  }
  const fresh = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  const eff = fresh || round;
  const cap = Math.max(0, Math.floor(eff.max_payout || 0));
  const finalPayout = Math.max(0, Math.min(Math.floor(payout), cap));
  const bet = Math.floor(eff.bet);
  const won = Math.max(0, finalPayout - bet);
  const lost = Math.max(0, bet - finalPayout);
  const t = nowSec();
  const bonusUsed = Math.max(0, Math.floor(eff.bonus_used || 0));
  const bonusCredit = !eff.demo && bonusUsed > 0 ? Math.min(bonusUsed, finalPayout) : 0;
  const realCredit = eff.demo ? finalPayout : finalPayout - bonusCredit;
  const walletCol = eff.demo ? "demo_chips" : "chips";
  const batch = [
    env.DB.prepare(
      "UPDATE rounds SET status = 'settled', payout = ?, result_json = ?, multiplier = ?, settled_at = ? WHERE id = ? AND status = 'settling'"
    ).bind(finalPayout, JSON.stringify(result), multiplier || 0, t, eff.id),
    env.DB.prepare(
      `UPDATE wallets SET ${walletCol} = ${walletCol} + ?, bonus_chips = bonus_chips + ?, updated_at = ? WHERE user_id = ?`
    ).bind(realCredit, bonusCredit, t, eff.user_id),
  ];
  if (!eff.demo) {
    batch.push(
      env.DB.prepare(
        `INSERT INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(user_id, day) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost`
      ).bind(eff.user_id, dayKey(), won, lost),
      env.DB.prepare(
        "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'game_settle', ?, ?, ?, ?, ?)"
      ).bind(
        randomId(),
        eff.user_id,
        finalPayout - bet,
        eff.id,
        `bonus_used=${bonusUsed},bonus_credit=${bonusCredit},real_credit=${realCredit}`,
        t,
        `game:${eff.id}:settle`
      )
    );
    if (cap > 0) {
      batch.push(
        env.DB.prepare("UPDATE counters SET exposure_reserved = MAX(0, exposure_reserved - ?) WHERE id = 1").bind(cap)
      );
    }
  }
  await env.DB.batch(batch);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return row;
}

export async function handleDice(env, user, body) {
  const direction = body.direction === "under" ? "under" : "over";
  const target = Math.max(2, Math.min(98, Math.floor(Number(body.target) || 50)));
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "dice", body.bet, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const roll = G.diceRoll(floats[0]);
  const win = G.diceWin(direction, target, roll);
  const multiplier = G.diceMultiplier(direction, target);
  const payout = win ? Math.floor(started.round.bet * multiplier) : 0;
  const result = { roll, target, direction, chance: G.diceChance(direction, target), multiplier, win };
  const round = await finishInstant(env, started.round, payout, result, multiplier);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

export async function handleInstant(env, user, game, body) {
  const spec = INSTANT_GAMES[game];
  const params = spec.parse(body);
  if (!params) throw new HttpError("Выбери вариант ставки", 400);
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, game, body.bet, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, spec.draws);
  const { multiplier, result } = spec.play(floats, params);
  const payout = Math.floor(started.round.bet * multiplier);
  const round = await finishInstant(env, started.round, payout, { ...result, multiplier, win: payout > started.round.bet }, multiplier);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

export async function handleSlots(env, user, body) {
  const started = await beginRound(env, user, "slots", body.bet, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 3);
  const symbols = G.slotsSpin(floats);
  const pay = G.slotsPayout(symbols);
  const payout = pay * started.round.bet;
  const result = { symbols, pay, win: pay > 0 };
  const round = await finishInstant(env, started.round, payout, result, pay);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

export async function handleHiloStart(env, user, body) {
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "hilo", body.bet, body.idem, { state: { pending: true } });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 2);
  const baseRank = G.hiloRankIndex(floats[0]);
  const secondRank = G.hiloSecondRank(baseRank, floats[1]);
  const baseCard = { rank: G.BJ_RANKS[baseRank], suit: "♠" };
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify({
      baseRank,
      secondRank,
      baseCard,
      multHigher: G.hiloMultiplier(baseRank, "higher"),
      multLower: G.hiloMultiplier(baseRank, "lower"),
    }),
    started.round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleHiloGuess(env, user, body) {
  const dir = body.dir === "lower" ? "lower" : "higher";
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'hilo'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  const state = JSON.parse(round.state_json || "{}");
  if (typeof state.secondRank !== "number" || typeof state.baseRank !== "number") {
    throw new HttpError("Раунд ещё не готов", 409);
  }
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  const win = dir === "higher" ? state.secondRank > state.baseRank : state.secondRank < state.baseRank;
  const multiplier = win ? (dir === "higher" ? state.multHigher : state.multLower) : 0;
  const payout = win ? Math.floor(round.bet * multiplier) : 0;
  const result = {
    baseRank: state.baseRank,
    secondRank: state.secondRank,
    baseCard: state.baseCard,
    secondCard: { rank: G.BJ_RANKS[state.secondRank], suit: "♠" },
    dir,
    win,
    multiplier,
    tie: state.secondRank === state.baseRank,
  };
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function bjSettle(env, user, round, state, outcomeOverride = "") {
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  const { payout, result, multiplier } = bjResolve(round.bet, state, outcomeOverride);
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function bjLoadRunning(env, user, body) {
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'blackjack'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  return round;
}

export async function handleBlackjackStart(env, user, body) {
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "blackjack", body.bet, body.idem, { state: { pending: true } });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, G.BJ_DECKS * 52);
  const shoe = G.bjShoe(floats);
  const state = { deck: shoe.slice(4), player: [shoe[0], shoe[2]], dealer: [shoe[1], shoe[3]] };
  if (G.bjIsBlackjack(state.player) || G.bjIsBlackjack(state.dealer)) {
    return bjSettle(env, user, started.round, state, "");
  }
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify(state),
    started.round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleBlackjackHit(env, user, body) {
  const round = await bjLoadRunning(env, user, body);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.deck) || !state.deck.length || !Array.isArray(state.player)) {
    throw new HttpError("Раунд ещё не готов", 409);
  }
  const deck = [...state.deck];
  const player = [...state.player, deck.shift()];
  const next = { ...state, deck, player };
  const value = G.bjValue(player).total;
  if (value > 21) return bjSettle(env, user, round, next, "bust");
  if (value === 21) return bjSettle(env, user, round, next, "");
  const applied = await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify(next),
    round.id
  );
  if (!applied.meta.changes) throw new HttpError("Игра уже завершена", 409);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleBlackjackDouble(env, user, body) {
  const round = await bjLoadRunning(env, user, body);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.player) || state.player.length !== 2 || !Array.isArray(state.deck) || !state.deck.length) {
    throw new HttpError("Удвоение доступно только с первыми двумя картами", 400);
  }
  const cfg = config(env);
  const origBet = Math.floor(round.bet);
  const demo = !!round.demo;
  const newCap = Math.max(Math.floor(round.max_payout || 0), Math.min(cfg.maxWin, origBet * 4));
  if (!demo) {
    const st = await reserveState(env);
    if (st.available < newCap - Math.floor(round.max_payout || 0)) {
      throw new HttpError("Банк казино сейчас не покрывает удвоение", 409, "reserve");
    }
  }
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  let bonusTake2 = 0;
  let reservedDay = false;
  try {
    if (!demo) {
      const day = dayKey();
      await q.run(env.DB, "INSERT OR IGNORE INTO limits (user_id, day, wagered, won, lost) VALUES (?, ?, 0, 0, 0)", user.id, day);
      const dailyCap = (await dailyLimit(env, user.id)).limit;
      const reserved = await q.run(
        env.DB,
        "UPDATE limits SET wagered = wagered + ? WHERE user_id = ? AND day = ? AND wagered + ? <= ?",
        origBet,
        user.id,
        day,
        origBet,
        dailyCap
      );
      if (!reserved.meta.changes) throw new HttpError(`Дневной лимит — ${dailyCap} фишек`, 400, "limit");
      reservedDay = true;
      const walletRow = await q.one(env.DB, "SELECT bonus_chips FROM wallets WHERE user_id = ?", user.id);
      const bonusAvailable = Math.max(0, walletRow ? Math.floor(walletRow.bonus_chips || 0) : 0);
      bonusTake2 = Math.min(bonusAvailable, origBet);
      if (bonusTake2 > 0) {
        const split = await q.run(
          env.DB,
          "UPDATE wallets SET bonus_chips = bonus_chips - ?, chips = chips - ?, updated_at = ? WHERE user_id = ? AND bonus_chips >= ? AND chips >= ?",
          bonusTake2,
          origBet - bonusTake2,
          nowSec(),
          user.id,
          bonusTake2,
          origBet - bonusTake2
        );
        if (!split.meta.changes) {
          bonusTake2 = 0;
          await debitChips(env, user.id, origBet, false);
        }
      } else {
        await debitChips(env, user.id, origBet, false);
      }
    } else {
      await debitChips(env, user.id, origBet, true);
    }
  } catch (error) {
    if (reservedDay) {
      await q.run(env.DB, "UPDATE limits SET wagered = MAX(0, wagered - ?) WHERE user_id = ? AND day = ?", origBet, user.id, dayKey());
    }
    await q.run(env.DB, "UPDATE rounds SET status = 'running' WHERE id = ?", round.id);
    throw error;
  }
  const deck = [...state.deck];
  const player = [...state.player, deck.shift()];
  const updatedRound = {
    ...round,
    bet: origBet * 2,
    max_payout: newCap,
    bonus_used: Math.floor(round.bonus_used || 0) + bonusTake2,
  };
  await q.run(
    env.DB,
    "UPDATE rounds SET bet = ?, max_payout = ?, bonus_used = ?, state_json = ? WHERE id = ?",
    updatedRound.bet,
    newCap,
    updatedRound.bonus_used,
    JSON.stringify({ ...state, deck, player }),
    round.id
  );
  const dealer = [...(state.dealer || [])];
  const outcome = G.bjValue(player).total > 21 ? "bust" : "";
  if (!outcome) {
    while (G.bjValue(dealer).total < 17 && deck.length) dealer.push(deck.shift());
  }
  const payout = G.bjPayout(updatedRound.bet, player, dealer);
  const pv = G.bjValue(player).total;
  const dv = G.bjValue(dealer).total;
  const finalOutcome =
    outcome ||
    (G.bjIsBlackjack(player)
      ? "blackjack"
      : dv > 21 || pv > dv
        ? "win"
        : pv === dv
          ? "push"
          : "lose");
  const result = {
    player,
    dealer,
    playerValue: pv,
    dealerValue: dv,
    outcome: finalOutcome,
    win: payout > updatedRound.bet,
    blackjack: G.bjIsBlackjack(player),
    doubled: true,
  };
  const multiplier = updatedRound.bet ? Math.round((payout / updatedRound.bet) * 10000) / 10000 : 0;
  await finalizeRound(env, updatedRound, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleBlackjackStand(env, user, body) {
  const round = await bjLoadRunning(env, user, body);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.player) || !Array.isArray(state.dealer)) {
    throw new HttpError("Раунд ещё не готов", 409);
  }
  return bjSettle(env, user, round, state, "");
}

export const ROULETTE_TYPES = new Set([
  "straight", "red", "black", "even", "odd", "low", "high", "dozen", "column",
]);

export function validateRouletteBets(bets) {
  if (!Array.isArray(bets) || bets.length === 0) throw new HttpError("Сделайте ставку", 400);
  if (bets.length > 20) throw new HttpError("Слишком много ставок", 400);
  let total = 0;
  const clean = [];
  for (const bet of bets) {
    const type = String(bet.type || "");
    if (!ROULETTE_TYPES.has(type)) throw new HttpError("Неизвестная ставка", 400);
    const amount = Math.floor(Number(bet.amount));
    if (!Number.isFinite(amount) || amount < 1) throw new HttpError("Ставка должна быть больше нуля", 400);
    let value = 0;
    if (type === "straight") {
      value = Math.floor(Number(bet.value));
      if (!(value >= 0 && value <= 37)) throw new HttpError("Число от 0 до 37 (37 — это 00)", 400);
    } else if (type === "dozen" || type === "column") {
      value = Math.floor(Number(bet.value));
      if (!(value >= 1 && value <= 3)) throw new HttpError("Сектор 1–3", 400);
    }
    total += amount;
    clean.push({ type, value, amount });
  }
  return { clean, total };
}

export async function handleRoulette(env, user, body) {
  const { clean, total } = validateRouletteBets(body.bets);
  const clientSeed = String(body.clientSeed || "").slice(0, 64);
  if (clientSeed) await q.run(env.DB, "UPDATE users SET client_seed = ? WHERE id = ?", clientSeed, user.id);
  const started = await beginRound(env, user, "roulette", total, body.idem);
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const number = G.rouletteNumber(floats[0]);
  const returned = G.rouletteTotalReturn(clean, number);
  const result = { number, bets: clean, returned, win: returned > 0 };
  const round = await finishInstant(env, started.round, returned, result, total ? returned / total : 0);
  return statePayload(env, user, { round: sanitizeRound(round) });
}

export async function handleMinesStart(env, user, body) {
  const mines = Math.floor(Number(body.mines));
  if (!Number.isFinite(mines) || mines < 3 || mines > 20) {
    throw new HttpError("Количество мин — от 3 до 20", 400);
  }
  const running = await q.one(
    env.DB,
    "SELECT id FROM rounds WHERE user_id = ? AND game = 'mines' AND status = 'running'",
    user.id
  );
  if (running) throw new HttpError("Сначала завершите текущую игру", 409, "busy");
  const started = await beginRound(env, user, "mines", body.bet, body.idem, {
    state: { mines, picks: [], multiplier: 1, nextMultiplier: G.minesMultiplier(1, mines) },
  });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(
    started.fair.serverSeed,
    started.fair.clientSeed,
    started.fair.nonce,
    25
  );
  const deck = G.minesDeck(floats, mines);
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ?",
    JSON.stringify({
      mines,
      deck,
      picks: [],
      multiplier: 1,
      nextMultiplier: G.minesMultiplier(1, mines),
      remaining: 25 - mines,
    }),
    started.round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleMinesPick(env, user, body) {
  const cell = Math.floor(Number(body.cell));
  if (!(cell >= 0 && cell <= 24)) throw new HttpError("Клетка 0–24", 400);
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'mines'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  const state = JSON.parse(round.state_json || "{}");
  const picks = Array.isArray(state.picks) ? state.picks : [];
  if (picks.includes(cell)) throw new HttpError("Эта клетка уже открыта", 400);
  if (state.deck[cell]) {
    if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
    const result = {
      mines: state.mines,
      picks,
      hit: cell,
      deck: state.deck,
      multiplier: 0,
      win: false,
    };
    await finalizeRound(env, round, 0, result, 0);
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    await processQueue(env);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  const nextPicks = [...picks, cell];
  const multiplier = G.minesMultiplier(nextPicks.length, state.mines);
  const remaining = 25 - state.mines - nextPicks.length;
  if (remaining <= 0) {
    if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
    const payout = Math.floor(round.bet * multiplier);
    const result = {
      mines: state.mines,
      picks: nextPicks,
      deck: state.deck,
      multiplier,
      win: true,
      cleared: true,
    };
    await finalizeRound(env, round, payout, result, multiplier);
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    await processQueue(env);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  await q.run(
    env.DB,
    "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify({
      ...state,
      picks: nextPicks,
      multiplier,
      nextMultiplier: G.minesMultiplier(nextPicks.length + 1, state.mines),
      remaining,
    }),
    round.id
  );
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleMinesCashout(env, user, body) {
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'mines'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  const state = JSON.parse(round.state_json || "{}");
  const picks = Array.isArray(state.picks) ? state.picks : [];
  if (!picks.length) throw new HttpError("Откройте хотя бы одну клетку", 400);
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  const multiplier = G.minesMultiplier(picks.length, state.mines);
  const payout = Math.floor(round.bet * multiplier);
  const result = {
    mines: state.mines,
    picks,
    deck: state.deck,
    multiplier,
    win: true,
    cashed: true,
  };
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleCrashStart(env, user, body) {
  const running = await q.one(
    env.DB,
    "SELECT id FROM rounds WHERE user_id = ? AND game = 'crash' AND status = 'running'",
    user.id
  );
  if (running) throw new HttpError("Сначала завершите текущий раунд", 409, "busy");
  let autoTarget = 0;
  if (body.autoCashout !== undefined && body.autoCashout !== null && body.autoCashout !== "") {
    autoTarget = Number(body.autoCashout);
    if (!Number.isFinite(autoTarget) || autoTarget < 1.01 || autoTarget > 1000) {
      throw new HttpError("Авто-кэшаут — от 1.01x до 1000x", 400);
    }
  }
  const started = await beginRound(env, user, "crash", body.bet, body.idem, {
    state: { startAt: nowMs(), autoTarget },
  });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, 1);
  const point = G.crashPoint(floats[0]);
  await q.run(
    env.DB,
    "UPDATE rounds SET result_json = ?, state_json = ? WHERE id = ? AND status = 'running'",
    JSON.stringify({ crashPoint: point }),
    JSON.stringify({ startAt: nowMs(), autoTarget }),
    started.round.id
  );
  if (point <= 1) {
    if (await claimRound(env, started.round.id)) {
      await finalizeRound(env, started.round, 0, { crashPoint: point, win: false }, 1);
    }
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", started.round.id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

export async function handleCrashStatus(env, user, url) {
  const id = String(url.searchParams.get("id") || "");
  let round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'crash'",
    id,
    user.id
  );
  if (!round) throw new HttpError("Раунд не найден", 404);
  if (round.status === "running") {
    const deadline = await crashDeadline(round);
    let crashState = {};
    try { crashState = JSON.parse(round.state_json || "{}"); } catch {}
    const autoTarget = Number(crashState.autoTarget) || 0;
    const currentMult = G.crashMultiplierAt(nowMs() - deadline.startAt);
    if (autoTarget && autoTarget <= deadline.point && currentMult >= autoTarget) {
      if (await claimRound(env, round.id)) {
        const payout = Math.floor(round.bet * autoTarget);
        await finalizeRound(env, round, payout, { crashPoint: deadline.point, win: true, auto: true, cashoutAt: autoTarget }, autoTarget);
        await processQueue(env);
      }
      round = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
      return json({ ok: true, alive: false, auto: true, round: sanitizeRound(round) });
    }
    if (nowMs() >= deadline.crashAt) {
      if (await claimRound(env, round.id)) {
        await finalizeRound(env, round, 0, { crashPoint: deadline.point, win: false }, 1);
        await processQueue(env);
      }
      round = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    } else {
      return json({
        ok: true,
        alive: true,
        multiplier: Math.min(deadline.point, G.crashMultiplierAt(nowMs() - deadline.startAt)),
        startAt: deadline.startAt,
      });
    }
  }
  return json({ ok: true, alive: false, round: sanitizeRound(round) });
}

export async function handleCrashCashout(env, user, body) {
  const round = await q.one(
    env.DB,
    "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = 'crash'",
    String(body.id || ""),
    user.id
  );
  if (!round) throw new HttpError("Раунд не найден", 404);
  if (round.status !== "running") throw new HttpError("Раунд уже завершён", 409);
  const deadline = await crashDeadline(round);
  const elapsed = nowMs() - deadline.startAt;
  // an auto cash-out that already triggered wins, however late this click arrives
  let autoTarget = 0;
  try { autoTarget = Number(JSON.parse(round.state_json || "{}").autoTarget) || 0; } catch {}
  if (autoTarget && autoTarget <= deadline.point && G.crashMultiplierAt(elapsed) >= autoTarget) {
    if (!(await claimRound(env, round.id))) throw new HttpError("Раунд уже завершён", 409);
    await finalizeRound(env, round, Math.floor(round.bet * autoTarget), { crashPoint: deadline.point, win: true, auto: true, cashoutAt: autoTarget }, autoTarget);
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    await processQueue(env);
    return statePayload(env, user, { round: sanitizeRound(row) });
  }
  if (elapsed >= deadline.crashAt - deadline.startAt) {
    if (await claimRound(env, round.id)) {
      await finalizeRound(env, round, 0, { crashPoint: deadline.point, win: false }, 1);
      await processQueue(env);
    }
    const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
    return statePayload(env, user, { round: sanitizeRound(row), busted: true });
  }
  if (!(await claimRound(env, round.id))) throw new HttpError("Раунд уже завершён", 409);
  const multiplier = Math.min(deadline.point, G.crashMultiplierAt(elapsed));
  const payout = Math.floor(round.bet * multiplier);
  const result = { crashPoint: deadline.point, cashout: multiplier, win: true };
  await finalizeRound(env, round, payout, result, multiplier);
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", round.id);
  await processQueue(env);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

// ---- Ladder games ("road", "tower"): go one step further or take the money. ----

async function ladderRound(env, user, game, id) {
  const round = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ? AND user_id = ? AND game = ?", String(id || ""), user.id, game);
  if (!round) throw new HttpError("Игра не найдена", 404);
  if (round.status !== "running") throw new HttpError("Игра уже завершена", 409);
  return round;
}

async function ladderReply(env, user, id) {
  const row = await q.one(env.DB, "SELECT * FROM rounds WHERE id = ?", id);
  return statePayload(env, user, { round: sanitizeRound(row) });
}

async function ladderFinish(env, user, round, payout, result, multiplier) {
  if (!(await claimRound(env, round.id))) throw new HttpError("Игра уже завершена", 409);
  await finalizeRound(env, round, payout, result, multiplier);
  await processQueue(env);
  return ladderReply(env, user, round.id);
}

export async function handleLadderStart(env, user, game, body) {
  const level = String(body.level || "");
  if (!Object.hasOwn(INSTANT_TABLES[game].levels, level)) throw new HttpError("Выбери сложность", 400);
  const running = await q.one(env.DB, "SELECT id FROM rounds WHERE user_id = ? AND game = ? AND status = 'running'", user.id, game);
  if (running) throw new HttpError("Сначала завершите текущую игру", 409, "busy");
  const started = await beginRound(env, user, game, body.bet, body.idem, { state: { level, picks: [] } });
  if (started.reused) return statePayload(env, user, { round: sanitizeRound(started.round) });
  const floats = await floatStream(started.fair.serverSeed, started.fair.clientSeed, started.fair.nonce, INSTANT_TABLES[game].steps);
  const state = { level, picks: [], multiplier: 1, nextMultiplier: ladderMultiplier(game, level, 1), traps: ladderTraps(game, level, floats) };
  await q.run(env.DB, "UPDATE rounds SET state_json = ? WHERE id = ?", JSON.stringify(state), started.round.id);
  return ladderReply(env, user, started.round.id);
}

export async function handleLadderStep(env, user, game, body) {
  const round = await ladderRound(env, user, game, body.id);
  const state = JSON.parse(round.state_json || "{}");
  if (!Array.isArray(state.traps)) throw new HttpError("Раунд не готов", 409);
  const at = state.picks.length;
  // the client says which step it means, so a repeated tap cannot take two
  if (Number(body.step) !== at) throw new HttpError("Этот шаг уже сделан", 409);
  const tiles = INSTANT_TABLES[game].levels[state.level].safe[1];
  const tile = game === "tower" ? Number(body.tile) : 0;
  if (game === "tower" && !(Number.isInteger(tile) && tile >= 0 && tile < tiles)) throw new HttpError("Такой плитки нет", 400);
  const hit = game === "road" ? state.traps[at] : state.traps[at] === tile;
  const picks = [...state.picks, tile];
  if (hit) {
    return ladderFinish(env, user, round, 0, { level: state.level, picks, traps: state.traps, hit: at, multiplier: 0, win: false }, 0);
  }
  const multiplier = ladderMultiplier(game, state.level, picks.length);
  if (picks.length >= INSTANT_TABLES[game].steps) {
    const result = { level: state.level, picks, traps: state.traps, multiplier, win: true, cleared: true };
    return ladderFinish(env, user, round, Math.floor(round.bet * multiplier), result, multiplier);
  }
  const next = { ...state, picks, multiplier, nextMultiplier: ladderMultiplier(game, state.level, picks.length + 1) };
  const saved = await q.run(env.DB, "UPDATE rounds SET state_json = ? WHERE id = ? AND status = 'running' AND state_json = ?", JSON.stringify(next), round.id, round.state_json);
  if (saved.meta.changes !== 1) throw new HttpError("Этот шаг уже сделан", 409);
  return ladderReply(env, user, round.id);
}

export async function handleLadderCashout(env, user, game, body) {
  const round = await ladderRound(env, user, game, body.id);
  const state = JSON.parse(round.state_json || "{}");
  if (!state.picks?.length) throw new HttpError("Сначала сделайте хотя бы один шаг", 400);
  const multiplier = ladderMultiplier(game, state.level, state.picks.length);
  const result = { level: state.level, picks: state.picks, traps: state.traps, multiplier, win: true, cashed: true };
  return ladderFinish(env, user, round, Math.floor(round.bet * multiplier), result, multiplier);
}
