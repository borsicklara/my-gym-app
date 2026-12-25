import { describe, it, expect } from 'vitest'
import { proposeWorkout, exercisesOn, slotFor, isCompound, typedMachine, type Scanned } from './machine-workout.ts'
import { EXIDX, isCardio } from './exercises.ts'

const S = { routines: [], workouts: [] }
const it_ = (name: string, equipment: string, muscles: string[], searches: string[]): Scanned => ({ name, equipment, muscles, searches, sure: 0.9 })
const legPress = it_('Leg press', 'sled machine', ['quads', 'glutes'], ['leg press', 'calf press'])
const cable = it_('Cable crossover station', 'cable', ['pectorals', 'lats'], ['cable crossover', 'lat pulldown', 'triceps pushdown'])
const names = (items: Scanned[], o = {}) => proposeWorkout(S, items, o).map(p => `${p.ex.eq}: ${p.ex.n}`)

describe('proposeWorkout', () => {
  it('a leg press comes first and is rounded out', () => {
    const w = proposeWorkout(S, [legPress])
    expect(w[0]!.ex.n).toMatch(/leg press/)
    expect(w).toHaveLength(5)
    expect(w.filter(p => p.from === 'machine').every(p => p.ex.eq === 'sled machine')).toBe(true)
    expect(w.some(p => p.from === 'extra')).toBe(true)
    expect(proposeWorkout(S, [legPress], { extras: false }).every(p => p.from === 'machine')).toBe(true)
  })
  it('a cable station fills the workout on its own, a muscle at a time', () => {
    const w = proposeWorkout(S, [cable])
    expect(w).toHaveLength(5)
    expect(w.every(p => p.ex.eq === 'cable' && p.from === 'machine')).toBe(true)
    expect(new Set(w.map(p => p.ex.tg)).size).toBe(5)
  })
  it('every scanned machine is in it, and nothing twice', () => {
    const w = proposeWorkout(S, [legPress, cable, it_('Smith machine', 'smith machine', ['quads'], ['smith squat'])], { size: 5 })
    expect(new Set(w.map(p => p.ex.eq))).toEqual(new Set(['sled machine', 'cable', 'smith machine']))
    expect(new Set(w.map(p => p.ex.id)).size).toBe(w.length)
  })
  it('a treadmill is one cardio block, not five', () => {
    const w = proposeWorkout(S, [it_('Treadmill', 'treadmill', ['cardiovascular system'], ['treadmill', 'run on treadmill'])])
    expect(w).toHaveLength(1)
    expect(isCardio(w[0]!.ex)).toBe(true)
  })
  it('nothing recognised is nothing proposed, and made-up names find nothing', () => {
    expect(names([])).toEqual([])
    expect(exercisesOn(S, it_('Zorblax', 'sled machine', [], ['zorblax']))).toEqual([])
  })
  it('keeps to the size asked for, big lifts before small ones', () => {
    for (const size of [3, 5, 7]) expect(proposeWorkout(S, [cable], { size })).toHaveLength(size)
    const flags = proposeWorkout(S, [legPress, cable], { size: 7 }).map(p => isCompound(p.ex))
    expect(flags.indexOf(false)).toBeGreaterThan(flags.indexOf(true))
  })
})

describe('slotFor', () => {
  const press = EXIDX['0739']!, ext = EXIDX['0585']!
  it('fewer reps for strength, more for endurance', () => {
    expect(slotFor(S, press, 'strength')).toMatchObject({ id: '0739', sets: 4, repsMin: 4, reps: 6, prog: 'double' })
    expect(slotFor(S, press, 'muscle')).toMatchObject({ sets: 3, repsMin: 8, reps: 12 })
    expect(slotFor(S, ext, 'endurance')).toMatchObject({ sets: 2, repsMin: 15, reps: 20 })
  })
})

describe('typedMachine', () => {
  it('reads the kit from the best match, so typing works without a photo', () => {
    expect(typedMachine(S, ' leg  press ')).toMatchObject({ name: 'Leg press', equipment: 'sled machine', muscles: ['quads'], sure: 1 })
    expect(proposeWorkout(S, [typedMachine(S, 'lat pulldown')!])[0]!.ex.eq).toBe('cable')
    expect(proposeWorkout(S, [typedMachine(S, 'treadmill')!])).toHaveLength(1)
    expect(typedMachine(S, '  ')).toBeNull()
    expect(typedMachine(S, 'zorblax quuxifier')).toBeNull()
  })
})
