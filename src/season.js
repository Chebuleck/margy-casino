// The New Year event: decorations and a badge that only exists during it.
import { q, nowSec, HttpError } from "./core.js";

export const HOLIDAY_YEAR = 2027;
// Moscow time, both ends included
export const HOLIDAY_FROM = Math.floor(Date.parse("2026-12-26T00:00:00+03:00") / 1000);
export const HOLIDAY_TO = Math.floor(Date.parse("2027-01-10T23:59:59+03:00") / 1000);

export const holidayOn = (t = nowSec()) => t >= HOLIDAY_FROM && t <= HOLIDAY_TO;

export async function holidayState(env, userId) {
  const badge = !!(await q.one(env.DB, "SELECT 1 AS x FROM holiday_badges WHERE user_id = ?", userId));
  return { on: holidayOn(), badge, year: HOLIDAY_YEAR };
}

export async function handleHolidayClaim(env, user) {
  if (!holidayOn()) throw new HttpError("Новогодний бейдж больше не выдаётся", 410);
  await q.run(env.DB, "INSERT OR IGNORE INTO holiday_badges (user_id, at) VALUES (?, ?)", user.id, nowSec());
  return { ok: true, holiday: await holidayState(env, user.id) };
}
