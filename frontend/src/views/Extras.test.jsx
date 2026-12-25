// @vitest-environment happy-dom
// Future me, Scan a machine and Training block, as screens. The server is a fake.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FutureMe from './FutureMe.jsx'
import ScanMachine from './ScanMachine.jsx'
import TrainingBlocks from './TrainingBlocks.jsx'
import { ExtrasCard, useExerciseBlocks } from '../components/ExtrasCard.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { starterRoutines } from '../lib/starter.js'
import { plusWeeks } from '../lib/deload-cycle.js'
import { api } from '../lib/api.js'

vi.mock('../lib/api.js', async orig => ({ ...(await orig()), api: vi.fn() }))
vi.mock('../lib/media-ingest.js', async orig => ({ ...(await orig()), decodeImage: async () => ({ close() {} }), encodeImage: async () => ({ blob: new Blob(['x']), mime: 'image/jpeg' }) }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root, box, answers
beforeEach(() => {
  answers = { '/api/coach/photos': { scan: { name: 'Anthropic API' }, picture: { name: 'OpenAI API' } } }
  api.mockReset()
  api.mockImplementation(async p => { const a = answers[p]; if (a instanceof Error) throw a; return a || {} })
})
afterEach(() => { if (root) act(() => root.unmount()); box?.remove(); root = box = null })

async function mount(node, S = {}, { coach = true } = {}) {
  useStore.setState({
    S: { ...JSON.parse(JSON.stringify(DEF)), unit: 'kg', ...S }, ready: true, user: { id: 'u', name: 'A' },
    config: { coach: coach ? { enabled: true, provider: 'anthropic' } : null },
  })
  box = document.createElement('div'); document.body.appendChild(box)
  root = createRoot(box)
  await act(async () => { root.render(<MemoryRouter>{node}</MemoryRouter>) })
}
const button = text => [...box.querySelectorAll('button')].find(b => b.textContent.includes(text))
const click = el => act(async () => { el.click() })
const pick = async () => {
  const input = box.querySelector('[data-pick="library"]')
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })], configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 30)) })
}
const sentTo = p => api.mock.calls.filter(c => c[0] === p)
const year = new Date().getFullYear()
const me = { sex: 'male', birthYear: year - 34, heightCm: 180, bodyweight: [{ d: '2026-01-01', w: 95 }], targetW: 85 }

describe('Future me', () => {
  it('gives the timeline without any AI', async () => {
    await mount(<FutureMe />, me, { coach: false })
    expect(box.querySelector('[data-weeks]').textContent).toMatch(/\d+ to \d+ (weeks|months)/)
    expect(box.textContent).toContain('to reach about 85 kg')
    expect(box.querySelector('[data-pick]')).toBeNull()
  })
  it('sends a photo only after the checkbox, with the change of the chosen month', async () => {
    answers['/api/coach/future-picture'] = { image: { mime: 'image/jpeg', data: 'QUJD' }, months: 6 }
    await mount(<FutureMe />, me)
    await pick()
    const send = button('Send photo and make picture')
    expect(send.disabled).toBe(true)
    expect(box.textContent).toContain('OpenAI API')
    await click(box.querySelector('[role="checkbox"]'))
    await click(button('Send photo and make picture'))
    const body = JSON.parse(sentTo('/api/coach/future-picture')[0][1].body)
    expect(body).toMatchObject({ agreed: true, myself: true, age: 34, heightCm: 180, weightKg: 95, months: 6 })
    expect(body.fatKg).toBeLessThan(0)
    expect(box.querySelector('[data-made]')).toBeTruthy()
    expect(box.textContent).toContain('AI illustration')
  })
  it('has nothing for a minor', async () => {
    await mount(<FutureMe />, { ...me, birthYear: year - 16 })
    expect(box.querySelector('[data-refused="age"]')).toBeTruthy()
    expect(box.querySelector('[data-pick]')).toBeNull()
  })
})

describe('Scan a machine', () => {
  it('turns a photo into a routine', async () => {
    answers['/api/coach/scan-machine'] = { items: [{ name: 'Leg press', equipment: 'sled machine', muscles: ['quads'], searches: ['leg press', 'calf press'], sure: 0.4 }] }
    await mount(<ScanMachine />)
    await pick()
    expect(sentTo('/api/coach/scan-machine')).toHaveLength(0)
    await click(button('Send and find a workout'))
    expect(box.querySelectorAll('.extras-list .item')).toHaveLength(5)
    expect(box.querySelector('[data-unsure]')).toBeTruthy()
    await click(box.querySelector('.extras-list .item:last-child .iconbtn'))
    await click(button('Save to my plan'))
    const [r] = useStore.getState().S.routines
    expect(r.name).toBe('Leg press')
    expect(r.ex).toHaveLength(4)
    expect(r.ex[0]).toMatchObject({ id: '0739', sets: 3, repsMin: 8, reps: 12 })
  })
  it('says what went wrong, and finds nothing in a photo of nothing', async () => {
    answers['/api/coach/scan-machine'] = Object.assign(new Error('x'), { status: 429, code: 'cap' })
    await mount(<ScanMachine />)
    await pick(); await click(button('Send and find a workout'))
    expect(box.querySelector('[role="alert"]').textContent).toContain('today')
    answers['/api/coach/scan-machine'] = { items: [] }
    await click(button('Send and find a workout'))
    expect(box.querySelector('[role="status"]').textContent).toContain('No gym equipment')
  })
})

describe('Training block', () => {
  const routines = starterRoutines()
  it('starts from the preview, and Home says where it is', async () => {
    await mount(<><TrainingBlocks /><ExtrasCard S={{ ...DEF }} /></>, { routines })
    expect(box.querySelectorAll('[data-block]')).toHaveLength(3)
    await click(button('Start this block'))
    expect(useStore.getState().S.exBlocks).toMatchObject({ weeks: 12, every: 4, at: 0 })
    expect(useStore.getState().S.deloadCycle.every).toBe(4)
    expect(box.textContent).toContain('Week 1 of 12')
  })
  it('the app moves the routines on when the weeks are up, and puts them back when asked', async () => {
    const Hook = () => { useExerciseBlocks(true); const S = useStore(s => s.S); return <><TrainingBlocks /><ExtrasCard S={S} /></> }
    await mount(<Hook />, { routines })
    await click(button('Start this block'))
    const before = JSON.stringify(useStore.getState().S.routines.map(r => r.ex.map(x => x.id)))
    await act(async () => { useStore.getState().update(s => { s.exBlocks.from = plusWeeks(s.exBlocks.from, -4) }) })
    const S = useStore.getState().S
    expect(S.exBlocks.at).toBe(1)
    expect(JSON.stringify(S.routines.map(r => r.ex.map(x => x.id)))).not.toBe(before)
    expect(box.textContent).toMatch(/new exercises this week: \d+/)
  })
})
