// ── Agent door ────────────────────────────────────────────────────────────────
// Lets Claude write the weekly DoorDash shifts (from a photo of Kayd's
// schedule) and the current book straight into the live database. Turso's
// credentials are Vercel Secrets that never leave Vercel, so this is the only
// way in from outside the app.
//
// Auth: `Authorization: Bearer <CRON_SECRET>` only — never a query param, so
// the secret stays out of URLs and logs. Unlike /api/tick there is no
// "no secret configured" bypass: no secret, no door.
//
//   GET  → 204 if the secret is right (an auth check that touches nothing)
//   POST { shifts?: [{ date, start, end, start2?, end2? }], reading?: { title, author?, kind? },
//          daysOff?: [{ date, off }],
//          overrides?: [{ date, gym?: 0–4, remove?: [title], add?: [{ title, minutes, min?, steps }],
//                        fixed?: [{ title, start, end, steps? }] }],
//          bills?: number, subs?: { count, date? }, tesla?: { target?, add? } }

import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { timingSafeEqual } from 'crypto'
import { initDb } from '@/lib/db'
import { addTeslaSaved, logSubs, startReading, writeBills, writeTeslaTarget, writeDaysOff, writeOverrides, writeShifts, type OverrideInput, type ShiftInput } from '@/lib/mission-store'

export const dynamic = 'force-dynamic'

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  const provided = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  if (!secret || !provided) return false
  const a = Buffer.from(provided)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: Request) {
  if (!authorized(request)) return new NextResponse('Unauthorized', { status: 401 })
  return new NextResponse(null, { status: 204 })
}

export async function POST(request: Request) {
  if (!authorized(request)) return new NextResponse('Unauthorized', { status: 401 })

  let body: {
    shifts?: ShiftInput[]
    reading?: { title: string; author?: string; kind?: string }
    daysOff?: { date: string; off: boolean }[]
    overrides?: OverrideInput[]
    bills?: number
    subs?: { count: number; date?: string }
    tesla?: { target?: number; add?: number }
  }
  try {
    body = await request.json()
  } catch {
    return new NextResponse('Bad JSON', { status: 400 })
  }

  await initDb()
  const shiftsSaved = Array.isArray(body.shifts) ? await writeShifts(body.shifts) : 0
  const readingId = body.reading?.title ? await startReading(body.reading) : null
  const daysOffSaved = Array.isArray(body.daysOff) ? await writeDaysOff(body.daysOff) : 0
  const overridesSaved = Array.isArray(body.overrides) ? await writeOverrides(body.overrides) : 0
  const billsSaved = typeof body.bills === 'number' ? await writeBills(body.bills) : false
  const subsSaved = body.subs ? await logSubs(Number(body.subs.count), body.subs.date) : false
  const teslaSaved = typeof body.tesla?.target === 'number' ? await writeTeslaTarget(body.tesla.target) : false
  const teslaAdded = typeof body.tesla?.add === 'number' ? await addTeslaSaved(body.tesla.add) : false

  revalidatePath('/')
  revalidatePath('/mission')
  return NextResponse.json({ ok: true, shiftsSaved, daysOffSaved, overridesSaved, billsSaved, subsSaved, teslaSaved, teslaAdded, reading: readingId ? body.reading?.title : null })
}
