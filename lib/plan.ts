// ── Day planner ──────────────────────────────────────────────────────────────
// Turns "what's fixed today" into a full, time-blocked day so Daniel can open
// the app and know exactly what to do. Pure: no DB, no Date objects. The caller
// passes minutes-from-midnight in the app timezone, so this runs under plain
// `node scripts/plan-check.mjs`.
//
// Order of authority:
//   1. Fixed: calendar events (classes, appointments). Never move.
//   2. Driving: Kayd's shift window minus anything fixed, ending HOME_BUFFER
//      early so he's home when she is (Delivery HQ rule). Never moved outside
//      her shift to make up for a class.
//   3. Template: each block takes the earliest free slot inside its window,
//      most important first. If the window is full it slides earlier (down to
//      `earliest`) — dinner before a dinner-rush shift, reading in the
//      afternoon. Still no room: shrink to `min`, else drop and report it.
//      Never squeezed into sleep.

export type Area = 'fixed' | 'drive' | 'money' | 'body' | 'mind' | 'home' | 'self'

export interface Block {
  start: number // minutes from midnight, app timezone
  end: number
  title: string
  area: Area
  detail?: string
}

export interface PlanInput {
  dow: number // 0 = Sunday
  busy: { start: number; end: number; title: string }[]
  shift: { start: number; end: number } | null // Kayd's shift today
  gymDay: string | null // split day name on gym days
}

interface Template {
  title: string
  area: Area
  detail: string
  minutes: number
  min?: number // shrink to this before dropping
  from: number // preferred window
  to: number
  earliest?: number // may slide back this far when the window is taken
}

const h = (hh: number, mm = 0) => hh * 60 + mm
const STEP = 15
export const WAKE = h(7)
export const LIGHTS_OUT = h(23) // 8 hours, every night
const HOME_BUFFER = 30
const MIN_DRIVE = 45

// Mon, Tue, Thu, Fri → split days 1–4. Wed/Sat/Sun are rest days.
export const GYM_DOWS = [1, 2, 4, 5]

// The day's big money block. One video a week (record Mon, publish Thu), two
// Little Ocean days, two studio days, and a Sunday review that steers the rest.
const DEEP: Record<number, { title: string; detail: string }> = {
  0: {
    title: 'CEO review',
    detail: 'Log every dollar on Mission. Read the week: studio replies, demos, closes; Little Ocean downloads, trials, paid; YouTube subs, CTR, retention. Pick next week\'s 3 priorities. Send Kayd\'s schedule for DoorDash.',
  },
  1: {
    title: 'YouTube: record',
    detail: 'Open the episode\'s RECORDING.md. Mic test first, 45:00 timer per AI, keep talking, say "clip that". Everything into raw/.',
  },
  2: {
    title: 'Little Ocean: build',
    detail: 'Next item in operations/STATUS.md. Ship one thing a user will notice. One App Store listing test if one is due.',
  },
  3: {
    title: 'Studio: deliver + sell up',
    detail: 'Paid client work and promised demos first. Then the offer: sell care plans and retainers, not one-off $500 sites.',
  },
  4: {
    title: 'YouTube: voiceover + publish',
    detail: 'Read script.md in one take, same mic. Approve the cut, thumbnail and 3 Shorts so it goes live.',
  },
  5: {
    title: 'Studio: pipeline + follow-ups',
    detail: 'Friday funnel: replies, demos, proposals, closes, cash. Follow up every open conversation. Record payments.',
  },
  6: {
    title: 'Little Ocean: marketing',
    detail: 'Post 3 Reels/TikToks from creative/studio. Reply to every review. Check downloads, trials, paid.',
  },
}

function template(dow: number, gymDay: string | null): Template[] {
  const t: Template[] = [
    { title: 'Morning routine + breakfast', area: 'self', minutes: 30, from: WAKE, to: h(9),
      detail: 'Bed, teeth, face, water. Eggs or Greek yogurt + berries. D3+K2, fish oil, multi with the food.' },
    { title: 'Meditate', area: 'self', minutes: 15, from: h(7, 30), to: h(10),
      detail: '10 minutes. Timer on, eyes closed, follow the breath.' },
    { title: 'Lunch', area: 'self', minutes: 30, from: h(12), to: h(15),
      detail: '6 oz lean protein, rice or potato, big salad, one fruit.' },
    { title: 'Dinner', area: 'self', minutes: 30, from: h(17, 30), to: h(21, 30), earliest: h(15),
      detail: 'Fatty fish or red meat, potato or beans, two colours of veg, one fermented food.' },
    { title: 'House reset + plan tomorrow', area: 'home', minutes: 20, from: h(21), to: LIGHTS_OUT, earliest: h(12),
      detail: '10 minutes: surfaces clear, dishes done, everything back where it lives. Then tomorrow\'s 3 priorities.' },
    { title: 'Read', area: 'mind', minutes: 45, min: 30, from: h(21, 30), to: LIGHTS_OUT, earliest: h(12),
      detail: 'Book of the week (Mission tab). ~50 pages a night finishes it by Sunday. Casein or cottage cheese + kiwis, magnesium.' },
    { title: DEEP[dow].title, area: 'money', minutes: dow === 0 ? 90 : 120, min: 60, from: h(9), to: h(19),
      detail: DEEP[dow].detail },
  ]
  if (dow !== 0) {
    t.push({ title: 'Studio: outreach + replies', area: 'money', minutes: 60, min: 30, from: h(9), to: h(18),
      detail: 'Approve today\'s 30 outreach messages. Answer every owner reply. Send demo walkthrough videos.' })
  }
  if (gymDay) {
    t.push({ title: `Gym: ${gymDay}`, area: 'body', minutes: 105, min: 75, from: h(10), to: h(21, 30),
      detail: 'Warm-up, the lifts on Body, then 30 min zone 2. Before: banana + yogurt, beetroot, creatine.' })
  }
  t.push(
    { title: 'Chess', area: 'mind', minutes: 30, min: 20, from: h(12), to: h(21, 30),
      detail: '20 min puzzles + one 15|10 game. Every move: what did they just attack? Is anything of mine hanging?' },
    { title: 'Mobility', area: 'body', minutes: 15, from: h(15), to: h(22), earliest: h(12),
      detail: 'Roller pass, then the checklist on Body.' },
  )
  return t
}

const overlaps = (a: { start: number; end: number }, s: number, e: number) => s < a.end && e > a.start

// [s, e) minus every busy interval, keeping pieces at least `min` long.
function subtract(s: number, e: number, busy: { start: number; end: number }[], min: number) {
  let pieces = [{ start: s, end: e }]
  for (const b of busy) {
    pieces = pieces.flatMap(p => {
      if (!overlaps(b, p.start, p.end)) return [p]
      return [{ start: p.start, end: b.start }, { start: b.end, end: p.end }]
    })
  }
  return pieces.filter(p => p.end - p.start >= min)
}

export function buildDay(input: PlanInput): { blocks: Block[]; skipped: string[] } {
  const placed: Block[] = input.busy
    .map(b => ({ start: Math.max(0, b.start), end: Math.min(h(24), b.end), title: b.title, area: 'fixed' as const }))
    .filter(b => b.end > b.start)

  if (input.shift) {
    const { start } = input.shift
    // Overnight or past-bedtime shifts stop at lights-out.
    const end = input.shift.end > start ? Math.min(input.shift.end, LIGHTS_OUT + HOME_BUFFER) : LIGHTS_OUT + HOME_BUFFER
    for (const p of subtract(start, end - HOME_BUFFER, placed, MIN_DRIVE)) {
      placed.push({
        ...p, title: 'DoorDash + Uber Eats', area: 'drive',
        detail: 'Both apps on. Judge offers on pay vs total minutes and all miles (~$1.50+/mile is a sane floor; short quick ones count too). Pause the other app once you accept. Log pay + miles after.',
      })
    }
  }

  const skipped: string[] = []
  for (const t of template(input.dow, input.gymDay)) {
    let block: Block | null = null
    for (const m of t.min ? [t.minutes, t.min] : [t.minutes]) {
      // Forward through the preferred window, then backward toward `earliest`.
      const starts: number[] = []
      for (let s = t.from; s + m <= t.to; s += STEP) starts.push(s)
      for (let s = t.from - STEP; s >= (t.earliest ?? t.from); s -= STEP) starts.push(s)
      const s = starts.find(s => placed.every(b => !overlaps(b, s, s + m)))
      if (s !== undefined) {
        block = { start: s, end: s + m, title: t.title, area: t.area, detail: t.detail }
        break
      }
    }
    if (block) placed.push(block)
    else skipped.push(t.title)
  }

  placed.push({ start: LIGHTS_OUT, end: LIGHTS_OUT, title: 'Lights out', area: 'self', detail: '8 hours. Phone across the room.' })
  placed.sort((a, b) => a.start - b.start || a.end - b.end)
  return { blocks: placed, skipped }
}

export function toMinutes(hhmm: string): number {
  const [hh, mm] = hhmm.split(':').map(Number)
  return hh * 60 + (mm || 0)
}

export function clock(min: number): string {
  const hh = Math.floor(min / 60) % 24
  const mm = min % 60
  return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`
}
