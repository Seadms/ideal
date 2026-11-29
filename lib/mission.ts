// The $1M year: one source for the goal's numbers so the Mission page,
// the actions and the day plan can't drift apart.

export const GOAL = 1_000_000
export const START = '2026-11-30'
export const DEADLINE = '2027-11-30'

export const STREAMS = ['studio', 'ocean', 'youtube', 'etsy', 'roblox', 'delivery', 'other'] as const
export type Stream = (typeof STREAMS)[number]

export const STREAM_LABEL: Record<Stream, string> = {
  studio: 'Web studio',
  ocean: 'Little Ocean',
  youtube: 'YouTube',
  etsy: 'Etsy',
  roblox: 'Roblox',
  delivery: 'DoorDash / Uber Eats',
  other: 'Other',
}

// 500 → 1500 in a year. Roughly +100 a month, front-loaded: the first few
// hundred points come from not hanging pieces, which is the fastest fix there is.
export const CHESS_LADDER = [
  { by: '2027-02-28', rating: 800 },
  { by: '2027-05-31', rating: 1000 },
  { by: '2027-08-31', rating: 1200 },
  { by: '2027-11-30', rating: 1500 },
]

// 40 → 100K subscribers in the same year. Each step is ~2.5–10x the last:
// growth compounds once a video breaks out, so the early steps are the hard ones.
export const SUBS_LADDER = [
  { by: '2027-02-28', subs: 1_000 },
  { by: '2027-05-31', subs: 10_000 },
  { by: '2027-08-31', subs: 40_000 },
  { by: '2027-11-30', subs: 100_000 },
]

export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000)
}

export function usd(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n % 1 ? 2 : 0 })
}
