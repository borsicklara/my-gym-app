import { describe, it, expect } from 'vitest'
import { project, middle, healthyFloorKg, type ProjectionInput, type Projection } from './body-projection.ts'

const base: ProjectionInput = { sex: 'male', age: 32, heightCm: 180, weightKg: 95, goal: 'lose', level: 'beginner', days: 3 }
const good = (p: Projection) => { if (!p.ok) throw new Error(p.reason); return p }

describe('project', () => {
  it('gives a believable range that grows with time', () => {
    const { stages } = good(project(base))
    expect(stages.map(s => s.months)).toEqual([3, 6, 12])
    const [q, h, y] = stages
    // About 3 to 9 kg of fat in three months at 95 kg.
    expect(q!.fatKg[0]).toBeLessThan(-2.5); expect(q!.fatKg[0]).toBeGreaterThan(-4)
    expect(q!.fatKg[1]).toBeLessThan(-8); expect(q!.fatKg[1]).toBeGreaterThan(-10)
    expect(h!.fatKg[1]).toBeLessThan(q!.fatKg[1])
    expect(y!.muscleKg[1]).toBeGreaterThan(h!.muscleKg[1])
    for (const s of stages) expect(s.weightKg[0]).toBeLessThanOrEqual(s.weightKg[1])
  })
  it('says how long a target takes, sooner at the fast end', () => {
    const p = good(project({ ...base, targetKg: 85 }))
    expect(p.targetKg).toBe(85)
    expect(p.weeksToTarget![0]).toBeGreaterThan(12)
    expect(p.weeksToTarget![0]).toBeLessThan(18)
    expect(p.weeksToTarget![1]).toBeGreaterThan(p.weeksToTarget![0])
    // Reached, the loss stops there.
    expect(95 + p.stages[2]!.fatKg[1]).toBeCloseTo(85, 0)
  })
  it('never plans below a healthy weight', () => {
    const p = good(project({ ...base, targetKg: 50 }))
    expect(p.raised).toBe(true)
    expect(p.targetKg).toBe(healthyFloorKg(180))
    expect(good(project({ ...base, weightKg: 68 })).stages[2]!.fatKg[1]).toBeGreaterThanOrEqual(healthyFloorKg(180) - 68)
  })
  it('refuses a minor, a lean person who wants to lose, and missing numbers', () => {
    expect(project({ ...base, age: 17 })).toEqual({ ok: false, reason: 'age' })
    expect(project({ ...base, weightKg: 62 })).toEqual({ ok: false, reason: 'lean' })
    expect(project({ ...base, heightCm: null })).toEqual({ ok: false, reason: 'incomplete' })
    expect(project({ ...base, weightKg: NaN })).toEqual({ ok: false, reason: 'incomplete' })
    expect(project({ ...base, weightKg: 62, goal: 'build' }).ok).toBe(true)
  })
  it('a lean person who wants both loses no weight below the floor', () => {
    const { stages } = good(project({ ...base, weightKg: 62, goal: 'both' }))
    expect(stages[2]!.fatKg.map(Number)).toEqual([0, 0])
    expect(stages[2]!.muscleKg[1]).toBeGreaterThan(1)
  })
  it('builds slower with experience, age, fewer days, and for women', () => {
    const top = (o: Partial<ProjectionInput>) => good(project({ ...base, weightKg: 75, goal: 'build', ...o })).stages[2]!.muscleKg[1]
    const you = top({})
    expect(you).toBeGreaterThan(5); expect(you).toBeLessThan(9)
    for (const o of [{ level: 'advanced' }, { age: 60 }, { days: 1 }, { sex: 'female' }] as Partial<ProjectionInput>[]) expect(top(o)).toBeLessThan(you)
    expect(top({ days: 0 })).toBe(0)
  })
  it('a target the wrong way round is no target', () => {
    expect(good(project({ ...base, targetKg: 110 })).weeksToTarget).toBeNull()
    expect(good(project({ ...base, goal: 'build', targetKg: 80 })).weeksToTarget).toBeNull()
  })
  it('one too far off to call has no weeks', () => {
    expect(good(project({ ...base, goal: 'build', weightKg: 70, targetKg: 130 })).weeksToTarget).toBeNull()
  })
})

it('middle is what a picture shows', () => {
  expect(middle({ months: 3, fatKg: [-3, -9], muscleKg: [0.4, 1], weightKg: [87, 92] })).toEqual({ fatKg: -6, muscleKg: 0.7 })
})
