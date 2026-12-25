// Training blocks: the same routines week after week, the weight going up by the rules the app has
// already (lib/progression.ts), and every few weeks a fresh variation of most exercises.
//
//   S.exBlocks = { id, from: weekKey, weeks, every, at, slots: [{ rid, base, ids }] }
//     from    the week it starts (lib/format.ts weekKey)
//     every   weeks in one block; `weeks` is the whole plan
//     at      the block the routines were last moved to (0 is the start)
//     slots   the routine slots that change: `base` is the slot as it was, `ids[b]` the exercise
//             in block b (ids[0] is base.id)
//
// THE CHANGE IS APPLIED, NOT RESOLVED, as a programme's schedule is (lib/programmes.js): when a
// block's week arrives its exercises are written into the routines, so every screen, the watch and
// the server see one plan. It is safe to run on every device: the ids were fixed when the block was
// made, a slot is only touched while it still holds an exercise this block put there, and one the
// person swapped or removed is theirs. A running programme wins and the block waits.
import { allExercises, EXIDX, everydayScore, isAssisted, isCardio, isDistanceEx, isHold, isLoadedEq, isOneLimb, smOf } from './exercises.ts'
import { exAvailable } from './equipment.js'
import { replaceSlotExercise } from './routines.ts'
import { sessionsFor } from './progression.ts'
import { isTmPolicy } from './training-max.ts'
import { weekKey, weekStartOf, todayISO } from './format.ts'
import { plusWeeks, setDeloadEvery, EVERY_MIN } from './deload-cycle.js'
import { programmeStatus } from './programmes.js'
import { isCompound } from './machine-workout.ts'
import type { Exercise } from '../types/library.ts'
import type { Routine, RoutineSlot, State } from '../types/model.ts'

export interface BlockSlot { rid: string; base: RoutineSlot; ids: string[] }
export interface ExBlocks { id: string; from: string; weeks: number; every: number; at: number; slots: BlockSlot[] }
export interface PlanOptions { routineIds: string[]; weeks: number; every: number; keepMain: boolean }
export interface Change { rid: string; from: string; to: string }

export const WEEK_CHOICES = [8, 12, 16]
export const EVERY_WEEKS = [3, 4, 6]

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const whole = (v: unknown, lo: number, hi: number): number | null => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null }

/** S.exBlocks checked, or null: another device or an import may have written it. */
export function blocksOf(S: Partial<State> | null | undefined): ExBlocks | null {
  const b = S?.exBlocks
  if (!isMap(b) || typeof b.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.from) || !Array.isArray(b.slots)) return null
  const weeks = whole(b.weeks, 2, 52), every = whole(b.every, 2, 12)
  if (!weeks || !every) return null
  const slots = (b.slots as unknown[]).filter((s): s is BlockSlot => isMap(s) && typeof s.rid === 'string' && isMap(s.base) && typeof s.base.id === 'string' &&
    Array.isArray(s.ids) && s.ids.length > 0 && s.ids.every(x => typeof x === 'string'))
  return { id: String(b.id || b.from), from: b.from, weeks, every, at: whole(b.at, 0, 52) ?? 0, slots }
}
export const blockCount = (weeks: number, every: number): number => Math.max(1, Math.ceil(weeks / every))

/* ---------- the variations ---------- */

const LIFTING = new Set(['strength', 'calisthenics', 'olympic'])
const kindOf = (e: Exercise): string => (isCardio(e) ? 'cardio' : isDistanceEx(e) ? 'distance' : isHold(e) ? 'time' : 'reps')
// What the body does, as far as a name tells: a press is traded for a press, a row for a row.
const MOVES: [string, RegExp][] = [
  ['hinge', /deadlift|good morning|hip thrust|glute bridge|swing|hyperextension/i], ['lunge', /lunge|split squat|step[- ]?up/i],
  ['squat', /squat|leg press/i], ['pulldown', /pull[- ]?down|pull[- ]?up|chin[- ]?up/i], ['row', /\brow\b/i], ['fly', /\bfl(y|ye|ies)\b|crossover|pec deck/i],
  ['raise', /raise/i], ['curl', /curl/i], ['extension', /extension|push[- ]?down|kickback|skull/i], ['dip', /\bdips?\b/i], ['press', /press|push[- ]?up/i],
]
const moveOf = (e: Exercise): string => MOVES.find(([, re]) => re.test(e.n || ''))?.[0] || ''

// Lifts that need teaching first: never handed to somebody by an automatic swap.
const TECHNICAL = /\b(clean|snatch|jerk|thruster|turkish|muscle[- ]?up)\b/i
const technical = (e: Exercise): boolean => e.cat === 'olympic' || TECHNICAL.test(e.n || '')

/** Up to `n` stand-ins for an exercise, best first: same muscle, same kind of work, kit you have. */
export function variationsOf(S: Partial<State>, ex: Exercise, n: number, taken: Set<string>): string[] {
  if (!ex.tg) return []
  const kind = kindOf(ex), move = moveOf(ex), big = isCompound(ex), secondary = new Set(smOf(ex)), loaded = isLoadedEq(ex)
  const fits = allExercises(S).filter(e => e.id !== ex.id && e.tg === ex.tg && !taken.has(e.id) && (!e.cat || LIFTING.has(e.cat)) &&
    kindOf(e) === kind && (!technical(e) || technical(ex)) && isOneLimb(e.id) === isOneLimb(ex.id) && isAssisted(e) === isAssisted(ex) && isLoadedEq(e) === loaded && exAvailable(S, e))
  const score = (e: Exercise): number => everydayScore(e) + (moveOf(e) === move ? 10 : 0) + (isCompound(e) === big ? 5 : 0) +
    smOf(e).filter(m => secondary.has(m)).length * 2 + (e.eq === ex.eq ? 1 : 0)
  const ranked = fits.map(e => ({ e, s: score(e) })).filter(x => everydayScore(x.e) >= 5).sort((a, b) => b.s - a.s || (a.e.id < b.e.id ? -1 : 1))
  const out: Exercise[] = []
  // Other equipment before more of the same, so a block feels like a change.
  for (const x of ranked) if (out.length < n && x.e.eq !== ex.eq && !out.some(o => o.eq === x.e.eq) && (moveOf(x.e) === move || !move)) out.push(x.e)
  for (const x of ranked) if (out.length < n && !out.includes(x.e)) out.push(x.e)
  return out.map(e => e.id)
}

/** The routine's main lift: the first big loaded one. It stays, so its weight has weeks to climb. */
export function mainSlot(r: Routine): number {
  const at = r.ex.findIndex(x => isCompound(EXIDX[x.id!]) && isLoadedEq(EXIDX[x.id!]))
  return at
}

/** The whole plan, worked out but not started. Null when nothing in the routines can change. */
export function planBlocks(S: Partial<State>, { routineIds, weeks, every, keepMain }: PlanOptions, today = todayISO()): ExBlocks | null {
  const blocks = blockCount(weeks, every), slots: BlockSlot[] = []
  if (blocks < 2) return null
  for (const r of (S.routines || []).filter(x => routineIds.includes(x.id))) {
    const keep = keepMain ? mainSlot(r) : -1
    const taken = new Set(r.ex.map(x => x.id!))
    r.ex.forEach((slot, i) => {
      const ex = EXIDX[slot.id!]
      // Cardio stays, and so does an exercise the routine holds twice: a swap could not tell them apart.
      if (i === keep || !ex || isCardio(ex) || r.ex.filter(x => x.id === slot.id).length > 1) return
      const next = variationsOf(S, ex, blocks - 1, taken)
      if (!next.length) return
      next.forEach(id => taken.add(id))
      // Too few variations for every block: go round again, the original included.
      const round = [ex.id, ...next]
      slots.push({ rid: r.id, base: clone(slot), ids: Array.from({ length: blocks }, (_, b) => round[b % round.length]!) })
    })
  }
  const from = weekKey(today, weekStartOf(S as State))
  return slots.length ? { id: 'b' + Date.now().toString(36), from, weeks, every, at: 0, slots } : null
}

/* ---------- where it is ---------- */

export interface BlockStatus { plan: ExBlocks; week: number; block: number; blocks: number; done: boolean; paused: boolean; nextOn: string | null }
export function blockStatus(S: Partial<State> | null | undefined, today = todayISO()): BlockStatus | null {
  const plan = blocksOf(S)
  if (!plan) return null
  const cur = weekKey(today, weekStartOf(S as State))
  const gone = Math.max(0, Math.round((Date.parse(cur + 'T12:00:00Z') - Date.parse(plan.from + 'T12:00:00Z')) / 604800000))
  const blocks = blockCount(plan.weeks, plan.every), done = gone >= plan.weeks
  const block = Math.min(blocks - 1, Math.floor(gone / plan.every))
  return {
    plan, blocks, done, block, week: Math.min(plan.weeks, gone + 1),
    paused: !!programmeStatus(S as State, today)?.current,
    nextOn: !done && block + 1 < blocks ? plusWeeks(plan.from, (block + 1) * plan.every) : null,
  }
}

/** The changes one block brings against the one before it. */
export const changesAt = (plan: ExBlocks, block: number): Change[] =>
  plan.slots.flatMap(s => (block > 0 && s.ids[block] && s.ids[block] !== s.ids[block - 1] ? [{ rid: s.rid, from: s.ids[block - 1]!, to: s.ids[block]! }] : []))

/** Whether the routines are behind the calendar. Cheap, for a screen to ask on every render. */
export function blockDue(S: Partial<State> | null | undefined, today = todayISO()): boolean {
  const st = blockStatus(S, today)
  // Not under a running workout: its entries were built from the routine as it is.
  return !!st && !st.paused && !st.done && st.block > st.plan.at && !S?.active
}

/**
 * The slot with another exercise in it: its sets, reps, rest and progression rule, as Replace in the
 * editor keeps them. Nobody looks at this one as it happens, so what belonged to the old exercise
 * alone goes: its cue, its training max, and its weight. The new one opens at its own last weight,
 * or empty when it was never done, and never at 80 kg because a barbell was.
 */
function swapped(s: State, r: Routine, now: RoutineSlot, id: string): RoutineSlot {
  const out = replaceSlotExercise(now, id, s, r.id) as RoutineSlot
  if (now.side && isOneLimb(id)) out.side = now.side
  for (const k of ['note', 'tm', 'tmU', 'tmInc', 'rowWeights']) delete out[k]
  if (isTmPolicy(out.prog as string)) delete out.prog
  if (!sessionsFor(s, id, out, r.id).length) out.weight = 0
  return out
}

const putInto = (s: State, slot: BlockSlot, id: string): boolean => {
  const r = s.routines.find(x => x.id === slot.rid)
  // Only while it still holds one of this block's exercises, and never a second copy of one.
  const i = r ? r.ex.findIndex(x => slot.ids.includes(x.id!)) : -1
  if (!r || i < 0 || r.ex[i]!.id === id || r.ex.some(x => x.id === id)) return false
  const now = r.ex[i]!
  if (id !== slot.base.id) r.ex[i] = swapped(s, r, now, id)
  else {
    // Back to where it started, but in the superset the slot sits in today.
    const back = clone(slot.base) as Record<string, unknown>
    for (const k of Object.keys({ ...back, ...now })) if (k.startsWith('sg')) { if (now[k] === undefined) delete back[k]; else back[k] = clone(now[k]) }
    r.ex[i] = back as RoutineSlot
  }
  return true
}

/** Moves the routines to the block today is in (a store draft). True when anything was written. */
export function applyBlock(s: State, today = todayISO()): boolean {
  if (!blockDue(s, today)) return false
  const st = blockStatus(s, today)!
  for (const slot of st.plan.slots) { const id = slot.ids[st.block]; if (id && EXIDX[id]) putInto(s, slot, id) }
  s.exBlocks = { ...st.plan, at: st.block }
  return true
}

export function startBlocks(s: State, plan: ExBlocks, { light = false, today = todayISO() }: { light?: boolean; today?: string } = {}): void {
  s.exBlocks = clone(plan)
  // A lighter last week in every block, by the deload rhythm the app has.
  if (light && plan.every >= EVERY_MIN) setDeloadEvery(s, plan.every, today)
}

/** Ends it: the routines stay as they are now, or go back to the exercises they started with. */
export function endBlocks(s: State, { restore = false }: { restore?: boolean } = {}): void {
  const plan = blocksOf(s)
  if (plan && restore) for (const slot of plan.slots) putInto(s, slot, slot.base.id!)
  const cycle = s.deloadCycle as { every?: number; from?: string } | undefined
  if (plan && cycle?.every === plan.every && cycle.from === plan.from) setDeloadEvery(s, 0)
  delete s.exBlocks
}
