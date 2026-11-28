'use server'

import { revalidatePath } from 'next/cache'
import { randomUUID } from 'crypto'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { books, chessRatings, deliveryShifts, incomeEntries } from '@/lib/db/schema'
import { isUnlocked } from '@/lib/auth'
import { todayString } from '@/lib/utils'
import { STREAMS, type Stream } from '@/lib/mission'

// Every action here writes private data (money, Kayd's schedule), and server
// actions are public endpoints — so each one checks the real session cookie,
// not the client-side lock screen.

const DATE = /^\d{4}-\d{2}-\d{2}$/
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

async function guard() {
  if (!(await isUnlocked())) throw new Error('Locked')
}

function touch() {
  revalidatePath('/')
  revalidatePath('/mission')
}

export async function addIncome(data: { date: string; stream: string; amount: number; note?: string }) {
  await guard()
  const amount = Math.round(Number(data.amount) * 100) / 100
  if (!DATE.test(data.date) || !STREAMS.includes(data.stream as Stream) || !(amount > 0 && amount < 10_000_000)) {
    return { ok: false }
  }
  await db.insert(incomeEntries).values({
    id: randomUUID(), date: data.date, stream: data.stream, amount,
    note: data.note?.trim().slice(0, 140) || null,
  })
  touch()
  return { ok: true }
}

export async function deleteIncome(id: string) {
  await guard()
  await db.delete(incomeEntries).where(eq(incomeEntries.id, id))
  touch()
}

// One row per date. Both times set = that day's shift; either blank = no shift.
export async function saveShifts(entries: { date: string; start: string; end: string }[]) {
  await guard()
  for (const e of entries.slice(0, 14)) {
    if (!DATE.test(e.date)) continue
    if (HHMM.test(e.start) && HHMM.test(e.end)) {
      await db.insert(deliveryShifts).values({ date: e.date, start: e.start, end: e.end })
        .onConflictDoUpdate({ target: deliveryShifts.date, set: { start: e.start, end: e.end } })
    } else {
      await db.delete(deliveryShifts).where(eq(deliveryShifts.date, e.date))
    }
  }
  touch()
  return { ok: true }
}

// Finish the current book and open the next one in the queue.
export async function finishBook() {
  await guard()
  const today = todayString()
  await db.update(books).set({ status: 'done', finishedAt: today }).where(eq(books.status, 'reading'))
  const next = await db.select().from(books).where(eq(books.status, 'queued')).orderBy(asc(books.queueOrder)).limit(1)
  if (next[0]) await db.update(books).set({ status: 'reading', startedAt: today }).where(eq(books.id, next[0].id))
  touch()
}

export async function addBook(data: { title: string; author?: string; kind: string }) {
  await guard()
  const title = data.title.trim().slice(0, 120)
  if (!title) return { ok: false }
  const last = await db.select().from(books).orderBy(asc(books.queueOrder))
  const order = (last.at(-1)?.queueOrder ?? 0) + 1
  const reading = last.some(b => b.status === 'reading')
  await db.insert(books).values({
    id: randomUUID(), title, author: data.author?.trim().slice(0, 80) || null,
    kind: data.kind === 'nonfiction' ? 'nonfiction' : 'fiction',
    status: reading ? 'queued' : 'reading', queueOrder: order,
    startedAt: reading ? null : todayString(),
  })
  touch()
  return { ok: true }
}

export async function removeQueuedBook(id: string) {
  await guard()
  await db.delete(books).where(and(eq(books.id, id), eq(books.status, 'queued')))
  touch()
}

export async function logChessRating(rating: number) {
  await guard()
  const r = Math.round(Number(rating))
  if (!(r >= 100 && r <= 3500)) return { ok: false }
  await db.insert(chessRatings).values({ id: randomUUID(), date: todayString(), rating: r })
  touch()
  return { ok: true }
}
