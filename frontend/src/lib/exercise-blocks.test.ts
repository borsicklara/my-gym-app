import { describe, it, expect } from 'vitest'
import { planBlocks, blockStatus, blockDue, applyBlock, startBlocks, endBlocks, changesAt, blocksOf, variationsOf, mainSlot, blockCount, type PlanOptions } from './exercise-blocks.ts'
import { EXIDX, isLoadedEq } from './exercises.ts'
import { deloadCycleOf } from './deload-cycle.js'
import type { State } from '../types/model.ts'

const MON = '2026-01-05'
const week = (n: number) => new Date(Date.parse(MON + 'T12:00:00Z') + n * 604800000).toISOString().slice(0, 10)
// bench press, dumbbell incline press, triceps pushdown, seated row; squat, leg extension, crunch
const state = (): State => ({
  unit: 'kg', weekStart: 1, workouts: [], routines: [
    { id: 'push', name: 'Push', ex: [
      { id: '0025', sets: 4, reps: 6, mode: 'reps', weight: 80, note: 'grip on the rings' },
      { id: '0314', sets: 3, reps: 10, repsMin: 8, mode: 'reps', weight: 24, restSec: 90, prog: 'double', note: 'bench on 3' },
      { id: '0201', sets: 3, reps: 12, mode: 'reps', weight: 25, sg: 'a' },
    ] },
    { id: 'legs', name: 'Legs', ex: [{ id: '0043', sets: 5, reps: 5, mode: 'reps', weight: 100 }, { id: '0585', sets: 3, reps: 12, mode: 'reps', weight: 40 }] },
  ],
})
const opts: PlanOptions = { routineIds: ['push', 'legs'], weeks: 12, every: 4, keepMain: true }
const plan = (S: State, o = {}) => planBlocks(S, { ...opts, ...o }, MON)!
const ids = (S: State) => S.routines.map(r => r.ex.map(x => x.id))

describe('planBlocks', () => {
  it('keeps the main lifts and gives the others a new exercise per block for the same muscle', () => {
    const S = state(), p = plan(S)
    expect(mainSlot(S.routines[0]!)).toBe(0)
    expect(p.slots.map(s => s.base.id)).toEqual(['0314', '0201', '0585'])
    for (const s of p.slots) {
      expect(s.ids).toHaveLength(3)
      expect(new Set(s.ids).size).toBe(3)
      for (const id of s.ids) {
        expect(EXIDX[id]!.tg).toBe(EXIDX[s.base.id]!.tg)
        expect(isLoadedEq(id)).toBe(isLoadedEq(s.base.id))
      }
    }
    // Nothing lands twice in one routine.
    const push = p.slots.filter(s => s.rid === 'push').flatMap(s => s.ids)
    expect(new Set([...push, '0025']).size).toBe(push.length + 1)
  })
  it('changes the main lifts too when asked, and only the routines picked', () => {
    expect(plan(state(), { keepMain: false }).slots).toHaveLength(5)
    expect(plan(state(), { routineIds: ['legs'] }).slots.map(s => s.rid)).toEqual(['legs'])
  })
  it('is null when nothing would change', () => {
    expect(planBlocks(state(), { ...opts, routineIds: [] }, MON)).toBeNull()
    expect(planBlocks(state(), { ...opts, weeks: 4 }, MON)).toBeNull()
  })
  it('stays inside the equipment of the active gym', () => {
    const S = { ...state(), equipProfiles: [{ id: 'g', name: 'Home', equipment: ['dumbbell', 'barbell', 'bench', 'adjustable bench'] }], equipProfileId: 'g', activeEquip: 'g', equipFilter: true } as unknown as State
    for (const id of variationsOf(state(), EXIDX['0314']!, 4, new Set())) expect(id).not.toBe('0314')
    expect(variationsOf(S, EXIDX['0314']!, 4, new Set()).length).toBeGreaterThan(0)
  })
  it('never swaps an ordinary lift for one that needs teaching', () => {
    for (const id of ['0032', '0085', '0043', '0025', '0314', '0585', '0586', '0334']) for (const v of variationsOf(state(), EXIDX[id]!, 12, new Set())) {
      expect(EXIDX[v]!.cat).not.toBe('olympic')
      expect(EXIDX[v]!.n).not.toMatch(/clean|snatch|jerk/)
    }
  })
  it('blockCount rounds a short last block up', () => { expect([blockCount(12, 4), blockCount(8, 3), blockCount(3, 4)]).toEqual([3, 3, 1]) })
})

describe('through the weeks', () => {
  it('moves the routines when the block begins, once', () => {
    const S = state(), p = plan(S)
    startBlocks(S, p, { today: MON })
    const before = JSON.stringify(S.routines)
    for (const n of [0, 3]) { expect(blockDue(S, week(n))).toBe(false); expect(applyBlock(S, week(n))).toBe(false) }
    expect(JSON.stringify(S.routines)).toBe(before)
    expect(blockStatus(S, week(3))).toMatchObject({ week: 4, block: 0, blocks: 3, nextOn: week(4), done: false })
    expect(applyBlock(S, week(4))).toBe(true)
    expect(ids(S)[0]).toEqual(['0025', p.slots[0]!.ids[1], p.slots[1]!.ids[1]])
    expect(blockDue(S, week(4))).toBe(false)
    expect(applyBlock(S, week(4))).toBe(false)
  })
  it('keeps sets, reps, rest and superset, and drops the old weight and cue', () => {
    const S = state()
    startBlocks(S, plan(S), { today: MON }); applyBlock(S, week(4))
    const [main, a, b] = S.routines[0]!.ex
    expect(main).toEqual(state().routines[0]!.ex[0])
    expect(a).toMatchObject({ sets: 3, reps: 10, repsMin: 8, restSec: 90, prog: 'double', weight: 0 })
    expect(a!.note).toBeUndefined()
    expect(b!.sg).toBe('a')
  })
  it('a phone left off for weeks lands in the right block', () => {
    const S = state(), p = plan(S)
    startBlocks(S, p, { today: MON }); applyBlock(S, week(9))
    expect(ids(S)[1]).toEqual(['0043', p.slots[2]!.ids[2]])
  })
  it('two devices end up the same', () => {
    const A = state(); startBlocks(A, plan(A), { today: MON })
    const B = JSON.parse(JSON.stringify(A)) as State
    applyBlock(A, week(5)); applyBlock(B, week(4)); applyBlock(B, week(6))
    expect(B.routines).toEqual(A.routines)
  })
  it('leaves alone what you changed yourself', () => {
    const S = state(); startBlocks(S, plan(S), { today: MON })
    S.routines[0]!.ex[1] = { id: '0662', sets: 2, reps: 20 }
    S.routines[0]!.ex.splice(2, 1)
    S.routines.pop()
    applyBlock(S, week(4))
    expect(S.routines).toHaveLength(1)
    expect(S.routines[0]!.ex.map(x => x.id)).toEqual(['0025', '0662'])
  })
  it('waits for a running workout', () => {
    const S = state(); startBlocks(S, plan(S), { today: MON })
    S.active = { id: 'w' } as never
    expect(applyBlock(S, week(4))).toBe(false)
    S.active = null
    expect(applyBlock(S, week(4))).toBe(true)
  })
  it('ends after its weeks', () => {
    const S = state(); startBlocks(S, plan(S), { today: MON })
    expect(blockStatus(S, week(11))).toMatchObject({ done: false, block: 2, week: 12, nextOn: null })
    expect(blockStatus(S, week(12))!.done).toBe(true)
  })
})

describe('ending it', () => {
  it('puts the original exercises back, plan and all', () => {
    const S = state(); startBlocks(S, plan(S), { light: true, today: MON })
    expect(deloadCycleOf(S)).toMatchObject({ every: 4, from: MON })
    applyBlock(S, week(4)); endBlocks(S, { restore: true })
    expect(S.routines).toEqual(state().routines)
    expect(S.exBlocks).toBeUndefined()
    expect(deloadCycleOf(S).every).toBe(0)
  })
  it('or leaves the routines, and a deload rhythm of your own', () => {
    const S = state(); startBlocks(S, plan(S), { today: MON }); applyBlock(S, week(4))
    S.deloadCycle = { every: 6, from: MON }
    const now = ids(S); endBlocks(S)
    expect(ids(S)).toEqual(now)
    expect(deloadCycleOf(S).every).toBe(6)
  })
})

it('changesAt names what a block brings', () => {
  const p = plan(state())
  expect(changesAt(p, 0)).toEqual([])
  expect(changesAt(p, 1)).toHaveLength(3)
})
it('a broken value is no plan', () => {
  for (const x of [null, 3, {}, { from: 'x', slots: [] }, { from: MON, weeks: 'a', every: 4, slots: [] }]) expect(blocksOf({ exBlocks: x } as never)).toBeNull()
})
