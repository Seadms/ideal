import { randomUUID } from 'crypto'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { books, daysOff, deliveryShifts } from '@/lib/db/schema'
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
