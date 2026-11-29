import Link from 'next/link'
import { asc, desc, gte, and, lte } from 'drizzle-orm'
import { Lock, Target, Car, BookOpen, Crown, ChevronRight, Youtube, Zap } from 'lucide-react'
import { db, initDb } from '@/lib/db'
import { books, chessRatings, deliveryShifts, incomeEntries, userStats, ytSubs } from '@/lib/db/schema'
import { isUnlocked } from '@/lib/auth'
import { GOAL, START, DEADLINE, STREAMS, STREAM_LABEL, CHESS_LADDER, SUBS_LADDER, daysBetween, usd, type Stream } from '@/lib/mission'
import { todayString, getWeekStart, shiftDays, cn } from '@/lib/utils'
import { pickDateNight, toMinutes } from '@/lib/plan'
import { PageHeader } from '@/components/ui/page-header'
import {
  IncomeForm, DeleteIncomeButton, ShiftsEditor, TeslaForm, FinishBookButton, AddBookForm, RemoveBookButton, NumberLogForm,
} from '@/components/mission/mission-forms'

export const dynamic = 'force-dynamic'

const label = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5', className)}>{children}</div>
}

function Heading({ icon: Icon, children }: { icon: typeof Target; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <Icon size={14} className="text-zinc-400" />
      <h2 className="text-sm font-semibold text-zinc-200">{children}</h2>
    </div>
  )
}

export default async function MissionPage() {
  await initDb()

  // Money and Kayd's schedule: never rendered without a real session.
  if (!(await isUnlocked())) {
    return (
      <div className="py-24 flex flex-col items-center gap-3 text-center">
        <Lock size={22} className="text-zinc-600" />
        <p className="text-sm text-zinc-400">Unlock the app on this device to see Mission.</p>
      </div>
    )
  }

  const today = todayString()
  const weekStart = getWeekStart(today)
  const twoWeeksEnd = shiftDays(weekStart, 13)

  const [income, shifts, allBooks, ratings, subs, stats] = await Promise.all([
    db.select().from(incomeEntries).orderBy(desc(incomeEntries.date), desc(incomeEntries.createdAt)),
    db.select().from(deliveryShifts).where(and(gte(deliveryShifts.date, weekStart), lte(deliveryShifts.date, twoWeeksEnd))),
    db.select().from(books).orderBy(asc(books.queueOrder)),
    db.select().from(chessRatings).orderBy(desc(chessRatings.date), desc(chessRatings.id)),
    db.select().from(ytSubs).orderBy(desc(ytSubs.date), desc(ytSubs.id)),
    db.select({ bills: userStats.monthlyBills, teslaTarget: userStats.teslaTarget, teslaSaved: userStats.teslaSaved }).from(userStats).limit(1),
  ])

  // ── Money ──
  const year = income.filter(e => e.date >= START && e.date < DEADLINE)
  const total = year.reduce((s, e) => s + e.amount, 0)
  const started = today >= START
  const daysLeft = Math.max(0, daysBetween(started ? today : START, DEADLINE))
  const monthsLeft = Math.max(daysLeft / 30.44, 1)
  const needPerMonth = Math.max(0, GOAL - total) / monthsLeft
  const month = today.slice(0, 7)
  const sumBy = (rows: typeof income, s: Stream) => rows.filter(e => e.stream === s).reduce((a, e) => a + e.amount, 0)
  const thisMonth = year.filter(e => e.date.startsWith(month))
  const monthTotal = thisMonth.reduce((s, e) => s + e.amount, 0)
  const pct = Math.min(100, (total / GOAL) * 100)

  // ── Shifts: this week + next ──
  const shiftMap = new Map(shifts.map(s => [s.date, s]))
  const shiftRows = Array.from({ length: 14 }, (_, i) => {
    const date = shiftDays(weekStart, i)
    const s = shiftMap.get(date)
    return { date, label: label(date), start: s?.start ?? '', end: s?.end ?? '', start2: s?.start2 ?? '', end2: s?.end2 ?? '' }
  })

  // ── Books ──
  const reading = allBooks.find(b => b.status === 'reading')
  const queued = allBooks.filter(b => b.status === 'queued')
  const doneThisYear = allBooks.filter(b => b.status === 'done' && (b.finishedAt ?? '') >= START).length
  const readingDay = reading?.startedAt ? daysBetween(reading.startedAt, today) + 1 : null
  const booksTarget = started ? Math.min(52, Math.floor(daysBetween(START, today) / 7) + 1) : 0

  // ── Chess ──
  const latest = ratings[0]?.rating ?? null
  const next = CHESS_LADDER.find(m => m.by >= today && (latest === null || latest < m.rating)) ?? CHESS_LADDER.at(-1)!

  // ── Date night: this week's evening she's off ──
  const dateNight = pickDateNight(shiftRows.slice(0, 7).map((r, i) => ({
    date: r.date,
    dow: (i + 1) % 7,
    shifts: [[r.start, r.end], [r.start2, r.end2]].filter(p => p[0] && p[1]).map(([s, e]) => ({ start: toMinutes(s), end: toMinutes(e) })),
  })))

  // ── YouTube ──
  const subsNow = subs[0]?.subs ?? null
  const subsNext = SUBS_LADDER.find(m => m.by >= today && (subsNow === null || subsNow < m.subs)) ?? SUBS_LADDER.at(-1)!

  // ── Bills: the month's must-cover, then everything else is runway ──
  const bills = stats[0]?.bills ?? null
  const earnedThisMonth = income.filter(e => e.date.startsWith(month)).reduce((s, e) => s + e.amount, 0)
  const billsPct = bills ? Math.min(100, (earnedThisMonth / bills) * 100) : 0

  // ── Tesla fund ──
  const teslaTarget = stats[0]?.teslaTarget ?? null
  const teslaSaved = stats[0]?.teslaSaved ?? 0
  const teslaPct = teslaTarget ? Math.min(100, (teslaSaved / teslaTarget) * 100) : 0

  return (
    <div className="space-y-7">
      <PageHeader title="Mission" ghost="$1M" sub="First million by Nov 30, 2027." />

      {/* The number */}
      <Card>
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-500">Earned toward $1M</p>
            <p className="mt-1.5 font-display text-4xl font-bold tabular-nums text-emerald-300">{usd(total)}</p>
          </div>
          <div className="text-right">
            <p className="font-display text-2xl font-bold tabular-nums text-zinc-200">{daysLeft}</p>
            <p className="text-xs text-zinc-500">{started ? 'days left' : `days from Nov 30`}</p>
          </div>
        </div>
        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-emerald-400" style={{ width: `${Math.max(pct, total > 0 ? 0.5 : 0)}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
          <p className="text-zinc-500">This month <span className="block text-sm font-semibold tabular-nums text-zinc-200">{usd(monthTotal)}</span></p>
          <p className="text-right text-zinc-500">Needed per month from here <span className="block text-sm font-semibold tabular-nums text-amber-300">{usd(Math.round(needPerMonth))}</span></p>
        </div>
        {bills !== null && (
          <div className="mt-4 border-t border-zinc-800 pt-3">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-zinc-500">Bills this month</span>
              <span className={cn('font-semibold tabular-nums', billsPct >= 100 ? 'text-emerald-300' : 'text-zinc-200')}>
                {usd(Math.min(earnedThisMonth, bills))} / {usd(bills)}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-sky-400" style={{ width: `${billsPct}%` }} />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-600">
              {billsPct >= 100 ? 'Covered. Extra hours go to the studio, not the car.' : 'Drive to cover this first. Past it, build.'}
            </p>
          </div>
        )}
      </Card>

      {/* Streams */}
      {teslaTarget !== null && (
        <section>
          <Heading icon={Zap}>Tesla fund</Heading>
          <Card className="space-y-3">
            <div className="flex items-baseline justify-between">
              <p className="font-display text-3xl font-bold tabular-nums text-zinc-100">{usd(teslaSaved)}</p>
              <p className="text-xs text-zinc-500">of <span className="font-semibold tabular-nums text-zinc-300">{usd(teslaTarget)}</span> down payment</p>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-red-400" style={{ width: `${teslaPct}%` }} />
            </div>
            <TeslaForm />
            <p className="text-[11px] leading-relaxed text-zinc-600">
              Buy when this is full and three months in a row covered bills plus the car (~$950/mo with insurance and
              self-driving) with money left for ads. Get an insurance quote, delivery coverage included, before you order.
            </p>
          </Card>
        </section>
      )}

      <section>
        <Heading icon={Target}>By stream</Heading>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {STREAMS.map(s => (
            <div key={s} className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-2.5">
              <p className="text-[11px] text-zinc-500">{STREAM_LABEL[s]}</p>
              <p className="text-sm font-semibold tabular-nums text-zinc-200">{usd(sumBy(thisMonth, s))}<span className="text-[10px] font-normal text-zinc-600"> this mo</span></p>
              <p className="text-[11px] tabular-nums text-zinc-600">{usd(sumBy(year, s))} this year</p>
            </div>
          ))}
        </div>
      </section>

      {/* Log it */}
      <Card>
        <p className="text-sm font-medium text-zinc-200 mb-1">Log money the day it lands</p>
        <p className="text-xs text-zinc-500 mb-3">Gross, when it actually arrives — a promise isn&apos;t income.</p>
        <IncomeForm today={today} />
        {income.length > 0 && (
          <ul className="mt-4 divide-y divide-zinc-800/60">
            {income.slice(0, 8).map(e => (
              <li key={e.id} className="flex items-center gap-3 py-2 text-xs">
                <span className="w-16 shrink-0 tabular-nums text-zinc-600">{e.date.slice(5)}</span>
                <span className="flex-1 min-w-0 truncate text-zinc-400">{STREAM_LABEL[e.stream as Stream] ?? e.stream}{e.note ? ` · ${e.note}` : ''}</span>
                <span className="tabular-nums font-medium text-emerald-300">{usd(e.amount)}</span>
                <DeleteIncomeButton id={e.id} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* DoorDash */}
      <section>
        <Heading icon={Car}>Kayd&apos;s shifts → your driving</Heading>
        <Card>
          <p className="text-xs text-zinc-500 mb-3">
            Driving fits inside her shift, skips anything on your calendar, and ends 30 minutes early so you&apos;re home first.
            Send the schedule each week and you get the full plan (areas, weather, events) back from Delivery HQ.
          </p>
          <p className="text-xs text-zinc-400 mb-3">
            Date night: <span className="font-semibold text-rose-300">{dateNight ? label(dateNight) : 'needs her schedule'}</span>
            <span className="text-zinc-600"> · picked from an evening she&apos;s off, weekends first</span>
          </p>
          <ShiftsEditor rows={shiftRows} />
        </Card>
      </section>

      {/* Mind */}
      <section>
        <Heading icon={BookOpen}>Book of the week</Heading>
        <Card className="space-y-4">
          {reading ? (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base font-semibold text-zinc-100">{reading.title}</p>
                <p className="text-xs text-zinc-500">
                  {reading.author ?? 'Unknown author'} · {reading.kind}
                  {readingDay && <> · day {readingDay} of 7{readingDay > 7 && <span className="text-amber-400"> — behind</span>}</>}
                </p>
              </div>
              <FinishBookButton />
            </div>
          ) : (
            <p className="text-sm text-zinc-500">Nothing in progress. Add a book below.</p>
          )}
          <p className="text-xs text-zinc-500">
            <span className="font-semibold tabular-nums text-zinc-300">{doneThisYear}</span> finished this year
            {started && <> · on pace for <span className="tabular-nums">{booksTarget}</span></>}
          </p>
          {queued.length > 0 && (
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-600 mb-1.5">Up next</p>
              <ol className="space-y-1">
                {queued.slice(0, 4).map(b => (
                  <li key={b.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-zinc-400">{b.title} <span className="text-zinc-600">· {b.author}</span></span>
                    <RemoveBookButton id={b.id} />
                  </li>
                ))}
              </ol>
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-300">Add a book</summary>
            <div className="mt-3"><AddBookForm /></div>
          </details>
        </Card>
      </section>

      <section>
        <Heading icon={Youtube}>YouTube: 100K subscribers</Heading>
        <Card className="space-y-3">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs text-zinc-500">Subscribers</p>
              <p className="font-display text-3xl font-bold tabular-nums text-zinc-100">{subsNow?.toLocaleString('en-US') ?? '—'}</p>
            </div>
            <p className="text-right text-xs text-zinc-500">
              Next: <span className="font-semibold tabular-nums text-rose-300">{subsNext.subs.toLocaleString('en-US')}</span>
              <span className="block">by {label(subsNext.by)}</span>
            </p>
          </div>
          <NumberLogForm kind="subs" />
          {subs.length > 1 && (
            <p className="text-[11px] tabular-nums text-zinc-600">
              {subs.slice(0, 8).reverse().map(s => s.subs.toLocaleString('en-US')).join(' → ')}
            </p>
          )}
        </Card>
      </section>

      <section>
        <Heading icon={Crown}>Chess: 500 → 1500</Heading>
        <Card className="space-y-3">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs text-zinc-500">Current rapid</p>
              <p className="font-display text-3xl font-bold tabular-nums text-zinc-100">{latest ?? '—'}</p>
            </div>
            <p className="text-right text-xs text-zinc-500">
              Next: <span className="font-semibold tabular-nums text-violet-300">{next.rating}</span>
              <span className="block">by {label(next.by)}</span>
            </p>
          </div>
          <NumberLogForm kind="chess" />
          {ratings.length > 1 && (
            <p className="text-[11px] tabular-nums text-zinc-600">
              {ratings.slice(0, 8).reverse().map(r => r.rating).join(' → ')}
            </p>
          )}
        </Card>
      </section>

      <Link href="/history" className="flex items-center justify-between rounded-xl border border-zinc-800 px-4 py-3 text-sm text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 transition-colors">
        History — last 60 days of habits and tasks
        <ChevronRight size={14} />
      </Link>
    </div>
  )
}
