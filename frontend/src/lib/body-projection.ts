// What regular training could change, and how long it would take ("Future me").
//
// Ranges, never one number: the slow end is somebody who trains and eats well most weeks, the fast
// end somebody who hardly misses one. The rates are the usual planning figures for healthy adults
// who are new to neither food nor weights:
//   fat     0.25 to 0.75 % of body weight a week while losing (guidance for keeping muscle tops out
//           around 1 %; that end is left out on purpose), slower when building at the same time
//   muscle  0.5 to 1 % of body weight a month for a beginner, half that with a few years behind you,
//           a quarter for advanced lifters; about 60 % of it for women, a little less from 50 on,
//           less with fewer training days, and slowing down as the months go by
// They are estimates for a plan, not medicine, and the screen says so.
//
// The limits are part of the maths: adults only, no weight loss for somebody who is lean already,
// and no target below a BMI of 20.

export type Sex = 'male' | 'female'
export type Goal = 'lose' | 'build' | 'both'
export type Level = 'beginner' | 'intermediate' | 'advanced'
export type Range = [slow: number, fast: number]

export interface ProjectionInput {
  sex?: Sex | null
  age?: number | null
  heightCm?: number | null
  weightKg?: number | null
  goal: Goal
  level: Level
  /** Training days a week. */
  days: number
  /** Where they want to be; only used in the direction of the goal. */
  targetKg?: number | null
}
/** One point in time. Fat and muscle are changes in kg (fat negative for less). */
export interface Stage { months: number; fatKg: Range; muscleKg: Range; weightKg: Range }
export type Refusal = 'incomplete' | 'age' | 'lean'
export type Projection =
  | { ok: false; reason: Refusal }
  | { ok: true; stages: Stage[]; targetKg: number | null; raised: boolean; weeksToTarget: Range | null }

export const STAGE_MONTHS = [3, 6, 12]
export const MIN_AGE = 18
export const MIN_BMI = 20
const WEEKS_A_MONTH = 52.18 / 12
const HORIZON_WEEKS = 156

const FAT_RATE: Record<'lose' | 'both', Range> = { lose: [0.0025, 0.0075], both: [0.0015, 0.0045] }
const MUSCLE_RATE: Record<Level, Range> = { beginner: [0.005, 0.01], intermediate: [0.0025, 0.005], advanced: [0.001, 0.0025] }
// Less grows in a deficit.
const MUSCLE_SHARE: Record<Goal, number> = { lose: 0.35, both: 0.65, build: 1 }
// Eating a little over maintenance to build brings some fat with it.
const FAT_WITH_MUSCLE: Range = [0.2, 0.4]
const DAY_SHARE = [0, 0.4, 0.75, 0.95, 1, 1, 1, 1]

const num = (v: unknown): number | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null }
export const healthyFloorKg = (heightCm: number): number => Math.ceil(MIN_BMI * (heightCm / 100) ** 2 * 2) / 2
const ageShare = (age: number): number => (age >= 65 ? 0.65 : age >= 50 ? 0.8 : 1)

interface Week { fat: number; muscle: number }
/** Week by week at one end of the range; index 0 is today. */
function run(kg: number, end: 0 | 1, input: ProjectionInput, sex: Sex | null | undefined, age: number, floorFat: number): Week[] {
  const out: Week[] = [{ fat: 0, muscle: 0 }]
  // Unknown sex: the middle of the two.
  const share = MUSCLE_SHARE[input.goal] * (sex === 'female' ? 0.6 : sex === 'male' ? 1 : 0.8) *
    DAY_SHARE[Math.max(0, Math.min(7, Math.round(input.days)))]! * ageShare(age)
  const monthly = MUSCLE_RATE[input.level][end] * share
  for (let w = 1; w <= HORIZON_WEEKS; w++) {
    const prev = out[w - 1]!
    // Gains halve about every year and a half.
    const grown = kg * monthly / WEEKS_A_MONTH * 0.5 ** (w / 78)
    const muscle = prev.muscle + grown
    const fat = input.goal === 'build'
      ? prev.fat + grown * FAT_WITH_MUSCLE[end]
      : Math.max(floorFat, prev.fat - (kg + prev.fat) * FAT_RATE[input.goal][end])
    out.push({ fat, muscle })
  }
  return out
}

const r1 = (n: number): number => Math.round(n * 10) / 10 + 0
const span = (a: number, b: number): Range => (a <= b ? [r1(a), r1(b)] : [r1(b), r1(a)])

export function project(input: ProjectionInput): Projection {
  const age = num(input.age), heightCm = num(input.heightCm), kg = num(input.weightKg)
  if (!age || !heightCm || !kg || heightCm < 120 || heightCm > 230 || kg < 35 || kg > 300) return { ok: false, reason: 'incomplete' }
  if (age < MIN_AGE) return { ok: false, reason: 'age' }
  const floor = healthyFloorKg(heightCm)
  if (input.goal === 'lose' && kg <= floor + 0.5) return { ok: false, reason: 'lean' }

  const wanted = num(input.targetKg)
  let target: number | null = null, raised = false
  if (wanted && input.goal !== 'build' && wanted < kg) { target = Math.max(wanted, floor); raised = target > wanted; if (target >= kg) target = null }
  if (wanted && input.goal === 'build' && wanted > kg) target = wanted

  // Fat never goes below what the target, or a healthy weight, leaves room for.
  const floorFat = Math.min(0, Math.max((target ?? floor) - kg, -kg * 0.35))
  const slow = run(kg, 0, input, input.sex, age, floorFat), fast = run(kg, 1, input, input.sex, age, floorFat)
  const stages = STAGE_MONTHS.map((months): Stage => {
    const w = Math.round(months * WEEKS_A_MONTH), a = slow[w]!, b = fast[w]!
    return {
      months,
      fatKg: [r1(a.fat), r1(b.fat)],
      muscleKg: [r1(a.muscle), r1(b.muscle)],
      weightKg: span(kg + a.fat + a.muscle, kg + b.fat + b.muscle),
    }
  })
  let weeksToTarget: Range | null = null
  if (target != null) {
    const goal = target
    // On the way down the muscle gained is not held against you: what counts is the fat to lose.
    const there = (p: Week) => (input.goal === 'build' ? kg + p.fat + p.muscle >= goal : kg + p.fat <= goal + 0.05)
    const soon = fast.findIndex(there), late = slow.findIndex(there)
    if (soon >= 0) weeksToTarget = [soon, late >= 0 ? late : HORIZON_WEEKS]
  }
  return { ok: true, stages, targetKg: target, raised, weeksToTarget }
}

/** The middle of a stage: what a picture of it should show. */
export function middle(stage: Stage): { fatKg: number; muscleKg: number } {
  const mid = (r: Range) => r1((r[0] + r[1]) / 2)
  return { fatKg: mid(stage.fatKg), muscleKg: mid(stage.muscleKg) }
}
