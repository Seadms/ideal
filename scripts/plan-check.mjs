// Self-check for lib/plan.ts. Run: node scripts/plan-check.mjs
// Node 24 strips the TypeScript types itself; no test framework needed.
import assert from 'node:assert/strict'
import { buildDay, LIGHTS_OUT, WAKE, pickDateNight } from '../lib/plan.ts'

const h = (hh, mm = 0) => hh * 60 + mm

function invariants(name, { blocks }) {
  const real = blocks.filter(b => b.end > b.start)
  for (let i = 0; i < real.length; i++) {
    for (let j = i + 1; j < real.length; j++) {
      const a = real[i], b = real[j]
      assert.ok(a.end <= b.start || b.end <= a.start, `${name}: "${a.title}" overlaps "${b.title}"`)
    }
  }
  for (const b of real.filter(b => b.area !== 'fixed')) {
    assert.ok(b.start >= WAKE && b.end <= LIGHTS_OUT, `${name}: "${b.title}" runs into sleep`)
  }
}

// Plain Monday: everything fits, gym included.
{
  const day = buildDay({ dow: 1, busy: [], shifts: [], gymDay: 'Day 1: Push' })
  invariants('monday', day)
  assert.deepEqual(day.skipped, [])
  for (const t of ['YouTube: record video A', 'Roblox: Deep Sea build', 'Etsy: shop check', 'Studio: outreach + replies', 'Gym: Day 1: Push', 'Read', 'Chess'])
    assert.ok(day.blocks.some(b => b.title === t), `monday missing ${t}`)
}

// Class day with a shift: driving splits around the class, never crosses it,
// and stops 30 min before her shift ends.
{
  const busy = [{ start: h(17, 30), end: h(20, 15), title: 'Class' }]
  const day = buildDay({ dow: 2, busy, shifts: [{ start: h(15), end: h(21) }], gymDay: null })
  invariants('class + shift', day)
  const drive = day.blocks.filter(b => b.area === 'drive')
  assert.deepEqual(drive.map(d => [d.start, d.end]), [[h(15), h(17, 30)]], 'drive should be 3:00–5:30 only (20:15–20:30 is too short)')
}

// Late shift to 11 PM: driving ends at lights-out, reading shrinks or drops,
// nothing spills past bedtime.
{
  const day = buildDay({ dow: 6, busy: [], shifts: [{ start: h(16), end: h(23, 30) }], gymDay: null })
  invariants('late shift', day)
  const drive = day.blocks.filter(b => b.area === 'drive')
  assert.equal(drive.at(-1).end, LIGHTS_OUT)
  // Dinner and reading slide earlier instead of disappearing.
  assert.deepEqual(day.skipped, [], 'late shift should drop nothing')
  assert.ok(day.blocks.find(b => b.title === 'Dinner').end <= h(16), 'dinner before the shift')
}

// Sunday: CEO review instead of a deep build, no outreach, no gym.
{
  const day = buildDay({ dow: 0, busy: [], shifts: [], gymDay: null })
  invariants('sunday', day)
  assert.ok(day.blocks.some(b => b.title === 'CEO review'))
  assert.ok(!day.blocks.some(b => b.title.startsWith('Studio: outreach')))
}

// Lunch + dinner double: two drives, her 2:30–4 break stays free.
{
  const day = buildDay({ dow: 3, busy: [], shifts: [{ start: h(10, 30), end: h(14, 30) }, { start: h(16), end: h(21) }], gymDay: null })
  invariants('double', day)
  const drives = day.blocks.filter(b => b.area === 'drive').map(b => [b.start, b.end])
  assert.deepEqual(drives, [[h(10, 30), h(14)], [h(16), h(20, 30)]])
  // A 7.5-hour driving day has no room for a build block; everything else fits.
  assert.ok(day.skipped.every(t => t.startsWith('Roblox')), `double dropped ${day.skipped}`)
}

// One-off changes: a removed block is gone, an added one is placed.
{
  const add = [{ title: 'YouTube: record video A', minutes: 120, min: 90, steps: ['x'] }]
  const day = buildDay({ dow: 2, busy: [], shifts: [{ start: h(16), end: h(21) }], gymDay: 'Day 1 — Push',
    remove: ['YouTube: voiceover video A', 'Roblox: Deep Sea build'], add })
  invariants('override', day)
  assert.ok(day.blocks.some(b => b.title === 'YouTube: record video A'), 'added block placed')
  assert.ok(!day.blocks.some(b => b.title === 'YouTube: voiceover video A'), 'removed block gone')
  assert.ok(day.blocks.some(b => b.title === 'Gym: Day 1 — Push'), 'gym kept')
}

// Replacing a block with a same-named one (new steps) keeps the new one.
{
  const add = [{ title: 'YouTube: publish video B', minutes: 20, steps: ['new'] }]
  const day = buildDay({ dow: 6, busy: [], shifts: [], gymDay: null, remove: ['YouTube: publish video B'], add })
  const pub = day.blocks.filter(b => b.title === 'YouTube: publish video B')
  assert.equal(pub.length, 1, 'exactly one publish block')
  assert.deepEqual(pub[0].steps, ['new'])
}

// Date night: an evening she's off, weekends first; no schedule = no pick.
{
  const dinner = [{ start: h(16), end: h(21) }]
  const lunch = [{ start: h(10, 30), end: h(14, 30) }]
  const week = (shifts) => shifts.map((s, i) => ({ date: `d${i}`, dow: (i + 1) % 7, shifts: s }))
  // Mon..Sun
  assert.equal(pickDateNight(week([[], dinner, dinner, dinner, [], dinner, dinner])), 'd4', 'Friday off wins')
  assert.equal(pickDateNight(week([[], dinner, dinner, dinner, dinner, [], dinner])), 'd5', 'Saturday next')
  assert.equal(pickDateNight(week([dinner, dinner, dinner, dinner, dinner, dinner, lunch])), 'd6', 'lunch-only Sunday counts')
  assert.equal(pickDateNight(week([[], [], [], [], [], [], []])), null, 'no schedule, no pick')
  assert.equal(pickDateNight(week([[], dinner, dinner, dinner, [], dinner, dinner]), ['d4']), 'd0', 'skips a day off')
}

console.log('plan-check: all passed')
