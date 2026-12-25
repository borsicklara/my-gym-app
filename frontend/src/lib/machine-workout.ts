// A workout out of what a photo of a machine showed (api/coach/photos.js scanMachine). The AI only
// says what is standing there; which exercises, sets and reps come from the catalogue and the rules
// below, so the same machine always gives the same workout and nothing made up can get into it.
import { EXIDX, allExercises, everydayScore, isCardio, searchExercises, isHold } from './exercises.ts'
import { exAvailable } from './equipment.js'
import { pickedExerciseConfig } from './history.ts'
import type { Exercise } from '../types/library.ts'
import type { RoutineSlot, State } from '../types/model.ts'

/** One thing recognised in the photos. */
export interface Scanned { name: string; equipment: string; muscles: string[]; searches: string[]; sure: number }
export type Aim = 'strength' | 'muscle' | 'endurance'
export interface Pick { ex: Exercise; from: 'machine' | 'extra' }

export const SURE_ENOUGH = 0.55
export const LENGTHS = [3, 5, 7]

// What the photo calls it, in the catalogue's `eq` words. Equipment the catalogue has no word for
// is matched by the exercise names alone.
const EQ: Record<string, string[]> = {
  barbell: ['barbell', 'olympic barbell'], 'ez barbell': ['ez barbell'], 'trap bar': ['trap bar'],
  'resistance band': ['resistance band', 'band'], 'weight plate': ['weight plate', 'weighted'],
  'pull-up bar': ['body weight', 'weighted'], bench: ['dumbbell', 'body weight'],
  treadmill: [], 'rowing machine': [], other: [],
}
const eqsOf = (s: Scanned): string[] => EQ[s.equipment] || [s.equipment]
const CARDIO_KIT = new Set(['treadmill', 'rowing machine', 'stationary bike', 'elliptical machine', 'stepmill machine', 'skierg machine', 'upper body ergometer'])
// Kit that does one thing, or a couple: a leg press is no place for seven exercises.
const SINGLE = new Set(['leverage machine', 'sled machine'])
const LIFTING = new Set(['strength', 'calisthenics', 'olympic'])
const usable = (e: Exercise): boolean => LIFTING.has(e.cat || 'strength') || isCardio(e)
// More than one joint first: it needs the freshest legs.
export const isCompound = (e: Exercise | null | undefined): boolean =>
  !!e && !/\b(curl|extension|fly|flye|raise|kickback|pullover|pushdown|shrug|crunch|calf|adduction|abduction|twist)\b/i.test(e.n || '') &&
  (Array.isArray(e.sm) ? e.sm.length : e.sm ? 1 : 0) > 0

/** The catalogue's exercises for one scanned thing, best first. */
export function exercisesOn(S: Partial<State>, item: Scanned): Exercise[] {
  const list = allExercises(S).filter(usable), eqs = eqsOf(item), cardio = CARDIO_KIT.has(item.equipment)
  const score = new Map<string, number>()
  item.searches.concat(item.name.toLowerCase()).forEach((q, i) => {
    // The equipment is what the photo is surest of, so a hit on other kit only counts when the
    // catalogue has no word for this one.
    searchExercises(list, q).filter(e => (eqs.length ? eqs.includes(e.eq || '') : cardio ? isCardio(e) : true)).slice(0, 6).forEach((e, rank) => {
      const points = 40 - i * 3 - rank * 5 + everydayScore(e) + (item.muscles.includes(e.tg || '') ? 8 : 0)
      score.set(e.id, Math.max(score.get(e.id) || -99, points))
    })
  })
  // Free weights and cables do far more than the few names the AI thought of.
  if (eqs.length && !SINGLE.has(item.equipment) && !cardio) {
    for (const e of list) {
      if (!eqs.includes(e.eq || '') || score.has(e.id)) continue
      const s = everydayScore(e)
      if (s >= 8) score.set(e.id, s + (item.muscles.includes(e.tg || '') ? 6 : 0))
    }
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([id]) => EXIDX[id]).filter((e): e is Exercise => !!e)
}

/** A machine typed by name, read as the kit its best match is done on. Null when nothing matches. */
export function typedMachine(S: Partial<State>, name: string): Scanned | null {
  const q = name.replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!q) return null
  const top = searchExercises(allExercises(S).filter(usable), q)[0]
  if (!top) return null
  const kit = isCardio(top) ? 'treadmill' : top.eq === 'body weight' ? 'pull-up bar' : top.eq || 'other'
  return { name: q[0]!.toUpperCase() + q.slice(1), equipment: kit, muscles: top.tg ? [top.tg] : [], searches: [q.toLowerCase()], sure: 1 }
}

const primaryOf = (e: Exercise): string => e.tg || e.bp || ''

/**
 * Up to `size` exercises: every machine gets its best one first, then more from the machines, one
 * per muscle before a second for any. A machine that only does one or two things is rounded out
 * with bodyweight or the person's own kit when `extras` allows, marked so the screen can say it.
 */
export function proposeWorkout(S: Partial<State>, items: Scanned[], { size = 5, extras = true }: { size?: number; extras?: boolean } = {}): Pick[] {
  const out: Pick[] = [], used = new Map<string, number>()
  const has = (e: Exercise) => out.some(p => p.ex.id === e.id)
  const take = (ex: Exercise, from: Pick['from']) => { out.push({ ex, from }); used.set(primaryOf(ex), (used.get(primaryOf(ex)) || 0) + 1) }
  const pools = items.map(it => ({ it, list: exercisesOn(S, it), taken: 0, max: CARDIO_KIT.has(it.equipment) ? 1 : SINGLE.has(it.equipment) ? 2 : size }))
  for (const p of pools) {
    const first = p.list.find(e => !has(e))
    if (first && out.length < size) { take(first, 'machine'); p.taken++ }
  }
  for (const perMuscle of [1, 2]) {
    for (let again = true; again && out.length < size;) {
      again = false
      for (const p of pools) {
        if (out.length >= size || p.taken >= p.max) continue
        // A second exercise on a one-trick machine is only worth it for another muscle (calf
        // presses on the leg press), and never a near copy of the first.
        const next = p.list.find(e => !has(e) && (used.get(primaryOf(e)) || 0) < perMuscle && !(SINGLE.has(p.it.equipment) && used.has(primaryOf(e))))
        if (next) { take(next, 'machine'); p.taken++; again = true }
      }
    }
  }
  if (extras && out.length && out.length < size && !out.every(p => isCardio(p.ex))) {
    const lower = out.some(p => /legs/.test(p.ex.bp || ''))
    // What goes with it: the same half of the body, then the middle.
    const wanted = lower ? ['glutes', 'hamstrings', 'quads', 'calves', 'abs'] : ['upper back', 'pectorals', 'lats', 'front delts', 'triceps', 'biceps', 'abs']
    const list = allExercises(S).filter(e => e.cat && LIFTING.has(e.cat) && !isHold(e) && (e.eq === 'body weight' || (e.eq === 'dumbbell' && exAvailable(S, e))) && exAvailable(S, e))
      .sort((a, b) => everydayScore(b) - everydayScore(a) || (a.id < b.id ? -1 : 1))
    for (const tg of wanted) {
      if (out.length >= size) break
      if (used.has(tg)) continue
      const e = list.find(x => x.tg === tg && !has(x))
      if (e) take(e, 'extra')
    }
  }
  const order = (p: Pick) => (isCardio(p.ex) ? 0 : isCompound(p.ex) ? 1 : p.ex.tg === 'abs' || p.ex.tg === 'obliques' ? 3 : 2)
  return out.map((p, i) => ({ p, i })).sort((a, b) => order(a.p) - order(b.p) || a.i - b.i).map(x => x.p)
}

const SCHEME: Record<Aim, { main: [number, number, number]; rest: [number, number, number]; pause: [number, number] }> = {
  // sets, lower rep, upper rep; rest for the big ones and the rest, in seconds
  strength: { main: [4, 4, 6], rest: [3, 8, 10], pause: [180, 90] },
  muscle: { main: [3, 8, 12], rest: [3, 10, 15], pause: [120, 75] },
  endurance: { main: [3, 12, 15], rest: [2, 15, 20], pause: [75, 45] },
}

/** A routine slot for a pick: the exercise's own start (kind, sides) with the aim's sets and reps. */
export function slotFor(S: Partial<State>, ex: Exercise, aim: Aim): RoutineSlot {
  const cfg = pickedExerciseConfig(ex.id, undefined, S as Parameters<typeof pickedExerciseConfig>[2]) as Record<string, unknown>
  if (cfg.mode !== 'reps') return { ...cfg, id: ex.id } as RoutineSlot
  const s = SCHEME[aim], big = isCompound(ex), [sets, lo, hi] = big ? s.main : s.rest
  const k = cfg.side ? 2 : 1       // an exercise done a side at a time counts both
  // A rep range with double progression: add reps to the top, then weight.
  return { ...cfg, id: ex.id, sets, reps: hi * k, repsMin: lo * k, prog: 'double', restSec: s.pause[big ? 0 : 1] } as RoutineSlot
}
