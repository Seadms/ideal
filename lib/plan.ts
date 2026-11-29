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
  steps?: string[]
}

export interface PlanInput {
  dow: number // 0 = Sunday
  busy: { start: number; end: number; title: string; steps?: string[] }[]
  shifts: { start: number; end: number }[] // Kayd's shifts today (two on a double)
  gymDay: string | null // split day name on gym days
  // One-off changes for this date (moving work around a day off):
  remove?: string[] // template titles to leave out
  add?: ExtraBlock[] // blocks to fit in, ahead of the weekly build blocks
}

export interface ExtraBlock {
  title: string
  minutes: number
  min?: number
  steps: string[]
}

interface Template {
  title: string
  area: Area
  steps: string[]
  minutes: number
  min?: number // shrink to this before dropping
  from: number // preferred window
  to: number
  earliest?: number // may slide back this far when the window is taken
  added?: boolean // one-off block for this date; `remove` never drops it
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
const DEEP: Record<number, { title: string; steps: string[] }> = {
  0: {
    title: 'CEO review',
    steps: [
      'Log every dollar from the week on Mission. Bills covered for the month?',
      'Studio: count replies, demos, proposals, closes.',
      'Little Ocean: downloads, trials, paid.',
      'YouTube: log subscribers on Mission (100K by Nov 30, 2027). CTR and retention on the latest video.',
      'Etsy: profitable this month after ads and fees? If not by Feb 1, ads go off.',
      'Roblox: what\'s left on the launch list? Ship it.',
      'Pick next week\'s 3 priorities. Write them down.',
      'Send Kayd\'s schedule photo so the driving gets planned.',
    ],
  },
  1: {
    title: 'YouTube: record video A',
    steps: [
      'Open the episode\'s RECORDING.md.',
      'Mic test first. Listen back for 10 seconds.',
      'Start a 45:00 timer per AI. Keep talking, never stop the take.',
      'Say "clip that" out loud at every good moment.',
      'Everything goes into raw/.',
    ],
  },
  2: {
    title: 'Little Ocean: build',
    steps: [
      'Open operations/STATUS.md and take the next item.',
      'Ship one thing a user will notice. Not refactors.',
      'Run one App Store listing test if one is due.',
    ],
  },
  3: {
    title: 'Studio: deliver + sell up',
    steps: [
      'Paid client work first, then any promised demos.',
      'Offer every finished client a care plan or retainer.',
      'Pitch monthly plans, not one-off $500 sites.',
    ],
  },
  4: {
    title: 'YouTube: record video B',
    steps: [
      "Open the next episode's RECORDING.md.",
      'Mic test first. Listen back for 10 seconds.',
      'Start a 45:00 timer per AI. Keep talking, never stop the take.',
      'Say "clip that" out loud at every good moment, and screenshot anything that would make a thumbnail.',
      'Everything goes into raw/.',
    ],
  },
  5: {
    title: 'Studio: pipeline + follow-ups',
    steps: [
      'Walk the funnel: replies → demos → proposals → closes → cash.',
      'Follow up every open conversation, no exceptions.',
      'Send invoices that are due. Log payments on Mission.',
    ],
  },
  6: {
    title: 'Little Ocean: marketing',
    steps: [
      'Post 3 Reels/TikToks from creative/studio.',
      'Reply to every App Store review.',
      'Check downloads, trials, paid. Note what moved.',
    ],
  },
}

// Everything else in the week, by day, most urgent first (the video steps
// have a publish date; Roblox takes what's left). Two videos a week (record Mon/Thu,
// voiceover Tue/Fri, publish Wed/Sat at 4 PM with Shorts the next three days),
// Roblox builds Mon–Fri, Etsy every day with one new product a week.
type Extra = Pick<Template, 'title' | 'minutes' | 'min' | 'steps'>
const ROBLOX: Extra = { title: 'Roblox: Deep Sea build', minutes: 90, min: 60, steps: [
  'Open dk-studio, rojo serve, connect Studio.',
  'Take the next item in research/plans/deep-sea-scaleup.md.',
  'Playtest it before you stop. Commit.',
] }
const voiceover = (v: string): Extra => ({ title: `YouTube: voiceover video ${v}`, minutes: 45, min: 30, steps: [
  'Read script.md in one take, boom mic, same level as the gameplay.',
  'Approve the cut. Watch the first 30 seconds twice: does it open on action?',
] })
const publish = (v: string): Extra => ({ title: `YouTube: publish video ${v}`, minutes: 20, steps: [
  'Pick the thumbnail: a real in-game moment, no giveaway of the winner.',
  'Schedule the video for 4:00 PM today.',
  'Schedule the 3 Shorts for 4:00 PM on the next 3 days.',
  'Pin the comment.',
] })
const WEEK: Record<number, Extra[]> = {
  0: [],
  1: [{ title: "Etsy: approve this week's new product", minutes: 20, steps: [
    'Look at the one new product the shop runs drafted. Approve or kill it.',
    'Max one new product a week; the rest of the week improves what already sells.',
  ] }, ROBLOX],
  2: [voiceover('A'), ROBLOX],
  3: [publish('A'), ROBLOX],
  4: [ROBLOX],
  5: [voiceover('B'), ROBLOX],
  6: [publish('B')],
}
const DAILY: Extra[] = [
  { title: 'Etsy: shop check', minutes: 15, steps: [
    'Answer every message. Thank every new buyer.',
    'Glance at sales and ad spend; anything odd, tell Claude.',
  ] },
  { title: 'YouTube: Shorts + comments', minutes: 15, steps: [
    "Check today's 4 PM Short is scheduled.",
    'Reply to comments on the newest video.',
    'At 48 h after a video: CTR, average view, 0:30 retention into growth-log.',
  ] },
]

function template(dow: number, gymDay: string | null, add: ExtraBlock[] = []): Template[] {
  const t: Template[] = [
    { title: 'Morning routine + breakfast', area: 'self', minutes: 30, from: WAKE, to: h(9), steps: [
      'Make the bed.',
      'Teeth, face, big glass of water.',
      'Breakfast: 3 eggs, or Greek yogurt + berries.',
      'With the food: D3+K2, fish oil, multivitamin.',
    ] },
    { title: 'Meditate', area: 'self', minutes: 15, from: h(7, 30), to: h(10), steps: [
      'Phone on Do Not Disturb. 10-minute timer.',
      'Sit up, eyes closed, follow the breath.',
      'Mind wanders → notice it, back to the breath. That\'s the rep.',
    ] },
    { title: 'Lunch', area: 'self', minutes: 30, from: h(12), to: h(15), steps: [
      '6 oz lean protein (chicken, turkey, lean beef).',
      'Rice or potato.',
      'Big salad and one fruit.',
    ] },
    { title: 'Dinner', area: 'self', minutes: 30, from: h(17, 30), to: h(21, 30), earliest: h(15), steps: [
      'Fatty fish or red meat.',
      'Potato or beans.',
      'Two colours of veg, one fermented food.',
    ] },
    { title: 'House reset + plan tomorrow', area: 'home', minutes: 20, from: h(21), to: LIGHTS_OUT, earliest: h(12), steps: [
      '10-minute timer.',
      'Dishes done, counters wiped.',
      'Surfaces clear, everything back where it lives.',
      'Trash out if it\'s full.',
      'Write tomorrow\'s 3 priorities.',
    ] },
    { title: 'Read', area: 'mind', minutes: 45, min: 30, from: h(21, 30), to: LIGHTS_OUT, earliest: h(12), steps: [
      'Book of the week (Mission tab).',
      '~50 pages a night finishes it by Sunday.',
      'Snack: casein or cottage cheese + 2 kiwis. Magnesium.',
    ] },
    { title: DEEP[dow].title, area: 'money', minutes: dow === 0 ? 90 : 120, min: 60, from: h(9), to: h(19),
      steps: DEEP[dow].steps },
  ]
  if (dow !== 0) {
    t.push({ title: 'Studio: outreach + replies', area: 'money', minutes: 60, min: 30, from: h(9), to: h(18), steps: [
      'Approve today\'s 30 outreach messages.',
      'Answer every owner reply.',
      'Send demo walkthrough videos to warm leads.',
    ] })
  }
  if (gymDay) {
    // The day's exercises are appended by the caller from the split on Body.
    t.push({ title: `Gym: ${gymDay}`, area: 'body', minutes: 105, min: 75, from: h(10), to: h(21, 30), steps: [
      'Before: banana + yogurt, beetroot, creatine.',
    ] })
  }
  for (const e of add) t.push({ ...e, area: 'money', from: h(9), to: h(21), added: true })
  // After the gym (training wins a tight day). Daily small jobs go early (7:45 is free); the build blocks go in the workday.
  for (const e of DAILY) t.push({ ...e, area: 'money', from: h(7, 45), to: h(21, 30) })
  for (const e of WEEK[dow]) t.push({ ...e, area: 'money', from: h(9), to: h(21) })
  t.push(
    { title: 'Chess', area: 'mind', minutes: 30, min: 20, from: h(12), to: h(21, 30), earliest: h(8), steps: [
      '20 minutes of puzzles.',
      'One 15|10 rapid game.',
      'Every move: what did they just attack? Is anything of mine hanging?',
      'After: 2 minutes on your worst move. Log your rating on Mission.',
    ] },
    { title: 'Mobility', area: 'body', minutes: 15, from: h(15), to: LIGHTS_OUT, earliest: h(12), steps: [
      'Roller: quads, upper back, lats.',
      'Then the mobility checklist on Body.',
    ] },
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
    .map(b => ({ start: Math.max(0, b.start), end: Math.min(h(24), b.end), title: b.title, area: 'fixed' as const, steps: b.steps }))
    .filter(b => b.end > b.start)

  // A double drives twice; her break between shifts stays free.
  for (const shift of input.shifts) {
    const { start } = shift
    // Overnight or past-bedtime shifts stop at lights-out.
    const end = shift.end > start ? Math.min(shift.end, LIGHTS_OUT + HOME_BUFFER) : LIGHTS_OUT + HOME_BUFFER
    for (const p of subtract(start, end - HOME_BUFFER, placed, MIN_DRIVE)) {
      placed.push({
        ...p, title: 'DoorDash + Uber Eats', area: 'drive',
        steps: [
          'Both apps on: DoorDash + Uber Eats.',
          'Your rule: $2+ per total mile (pickup + drop-off), and still worth the minutes.',
          'Accept one → pause the other app.',
          'Parked waiting for an order? Phone work: studio replies, Etsy messages, YouTube comments. Never while moving.',
          'This block ends 30 min before Kayd does, so you\'re home first.',
          'After: log the pay on Mission (Delivery).',
          'Month\'s bills covered (Mission)? Then extra hours go to the studio, not the car.',
        ],
      })
    }
  }

  const skipped: string[] = []
  const list = template(input.dow, input.gymDay, input.add).filter(t => t.added || !input.remove?.includes(t.title))
  for (const t of list) {
    let block: Block | null = null
    for (const m of t.min ? [t.minutes, t.min] : [t.minutes]) {
      // Forward through the preferred window, then backward toward `earliest`.
      const starts: number[] = []
      for (let s = t.from; s + m <= t.to; s += STEP) starts.push(s)
      for (let s = t.from - STEP; s >= (t.earliest ?? t.from); s -= STEP) starts.push(s)
      const s = starts.find(s => placed.every(b => !overlaps(b, s, s + m)))
      if (s !== undefined) {
        block = { start: s, end: s + m, title: t.title, area: t.area, steps: t.steps }
        break
      }
    }
    if (block) placed.push(block)
    else skipped.push(t.title)
  }

  placed.push({ start: LIGHTS_OUT, end: LIGHTS_OUT, title: 'Lights out', area: 'self', steps: ['8 hours. Phone across the room.'] })
  placed.sort((a, b) => a.start - b.start || a.end - b.end)
  return { blocks: placed, skipped }
}

// ── Date night ──
// Picked from Kayd's schedule: an evening she isn't working (no shift, or only
// a lunch shift that ends by 5 PM). Weekend evenings first. A week with no
// shifts entered yet gets no pick, since she might be working.
export const DATE_NIGHT = {
  title: 'Date night with Kayd',
  start: h(18),
  end: h(22, 30),
  steps: ["She's off tonight, so are you.", 'Dinner out or cook together. Her pick.', 'Phones away.'],
}
const DATE_NIGHT_ORDER = [5, 6, 0, 4, 3, 2, 1] // Fri, Sat, Sun, then weekdays

export interface WeekDay {
  date: string
  dow: number
  shifts: { start: number; end: number }[]
}

export function pickDateNight(week: WeekDay[], skip: string[] = []): string | null {
  if (!week.some(d => d.shifts.length)) return null
  const eveningFree = (d: WeekDay) => d.shifts.every(s => s.end > s.start && s.end <= h(17))
  for (const dow of DATE_NIGHT_ORDER) {
    const d = week.find(x => x.dow === dow)
    if (d && !skip.includes(d.date) && eveningFree(d)) return d.date
  }
  return null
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
