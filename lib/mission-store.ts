import { randomUUID } from 'crypto'
import { asc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { books, dayOverrides, daysOff, deliveryShifts, userStats, ytSubs } from '@/lib/db/schema'
import type { ExtraBlock } from '@/lib/plan'
import { todayString } from '@/lib/utils'

// Writes shared by the Mission page's server actions (session cookie) and
// /api/agent (machine secret). No auth here: callers check it first. Not a
// 'use server' module on purpose, so none of this is callable from a browser.

const DATE = /^\d{4}-\d{2}-\d{2}$/
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export type ShiftInput = { date: string; start: string; end: string; start2?: string; end2?: string }

// One row per date, up to two shifts (lunch + dinner doubles). A pair with a
// blank time is no shift; no valid pair at all deletes the day.
export async function writeShifts(entries: ShiftInput[]): Promise<number> {
  let saved = 0
  for (const e of entries.slice(0, 31)) {
    if (!DATE.test(e.date)) continue
    const pairs = [[e.start, e.end], [e.start2, e.end2]]
      .filter(([s, x]) => HHMM.test(s ?? '') && HHMM.test(x ?? '')) as [string, string][]
    if (pairs.length) {
      const row = { start: pairs[0][0], end: pairs[0][1], start2: pairs[1]?.[0] ?? null, end2: pairs[1]?.[1] ?? null }
      await db.insert(deliveryShifts).values({ date: e.date, ...row })
        .onConflictDoUpdate({ target: deliveryShifts.date, set: row })
      saved++
    } else {
      await db.delete(deliveryShifts).where(eq(deliveryShifts.date, e.date))
    }
  }
  return saved
}

// Mark dates as days off (nothing planned) or back to normal.
export async function writeDaysOff(entries: { date: string; off: boolean }[]): Promise<number> {
  let n = 0
  for (const e of entries.slice(0, 31)) {
    if (!DATE.test(e.date)) continue
    if (e.off) await db.insert(daysOff).values({ date: e.date }).onConflictDoNothing()
    else await db.delete(daysOff).where(eq(daysOff.date, e.date))
    n++
  }
  return n
}

export type FixedInput = { title: string; start: string; end: string; steps?: string[] }
export type OverrideInput = { date: string; gym?: number | null; remove?: string[]; add?: ExtraBlock[]; fixed?: FixedInput[] }

const str = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max

// Replace a date's one-off plan changes. Nothing left to change = row deleted.
export async function writeOverrides(entries: OverrideInput[]): Promise<number> {
  let n = 0
  for (const e of entries.slice(0, 31)) {
    if (!DATE.test(e.date)) continue
    const gym = Number.isInteger(e.gym) && e.gym! >= 0 && e.gym! <= 4 ? e.gym! : null
    const remove = (Array.isArray(e.remove) ? e.remove : []).filter(t => str(t, 80)).slice(0, 20)
    const add = (Array.isArray(e.add) ? e.add : [])
      .filter(b => b && str(b.title, 80) && Number.isInteger(b.minutes) && b.minutes >= 5 && b.minutes <= 240)
      .slice(0, 8)
      .map(b => ({
        title: b.title.trim(),
        minutes: b.minutes,
        ...(Number.isInteger(b.min) && b.min! >= 5 && b.min! <= b.minutes ? { min: b.min } : {}),
        steps: (Array.isArray(b.steps) ? b.steps : []).filter(s => str(s, 200)).slice(0, 12),
      }))
    const fixed = (Array.isArray(e.fixed) ? e.fixed : [])
      .filter(f => f && str(f.title, 80) && HHMM.test(f.start) && HHMM.test(f.end))
      .slice(0, 4)
      .map(f => ({ title: f.title.trim(), start: f.start, end: f.end, steps: (Array.isArray(f.steps) ? f.steps : []).filter(s => str(s, 200)).slice(0, 8) }))
    if (gym === null && !remove.length && !add.length && !fixed.length) {
      await db.delete(dayOverrides).where(eq(dayOverrides.date, e.date))
    } else {
      const row = { gym, remove: JSON.stringify(remove), add: JSON.stringify(add), fixed: JSON.stringify(fixed) }
      await db.insert(dayOverrides).values({ date: e.date, ...row })
        .onConflictDoUpdate({ target: dayOverrides.date, set: row })
    }
    n++
  }
  return n
}

// What a month has to cover (rent, cards). Private, so it lives here, not in code.
export async function writeBills(amount: number) {
  if (!(amount >= 0 && amount < 1_000_000)) return false
  await db.insert(userStats).values({ id: 1, monthlyBills: amount })
    .onConflictDoUpdate({ target: userStats.id, set: { monthlyBills: amount } })
  return true
}

export async function writeTeslaTarget(amount: number) {
  if (!(amount > 0 && amount < 1_000_000)) return false
  await db.insert(userStats).values({ id: 1, teslaTarget: amount })
    .onConflictDoUpdate({ target: userStats.id, set: { teslaTarget: amount } })
  return true
}

// Put money aside (or take it back out with a negative amount). Never below 0.
export async function addTeslaSaved(amount: number) {
  if (!(Math.abs(amount) > 0 && Math.abs(amount) < 1_000_000)) return false
  await db.insert(userStats).values({ id: 1, teslaSaved: Math.max(0, amount) })
    .onConflictDoUpdate({ target: userStats.id, set: { teslaSaved: sql`max(0, coalesce(${userStats.teslaSaved}, 0) + ${amount})` } })
  return true
}

export async function logSubs(count: number, date = todayString()) {
  const n = Math.round(count)
  if (!DATE.test(date) || !(n >= 0 && n < 1_000_000_000)) return false
  await db.insert(ytSubs).values({ id: randomUUID(), date, subs: n })
  return true
}

// Make `book` the one being read now. The book it replaces goes back to the
// front of the queue untouched; it wasn't finished.
export async function startReading(book: { title: string; author?: string | null; kind?: string }) {
  const title = book.title.trim().slice(0, 120)
  if (!title) return null
  const all = await db.select().from(books).orderBy(asc(books.queueOrder))
  const today = todayString()

  for (const b of all.filter(b => b.status === 'reading' && b.title !== title)) {
    await db.update(books).set({ status: 'queued', startedAt: null }).where(eq(books.id, b.id))
  }

  const existing = all.find(b => b.title.toLowerCase() === title.toLowerCase() && b.status !== 'done')
  if (existing) {
    await db.update(books).set({ status: 'reading', startedAt: existing.startedAt ?? today }).where(eq(books.id, existing.id))
    return existing.id
  }
  const id = randomUUID()
  await db.insert(books).values({
    id, title, author: book.author?.trim().slice(0, 80) || null,
    kind: book.kind === 'nonfiction' ? 'nonfiction' : 'fiction',
    status: 'reading', queueOrder: (all[0]?.queueOrder ?? 1) - 1, startedAt: today,
  })
  return id
}
