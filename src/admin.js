import { q, config, nowSec, dayKey, json, HttpError, ensureWallet, appRow, requireAdmin, auditAdmin, isAdmin } from "./core.js";
import { syncBudget, processQueue, reserveState, reservePct, coinGrant } from "./wallet.js";
import { sha256Hex, randomHex } from "./fair.js";
import { randomId } from "./crypto.js";
import { feeRefreshAt, hourlyWithdrawFeeBps } from "./fees.js";

export async function handleAdminPanel(env, user, url) {
  await requireAdmin(env, user);
  const cfg = config(env);
  const feeBps = cfg.withdrawFeeBps ?? (await hourlyWithdrawFeeBps(env.TOKEN_KEY));
  const reserve = await reserveState(env);
  const day = dayKey();
  const totals =
    (await q.one(
      env.DB,
      "SELECT COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits WHERE day = ?",
      day
    )) || { wagered: 0, won: 0, lost: 0 };
  const usersCount = (await q.one(env.DB, "SELECT COUNT(*) AS n FROM users")).n || 0;
  const queueCount =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM withdrawals WHERE status IN ('queued', 'processing', 'review')")).n || 0;
  const search = String(url.searchParams.get("q") || "").trim().slice(0, 40);
  const like = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
  const users =
    (
      await q.all(
        env.DB,
        "SELECT u.id, u.margy_uid, u.handle, u.nickname, u.avatar, u.mock, u.demo_mode, u.self_exclude_until, u.created_at, u.last_seen, u.coins, COALESCE(w.chips, 0) AS chips, COALESCE(w.demo_chips, 0) AS demo_chips " +
          "FROM users u LEFT JOIN wallets w ON w.user_id = u.id " +
          "WHERE (? = '' OR u.handle LIKE ? ESCAPE '\\' OR u.nickname LIKE ? ESCAPE '\\' OR u.margy_uid LIKE ? ESCAPE '\\') " +
          "ORDER BY u.last_seen DESC LIMIT 50",
        search,
        like,
        like,
        like
      )
    ).results || [];
  const withdrawals =
    (
      await q.all(
        env.DB,
        "SELECT wd.id, wd.user_id, wd.chips, wd.fee, wd.coins, wd.status, wd.error, wd.created_at, wd.paid_at, u.handle, u.nickname " +
          "FROM withdrawals wd JOIN users u ON u.id = wd.user_id " +
          "WHERE wd.status IN ('queued', 'processing', 'review') ORDER BY wd.created_at ASC LIMIT 30"
      )
    ).results || [];
  const roundGame = String(url.searchParams.get("game") || "").trim().slice(0, 20);
    const roundStatus = String(url.searchParams.get("status") || "").trim().slice(0, 20);
    const rounds =
    (
      await q.all(
        env.DB,
        "SELECT r.id, r.game, r.bet, r.payout, r.status, r.demo, r.created_at, u.handle, u.nickname " +
          "FROM rounds r JOIN users u ON u.id = r.user_id " +
          "WHERE (? = '' OR r.game = ?) AND (? = '' OR r.status = ?) ORDER BY r.created_at DESC LIMIT 25",
        roundGame,
        roundGame,
        roundStatus,
        roundStatus
      )
    ).results || [];
  const actions =
    (await q.all(env.DB, "SELECT actor_uid, action, target, details, created_at FROM admin_actions ORDER BY created_at DESC LIMIT 20")).results ||
    [];
  const dayStart = Math.floor((nowSec() + 10800) / 86400) * 86400 - 10800;
  const allTotals =
    (await q.one(env.DB, "SELECT COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits")) || {
      wagered: 0,
      won: 0,
      lost: 0,
    };
  const feesCollected =
    (await q.one(env.DB, "SELECT COALESCE(SUM(fee), 0) AS total FROM withdrawals WHERE status = 'paid'")) || { total: 0 };
  const feesToday =
    (await q.one(
      env.DB,
      "SELECT COALESCE(SUM(fee), 0) AS total FROM withdrawals WHERE status = 'paid' AND paid_at >= ?",
      dayStart
    )) || { total: 0 };
  const roundsToday =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE created_at >= ? AND (demo = 0 OR demo IS NULL)", dayStart)) || { n: 0 };
  const demoRoundsToday =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE created_at >= ? AND demo = 1", dayStart)) || { n: 0 };
  const openRounds =
    (await q.one(env.DB, "SELECT COUNT(*) AS n FROM rounds WHERE status IN ('running', 'settling') AND (demo = 0 OR demo IS NULL)")) || { n: 0 };
  const depositsToday =
    (await q.one(
      env.DB,
      "SELECT COUNT(*) AS n, COALESCE(SUM(coins), 0) AS total FROM deposits WHERE created_at >= ? AND status = 'paid'",
      dayStart
    )) || { n: 0, total: 0 };
  const seriesRows =
    (
      await q.all(
        env.DB,
        "SELECT day, COALESCE(SUM(wagered), 0) AS wagered, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(lost), 0) AS lost FROM limits GROUP BY day ORDER BY day DESC LIMIT 14"
      )
    ).results || [];
  const roundsByDay =
    (
      await q.all(
        env.DB,
        "SELECT strftime('%Y-%m-%d', created_at, 'unixepoch', '+3 hours') AS day, COUNT(*) AS n FROM rounds GROUP BY day ORDER BY day DESC LIMIT 14"
      )
    ).results || [];
  const roundsByDayMap = new Map(roundsByDay.map((r) => [r.day, r.n]));
  const series = seriesRows
    .map((r) => ({ day: r.day, wagered: r.wagered, won: r.won, lost: r.lost, rounds: roundsByDayMap.get(r.day) || 0 }))
    .reverse();
  const topPlayers =
    (
      await q.all(
        env.DB,
        "SELECT u.id, u.margy_uid, u.mock, u.handle, u.nickname, u.avatar, COALESCE(SUM(l.wagered), 0) AS wagered, COALESCE(SUM(l.won), 0) AS won, COALESCE(SUM(l.lost), 0) AS lost " +
          "FROM limits l JOIN users u ON u.id = l.user_id GROUP BY u.id ORDER BY wagered DESC LIMIT 10"
      )
    ).results || [];
  const appNow = await appRow(env);
  const profitToday = totals.lost - totals.won + (feesToday.total || 0);
  for (const u of users) u.admin = isAdmin(env, u);
  for (const u of topPlayers) u.admin = isAdmin(env, u);
  const promos =
    (
      await q.all(
        env.DB,
        "SELECT id, type, amount, max_uses, used_count, expires_at, active, created_at FROM promo_codes ORDER BY created_at DESC LIMIT 30"
      )
    ).results || [];
  const deposits =
    (
      await q.all(
        env.DB,
        "SELECT d.id, d.user_id, d.coins, d.status, d.margy_ref, d.created_at, u.handle, u.nickname, u.avatar " +
          "FROM deposits d JOIN users u ON u.id = d.user_id ORDER BY d.created_at DESC LIMIT 15"
      )
    ).results || [];
  return json({
    ok: true,
    admin: {
      overview: {
        ...reserve,
        users: usersCount,
        queue: queueCount,
        today: {
          day,
          wagered: totals.wagered,
          won: totals.won,
          lost: totals.lost,
          rounds: roundsToday.n || 0,
          demoRounds: demoRoundsToday.n || 0,
          profit: profitToday,
          fees: feesToday.total || 0,
          deposits: depositsToday.n || 0,
          depositsTotal: depositsToday.total || 0,
        },
        allTime: { wagered: allTotals.wagered, won: allTotals.won, lost: allTotals.lost, feesCollected: feesCollected.total || 0 },
        openRounds: openRounds.n || 0,
        reservePct: reservePct(appNow),
        paused: !!(appNow && appNow.paused),
        pauseText: (appNow && appNow.pause_text) || "",
        series,
        topPlayers,
        feeBps,
        feeRefreshAt: feeRefreshAt(),
        mock: cfg.mock,
        limits: {
          minBet: cfg.minBet,
          maxBet: cfg.maxBet,
          dailyWager: cfg.dailyWager,
          maxWin: cfg.maxWin,
          minDeposit: cfg.minDeposit,
          minWithdraw: cfg.minWithdraw,
        },
      },
      users,
      withdrawals,
      rounds,
      actions,
      deposits,
      promos,
    },
  });
}

export async function adminFindUser(env, body) {
  let row = null;
  if (body.userId) row = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", String(body.userId));
  else if (body.uid) row = await q.one(env.DB, "SELECT * FROM users WHERE margy_uid = ?", String(body.uid));
  if (!row) throw new HttpError("Пользователь не найден", 404);
  return row;
}

export async function handleAdminAction(env, user, body) {
  await requireAdmin(env, user);
  const action = String(body.action || "");
  if (action === "reserve-pct") {
    const pct = body.pct;
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) {
      throw new HttpError("Доля должна быть целым числом от 1 до 100", 400);
    }
    const before = reservePct(await appRow(env));
    if (body.expectedPct !== undefined && body.expectedPct !== before) {
      throw new HttpError("Доля уже изменилась. Открой настройку заново.", 409);
    }
    const saved = await q.run(env.DB,
      "UPDATE app SET reserve_pct = ? WHERE id = 1 AND COALESCE(reserve_pct, 50) = ?", pct, before);
    if (!saved.meta.changes) throw new HttpError("Обнови данные резерва", 409);
    await auditAdmin(env, user, action, "app", { before, pct });
    return json({ ok: true });
  }
  if (action === "pause") {
    const paused = body.paused ? 1 : 0;
    const text = String(body.text || "").trim().slice(0, 200);
    await q.run(env.DB, "UPDATE app SET paused = ?, pause_text = ? WHERE id = 1", paused, text);
    await auditAdmin(env, user, action, "app", { paused: !!paused, text });
    return json({ ok: true });
  }
  if (action === "sync-budget") {
    await syncBudget(env, true);
    await auditAdmin(env, user, action, "app", {});
    return json({ ok: true });
  }
  if (action === "process-queue") {
    await processQueue(env);
    await auditAdmin(env, user, action, "queue", {});
    return json({ ok: true });
  }
  if (action === "chips") {
    const target = await adminFindUser(env, body);
    await ensureWallet(env, target.id);
    const wallet = await q.one(env.DB, "SELECT chips FROM wallets WHERE user_id = ?", target.id);
    const before = wallet ? wallet.chips : 0;
    let after;
    if (body.set !== undefined) {
      after = Math.max(0, Math.floor(Number(body.set)) || 0);
      const applied = await q.run(
        env.DB,
        "UPDATE wallets SET chips = ?, updated_at = ? WHERE user_id = ? AND chips = ?",
        after,
        nowSec(),
        target.id,
        before
      );
      if (!applied.meta.changes) throw new HttpError("Баланс изменился, обнови панель", 409);
    } else {
      const delta = Math.floor(Number(body.delta)) || 0;
      after = Math.max(0, before + delta);
      await q.run(
        env.DB,
        "UPDATE wallets SET chips = MAX(0, chips + ?), updated_at = ? WHERE user_id = ?",
        delta,
        nowSec(),
        target.id
      );
    }
    await auditAdmin(env, user, action, target.id, { before, after, delta: body.delta, set: body.set });
    return json({ ok: true });
  }
  if (action === "self-exclude") {
    const target = await adminFindUser(env, body);
    const days = Math.max(0, Math.min(365, Math.floor(Number(body.days) || 0)));
    const until = days ? nowSec() + days * 86400 : 0;
    await q.run(env.DB, "UPDATE users SET self_exclude_until = ? WHERE id = ?", until, target.id);
    await auditAdmin(env, user, action, target.id, { days, until });
    return json({ ok: true });
  }
  if (action === "withdraw-pay" || action === "withdraw-reject" || action === "withdraw-requeue") {
    const id = String(body.withdrawalId || "");
    const row = await q.one(env.DB, "SELECT * FROM withdrawals WHERE id = ?", id);
    if (!row) throw new HttpError("Заявка не найдена", 404);
    if (action === "withdraw-requeue") {
      if (row.status !== "review") throw new HttpError("Заявку можно вернуть в очередь только из review", 409);
      if (row.grant_state === "unknown" || row.grant_state === "sent") {
        throw new HttpError(
          "Исход гранта Margy неопределён: сверьте баланс Margy вручную и оплатите через withdraw-pay с force:true",
          409
        );
      }
      const requeued = await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'queued', grant_state = '', error = NULL WHERE id = ? AND status = 'review' AND COALESCE(grant_state, '') NOT IN ('unknown', 'sent')",
        id
      );
      if (!requeued.meta.changes) throw new HttpError("Статус заявки уже изменился", 409);
      await auditAdmin(env, user, action, id, {});
      return json({ ok: true });
    }
    if (action === "withdraw-reject") {
      if (row.grant_state === "unknown" || row.grant_state === "sent") {
        throw new HttpError(
          "Грант Margy уже отправлялся или имеет неизвестный исход: сначала сверьте баланс вручную",
          409
        );
      }
      const rejectedAt = nowSec();
      const rejection = await env.DB.batch([
        env.DB.prepare(
          "UPDATE withdrawals SET status = 'rejected' WHERE id = ? AND status IN ('queued', 'review') AND COALESCE(grant_state, '') NOT IN ('unknown', 'sent')"
        ).bind(id),
        // credit only if the status change above applied
        env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ? AND changes() = 1").bind(
          row.chips,
          rejectedAt,
          row.user_id
        ),
        env.DB.prepare(
          "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) SELECT ?, ?, 'withdraw_refund', ?, ?, ?, ?, ? WHERE changes() = 1"
        ).bind(randomId(), row.user_id, row.chips, id, "Возврат отклонённой заявки на вывод", rejectedAt, `wd-refund:${id}`),
      ]);
      if (!rejection[0]?.meta?.changes) throw new HttpError("Заявку уже нельзя отклонить", 409);
      await auditAdmin(env, user, action, id, { chips: row.chips });
      return json({ ok: true });
    }
    if (row.grant_state === "unknown" && !body.force) {
      throw new HttpError(
        "Исход гранта Margy неопределён: сверьте баланс Margy вручную; повторная выплата только с force:true",
        409
      );
    }
    const claimed = await q.run(
      env.DB,
      "UPDATE withdrawals SET status = 'processing' WHERE id = ? AND status IN ('queued', 'review')",
      id
    );
    if (!claimed.meta.changes) throw new HttpError("Заявку уже обрабатывают или она закрыта", 409);
    const owner = await q.one(env.DB, "SELECT * FROM users WHERE id = ?", row.user_id);
    const freshRow = await q.one(env.DB, "SELECT grant_state FROM withdrawals WHERE id = ?", id);
    if (freshRow && freshRow.grant_state === "unknown" && !body.force) {
      await q.run(env.DB, "UPDATE withdrawals SET status = 'review' WHERE id = ? AND status = 'processing'", id);
      throw new HttpError(
        "Исход гранта Margy неопределён: сверьте баланс Margy вручную; повторная выплата только с force:true",
        409
      );
    }
    const sentMark = await q.run(
      env.DB,
      "UPDATE withdrawals SET grant_state = 'sent', grant_attempts = COALESCE(grant_attempts, 0) + 1 WHERE id = ? AND status = 'processing'",
      id
    );
    if (!sentMark.meta || sentMark.meta.changes !== 1) {
      throw new HttpError("Заявку уже обрабатывают или она закрыта", 409);
    }
    let grantData;
    try {
      grantData = await coinGrant(env, owner, row.coins, `wd:${row.id}`);
    } catch (error) {
      await q.run(
        env.DB,
        "UPDATE withdrawals SET status = 'review', grant_state = 'unknown', error = ? WHERE id = ?",
        String(error.message || error).slice(0, 200),
        id
      );
      throw new HttpError("Margy отклонил выплату: " + String(error.message || error).slice(0, 160), 502);
    }
    const ref = String((grantData && (grantData.reference || grantData.id || grantData.tx)) || row.margy_ref || "");
    const t = nowSec();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE withdrawals SET status = 'paid', grant_state = 'confirmed', paid_at = ?, margy_ref = ?, error = NULL WHERE id = ? AND status = 'processing'"
      ).bind(t, ref, id),
      env.DB.prepare(
        "INSERT INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'withdraw', ?, ?, ?, ?, ?)"
      ).bind(randomId(), row.user_id, row.coins, id, `Вывод фишек, комиссия ${row.fee}`, t, `wd:${id}`),
      env.DB.prepare("UPDATE users SET coins = coins + ?, coins_at = ? WHERE id = ?").bind(
        row.coins,
        t,
        row.user_id
      ),
      env.DB.prepare("UPDATE app SET budget_local = budget_local - ? WHERE id = 1").bind(row.coins),
    ]);
    await auditAdmin(env, user, action, id, { coins: row.coins, force: !!body.force });
    return json({ ok: true });
  }
  if (action === "deposit-paid" || action === "deposit-failed") {
    const depId = String(body.depositId || "");
    const dep = await q.one(env.DB, "SELECT * FROM deposits WHERE id = ?", depId);
    if (!dep) throw new HttpError("Депозит не найден", 404);
    if (action === "deposit-failed") {
      const failed = await q.run(
        env.DB,
        "UPDATE deposits SET status = 'failed' WHERE id = ? AND status IN ('review', 'pending')",
        depId
      );
      if (!failed.meta || failed.meta.changes !== 1) throw new HttpError("Депозит уже закрыт", 409);
      await auditAdmin(env, user, action, depId, { coins: dep.coins });
      return json({ ok: true });
    }
    await ensureWallet(env, dep.user_id);
    const claimedDep = await q.run(
      env.DB,
      "UPDATE deposits SET status = 'paid' WHERE id = ? AND status IN ('review', 'pending')",
      depId
    );
    if (!claimedDep.meta || claimedDep.meta.changes !== 1) throw new HttpError("Депозит уже закрыт", 409);
    await env.DB.batch([
      env.DB.prepare("UPDATE wallets SET chips = chips + ?, updated_at = ? WHERE user_id = ?").bind(
        dep.coins,
        nowSec(),
        dep.user_id
      ),
      env.DB.prepare("UPDATE app SET budget_local = budget_local + ? WHERE id = 1").bind(dep.coins),
      env.DB.prepare(
        "INSERT OR IGNORE INTO ledger (id, user_id, kind, delta, ref, note, created_at, idem) VALUES (?, ?, 'deposit', ?, ?, ?, ?, ?)"
      ).bind(randomId(), dep.user_id, -dep.coins, depId, "Покупка фишек (вручную)", nowSec(), `dep:${depId}`),
    ]);
    await auditAdmin(env, user, action, depId, { coins: dep.coins, userId: dep.user_id });
    return json({ ok: true });
  }
  if (action === "promo-create") {
    const type = body.type === "bonus" ? "bonus" : "chips";
    const amount = Math.floor(Number(body.amount));
    if (!Number.isFinite(amount) || amount < 1 || amount > 1000000) {
      throw new HttpError("Сумма промокода — от 1 до 1000000", 400);
    }
    const maxUses = Math.max(1, Math.min(100000, Math.floor(Number(body.maxUses) || 1)));
    const days = Math.max(1, Math.min(365, Math.floor(Number(body.expiresDays) || 30)));
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const buf = new Uint8Array(8);
    crypto.getRandomValues(buf);
    const code = Array.from(buf, (b) => alphabet[b % alphabet.length]).join("");
    const id = randomId();
    await q.run(
      env.DB,
      "INSERT INTO promo_codes (id, code_hash, type, amount, max_uses, used_count, expires_at, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, 1, ?, ?)",
      id,
      await sha256Hex(code),
      type,
      amount,
      maxUses,
      nowSec() + days * 86400,
      String(user.margy_uid || user.id),
      nowSec()
    );
    await auditAdmin(env, user, action, id, { type, amount, maxUses, days });
    return json({ ok: true, code });
  }
  if (action === "promo-disable") {
    await q.run(env.DB, "UPDATE promo_codes SET active = 0 WHERE id = ?", String(body.promoId || ""));
    await auditAdmin(env, user, action, String(body.promoId || ""), {});
    return json({ ok: true });
  }
  throw new HttpError("Неизвестное действие админа", 400);
}

// ---------- PvP arena (1v1 duels: coinflip, dice, war, durak) ----------
