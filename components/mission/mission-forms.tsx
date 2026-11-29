'use client'

import { useState, useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { addIncome, deleteIncome, saveShifts, finishBook, addBook, removeQueuedBook, logChessRating, logYtSubs, putAsideForTesla } from '@/lib/actions/mission'
import { STREAMS, STREAM_LABEL } from '@/lib/mission'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'

export function IncomeForm({ today }: { today: string }) {
  const [isPending, start] = useTransition()
  const [form, setForm] = useState({ date: today, stream: 'studio', amount: '', note: '' })
  const [error, setError] = useState<string | null>(null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await addIncome({ ...form, amount: Number(form.amount) })
      if (res.ok) setForm(f => ({ ...f, amount: '', note: '' }))
      else setError('Check the date and amount.')
    })
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Select value={form.stream} onChange={e => setForm(f => ({ ...f, stream: e.target.value }))} aria-label="Stream">
          {STREAMS.map(s => <option key={s} value={s}>{STREAM_LABEL[s]}</option>)}
        </Select>
        <Input type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="$ amount" required
          value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} aria-label="Amount" />
        {/* Full rows: iOS Safari sizes date inputs to their text, so a half-width
            date box would spill into its neighbour (globals.css fixes it too). */}
        <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} aria-label="Date" className="col-span-2" />
        <Input placeholder="Note (client, app…)" value={form.note}
          onChange={e => setForm(f => ({ ...f, note: e.target.value }))} aria-label="Note" className="col-span-2" />
      </div>
      <Button type="submit" size="sm" disabled={isPending || !form.amount}>
        {isPending ? 'Saving…' : 'Log income'}
      </Button>
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </form>
  )
}

export function TeslaForm() {
  const [isPending, start] = useTransition()
  const [amount, setAmount] = useState('')
  return (
    <form className="flex gap-2" onSubmit={e => {
      e.preventDefault()
      start(async () => { const r = await putAsideForTesla(Number(amount)); if (r.ok) setAmount('') })
    }}>
      <Input type="number" inputMode="decimal" step="0.01" placeholder="$ put aside (− to take out)" required
        value={amount} onChange={e => setAmount(e.target.value)} className="flex-1" aria-label="Tesla fund amount" />
      <Button type="submit" size="sm" disabled={isPending || !amount}>Add</Button>
    </form>
  )
}

export function DeleteIncomeButton({ id }: { id: string }) {
  const [isPending, start] = useTransition()
  return (
    <button onClick={() => start(() => deleteIncome(id))} disabled={isPending} aria-label="Delete entry"
      className="p-1 text-zinc-700 hover:text-rose-400 transition-colors">
      <Trash2 size={12} />
    </button>
  )
}

interface ShiftRow { date: string; label: string; start: string; end: string; start2: string; end2: string }
type TimeKey = 'start' | 'end' | 'start2' | 'end2'

// Two weeks so next week can go in on Sunday. Blank times = no shift. A day
// can hold a second shift for lunch + dinner doubles.
export function ShiftsEditor({ rows }: { rows: ShiftRow[] }) {
  const [isPending, start] = useTransition()
  const [state, setState] = useState(rows)
  const [saved, setSaved] = useState(false)
  const [doubles, setDoubles] = useState<string[]>([])

  const set = (i: number, key: TimeKey, value: string) => {
    setSaved(false)
    setState(s => s.map((r, j) => (j === i ? { ...r, [key]: value } : r)))
  }
  const pair = (r: ShiftRow, i: number, a: TimeKey, b: TimeKey, name: string) => (
    <div className="flex items-center gap-1.5">
      <Input type="time" value={r[a]} onChange={e => set(i, a, e.target.value)} className="h-8 text-xs" aria-label={`${r.label} ${name} start`} />
      <span className="text-zinc-700">–</span>
      <Input type="time" value={r[b]} onChange={e => set(i, b, e.target.value)} className="h-8 text-xs" aria-label={`${r.label} ${name} end`} />
    </div>
  )

  return (
    <div className="space-y-2">
      <div className="divide-y divide-zinc-800/60">
        {state.map((r, i) => (
          <div key={r.date} className="flex items-start gap-2 py-1.5">
            <span className="w-[4.75rem] shrink-0 pt-2 text-xs text-zinc-400 sm:w-24">{r.label}</span>
            <div className="min-w-0 flex-1 space-y-1.5">
              {pair(r, i, 'start', 'end', 'shift')}
              {r.start2 || r.end2 || doubles.includes(r.date)
                ? pair(r, i, 'start2', 'end2', 'second shift')
                : r.start && r.end && (
                  <button type="button" onClick={() => setDoubles(d => [...d, r.date])}
                    className="text-[11px] text-zinc-600 hover:text-zinc-400 transition-colors">
                    + second shift
                  </button>
                )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={isPending}
          onClick={() => start(async () => { await saveShifts(state); setSaved(true) })}>
          {isPending ? 'Saving…' : 'Save shifts'}
        </Button>
        {saved && <span className="text-xs text-emerald-400">Saved. Driving blocks are on the plan.</span>}
      </div>
    </div>
  )
}

export function FinishBookButton() {
  const [isPending, start] = useTransition()
  const [confirm, setConfirm] = useState(false)
  return (
    <Button size="sm" variant={confirm ? 'gold' : 'outline'} disabled={isPending}
      onClick={() => (confirm ? start(async () => { await finishBook(); setConfirm(false) }) : setConfirm(true))}>
      {isPending ? 'Saving…' : confirm ? 'Finished it? Tap again' : 'Finished → next book'}
    </Button>
  )
}

export function AddBookForm() {
  const [isPending, start] = useTransition()
  const [form, setForm] = useState({ title: '', author: '', kind: 'fiction' })
  return (
    <form className="grid grid-cols-2 gap-2" onSubmit={e => {
      e.preventDefault()
      start(async () => { const r = await addBook(form); if (r.ok) setForm({ title: '', author: '', kind: form.kind }) })
    }}>
      <Input placeholder="Title" required value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} aria-label="Book title" />
      <Input placeholder="Author" value={form.author} onChange={e => setForm(f => ({ ...f, author: e.target.value }))} aria-label="Author" />
      <Select value={form.kind} onChange={e => setForm(f => ({ ...f, kind: e.target.value }))} aria-label="Kind">
        <option value="fiction">Fiction</option>
        <option value="nonfiction">Nonfiction</option>
      </Select>
      <Button type="submit" size="sm" variant="outline" disabled={isPending || !form.title.trim()}>Add to queue</Button>
    </form>
  )
}

export function RemoveBookButton({ id }: { id: string }) {
  const [isPending, start] = useTransition()
  return (
    <button onClick={() => start(() => removeQueuedBook(id))} disabled={isPending} aria-label="Remove from queue"
      className="p-1 text-zinc-700 hover:text-rose-400 transition-colors">
      <Trash2 size={11} />
    </button>
  )
}

// One number logged per day: a chess rating or a subscriber count.
const NUMBER_LOGS = {
  chess: { action: logChessRating, min: 100, max: 3500, placeholder: 'Rapid rating today', label: 'Chess rating' },
  subs: { action: logYtSubs, min: 0, max: 999_999_999, placeholder: 'Subscribers today', label: 'YouTube subscribers' },
}

export function NumberLogForm({ kind }: { kind: keyof typeof NUMBER_LOGS }) {
  const cfg = NUMBER_LOGS[kind]
  const [isPending, start] = useTransition()
  const [rating, setRating] = useState('')
  return (
    <form className="flex gap-2" onSubmit={e => {
      e.preventDefault()
      start(async () => { const r = await cfg.action(Number(rating)); if (r.ok) setRating('') })
    }}>
      <Input type="number" inputMode="numeric" min={cfg.min} max={cfg.max} placeholder={cfg.placeholder} required
        value={rating} onChange={e => setRating(e.target.value)} className="flex-1" aria-label={cfg.label} />
      <Button type="submit" size="sm" disabled={isPending || !rating}>Log</Button>
    </form>
  )
}
