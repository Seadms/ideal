import { Fragment } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { and, asc, eq, gte, lte } from 'drizzle-orm'
import { db } from '@/lib/db'
import { dayOverrides, daysOff, deliveryShifts, splitDays, splitExercises } from '@/lib/db/schema'
import { getCalendarEvents, calendarConfigured } from '@/lib/calendar'
import { isUnlocked } from '@/lib/auth'
import { buildDay, clock, DATE_NIGHT, GYM_DOWS, pickDateNight, toMinutes, type Area, type ExtraBlock } from '@/lib/plan'
import { todayString, todayDow, hmInAppTz, getWeekStart, shiftDays, cn } from '@/lib/utils'

const DOT: Record<Area, string> = {
  fixed: 'bg-sky-400',
  drive: 'bg-amber-400',
  money: 'bg-emerald-400',
  body: 'bg-rose-400',
  mind: 'bg-violet-400',
  home: 'bg-teal-400',
  self: 'bg-zinc-500',
}

// Server component: today, fully time-blocked. Calendar events and Kayd's
// shift go in first; lib/plan.ts fills the rest. Shift data is private, so it
// is only read for a real session.
export async function DayPlan() {
  const today = todayString()
  const dow = todayDow()
  const unlocked = await isUnlocked()

  // The whole week (Mon–Sun) of shifts and days off: date night is picked from it.
  const weekStart = getWeekStart(today)
  const weekEnd = shiftDays(weekStart, 6)
  const [days, weekShifts, weekOff, overrideRows] = await Promise.all([
    db.select().from(splitDays).orderBy(asc(splitDays.dayOrder)),
    unlocked ? db.select().from(deliveryShifts).where(and(gte(deliveryShifts.date, weekStart), lte(deliveryShifts.date, weekEnd))) : [],
    unlocked ? db.select().from(daysOff).where(and(gte(daysOff.date, weekStart), lte(daysOff.date, weekEnd))) : [],
    unlocked ? db.select().from(dayOverrides).where(eq(dayOverrides.date, today)) : [],
  ])
  const override = overrideRows[0]
  const parse = <T,>(json: string | null | undefined): T[] => {
    try { return json ? JSON.parse(json) : [] } catch { return [] }
  }

  if (weekOff.some(o => o.date === today)) {
    return (
      <section>
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Today&apos;s plan</h2>
        <div className="rounded-xl border border-zinc-900 bg-zinc-900/30 px-4 py-6 text-center">
          <p className="text-sm font-semibold text-zinc-100">Day off</p>
          <p className="mt-1 text-xs text-zinc-500">Nothing scheduled. Enjoy it.</p>
        </div>
      </section>
    )
  }

  // A moved gym day (override) wins over the weekly Mon/Tue/Thu/Fri pattern.
  const gi = override?.gym != null ? override.gym - 1 : GYM_DOWS.indexOf(dow)
  const gymDay = gi >= 0 ? (days[gi]?.name ?? `Day ${gi + 1}`) : null
  const exercises = gi >= 0 && days[gi]
    ? await db.select().from(splitExercises).where(eq(splitExercises.splitDayId, days[gi].id)).orderBy(asc(splitExercises.exerciseOrder))
    : []

  let busy: { start: number; end: number; title: string; steps?: string[] }[] = []
  if (calendarConfigured()) {
    try {
      const now = new Date()
      const events = await getCalendarEvents(new Date(now.getTime() - 24 * 3600_000), new Date(now.getTime() + 24 * 3600_000))
      busy = events
        .filter(e => e.dayKey === today && !e.allDay && e.end)
        .map(e => {
          const start = toMinutes(hmInAppTz(e.start))
          const end = toMinutes(hmInAppTz(e.end!))
          return { start, end: end > start ? end : 24 * 60, title: e.title } // past midnight = rest of day
        })
    } catch {
      // Calendar down: plan the day without it rather than show nothing.
    }
  }

  const pairs = (row: (typeof weekShifts)[number] | undefined) => row
    ? [[row.start, row.end], [row.start2, row.end2]]
        .filter((p): p is [string, string] => !!p[0] && !!p[1])
        .map(([s, e]) => ({ start: toMinutes(s), end: toMinutes(e) }))
    : []
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDays(weekStart, i)
    return { date, dow: (i + 1) % 7, shifts: pairs(weekShifts.find(w => w.date === date)) }
  })
  const dateNight = pickDateNight(week, weekOff.map(o => o.date)) === today
  if (dateNight) busy.push({ start: DATE_NIGHT.start, end: DATE_NIGHT.end, title: DATE_NIGHT.title, steps: DATE_NIGHT.steps })
  // Set-time blocks for this date (date night) behave like calendar events.
  for (const f of parse<{ title: string; start: string; end: string; steps?: string[] }>(override?.fixed)) {
    busy.push({ start: toMinutes(f.start), end: toMinutes(f.end), title: f.title, steps: f.steps?.length ? f.steps : undefined })
  }
  const shifts = pairs(weekShifts.find(w => w.date === today))
  const { blocks, skipped } = buildDay({
    dow, busy, shifts, gymDay,
    remove: [...parse<string>(override?.remove), ...(dateNight ? ['Dinner'] : [])],
    add: parse<ExtraBlock>(override?.add),
  })
  // Gym block: the day's actual exercises from the split on Body.
  const gym = blocks.find(b => b.area === 'body' && b.title.startsWith('Gym'))
  if (gym && exercises.length) {
    gym.steps = [
      ...(gym.steps ?? []),
      ...exercises.map(e => (e.target ? `${e.name} — ${e.target}` : e.name)),
      'Log your sets on Body.',
    ]
  }
  const nowMin = toMinutes(hmInAppTz(new Date()))
  // Between blocks, a red rule marks "now" so the next thing is obvious.
  const inBlock = blocks.some(b => b.start <= nowMin && nowMin < b.end)
  const ruleAt = inBlock ? -1 : blocks.findIndex(b => b.start > nowMin)
  const nowRule = (
    <li aria-label="current time" className="flex items-center gap-2 px-2 py-1">
      <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
      <span className="h-px flex-1 bg-red-400/40" />
      <span className="text-[10px] font-medium tabular-nums text-red-400/80">{clock(nowMin)}</span>
    </li>
  )

  return (
    <section>
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Today&apos;s plan</h2>
        <Link href="/mission" className="text-[11px] text-zinc-600 hover:text-zinc-400 transition-colors">
          {shifts.length ? `Kayd ${shifts.map(s => `${clock(s.start)}–${clock(s.end)}`).join(', ')}` : 'No shift today · set shifts'}
        </Link>
      </div>
      <ol className="rounded-xl border border-zinc-900 bg-zinc-900/30 px-3 py-2">
        {blocks.map((b, i) => {
          const marker = b.start === b.end
          const past = b.end <= nowMin && !marker
          const current = b.start <= nowMin && nowMin < b.end
          return (
            <Fragment key={`${b.title}-${b.start}-${i}`}>
            {i === ruleAt && nowRule}
            <li className={cn('rounded-lg', current && 'bg-zinc-800/60 ring-1 ring-zinc-700', past && 'opacity-40 has-[details[open]]:opacity-100')}>
              {/* Native disclosure: tap a block to see exactly what to do. The
                  current block starts open. */}
              <details open={current} className="group">
                <summary className="flex cursor-pointer list-none gap-3 px-2 py-2 [&::-webkit-details-marker]:hidden">
                  <span className="w-[4.5rem] shrink-0 pt-0.5 text-right text-[11px] leading-tight tabular-nums text-zinc-500">
                    {clock(b.start)}
                    {!marker && <span className="block text-zinc-700">{clock(b.end)}</span>}
                  </span>
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[b.area])} />
                  <p className={cn('min-w-0 flex-1 text-sm', current ? 'font-semibold text-zinc-100' : 'text-zinc-200')}>
                    {b.title}
                    {current && <span className="ml-2 text-[10px] font-medium uppercase tracking-wider text-red-400">now</span>}
                  </p>
                  {b.steps && (
                    <ChevronDown size={14} className="mt-0.5 shrink-0 text-zinc-600 transition-transform group-open:rotate-180" />
                  )}
                </summary>
                {b.steps && (
                  <ol className="list-decimal space-y-1 pb-3 pl-[7rem] pr-3 text-xs leading-relaxed text-zinc-400 marker:text-zinc-600">
                    {b.steps.map(step => <li key={step}>{step}</li>)}
                  </ol>
                )}
              </details>
            </li>
            </Fragment>
          )
        })}
      </ol>
      {skipped.length > 0 && (
        <p className="mt-2 text-xs text-zinc-600">No room today: {skipped.join(', ')}.</p>
      )}
    </section>
  )
}

export function DayPlanSkeleton() {
  return (
    <section>
      <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Today&apos;s plan</h2>
      <div className="rounded-xl border border-zinc-900 bg-zinc-900/30 px-4 py-3 space-y-3">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="flex items-center gap-3 animate-pulse">
            <span className="h-3 w-16 rounded bg-zinc-800/80" />
            <span className="h-2 w-2 rounded-full bg-zinc-800/80" />
            <span className="h-3 flex-1 max-w-[60%] rounded bg-zinc-800/80" />
          </div>
        ))}
      </div>
    </section>
  )
}
