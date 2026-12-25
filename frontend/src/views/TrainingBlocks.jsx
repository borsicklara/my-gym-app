// Training blocks (lib/exercise-blocks.ts): pick the routines, how many weeks and how often the
// exercises change, see every change before it starts, then where you are while it runs.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { fmtDate, exCount } from '../lib/format.ts'
import { exOr } from '../lib/exercises.ts'
import { modeOf } from '../lib/history.ts'
import { policyFor, profileRule } from '../lib/progression.ts'
import { glyphOf } from '../lib/glyphs.js'
import { programmeStatus } from '../lib/programmes.js'
import { plusWeeks } from '../lib/deload-cycle.js'
import { WEEK_CHOICES, EVERY_WEEKS, planBlocks, blockStatus, changesAt, startBlocks, endBlocks } from '../lib/exercise-blocks.ts'
import { confirmSheet, starterPlanSheet } from '../sheets.jsx'
import EmptyState from '../components/EmptyState.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Check, Segmented, Switch } from '../components/ui.jsx'
import '../extras.css'

export default function TrainingBlocks() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const st = blockStatus(S)
  return <div className="narrow">
    <div className="hdr"><button className="iconbtn" data-back="/plan" onClick={() => nav('/plan')} aria-label={t('Plan')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Training block')}</h1>
        <div className="sub">{t('Heavier week by week, with new exercises every few weeks.')}</div></div></div>
    {st ? <Running S={S} st={st} /> : !S.routines.some(r => r.ex.length)
      ? <EmptyState icon="clipboard" title={t('No routines yet.')} text={t('A training block works on your routines, so you need at least one first.')}>
        <Button variant="tinted" icon="clipboard" onClick={starterPlanSheet}>{t('Load starter plan')}</Button></EmptyState>
      : <Setup S={S} />}
  </div>
}

function Changes({ S, plan, block }) {
  const all = changesAt(plan, block)
  if (!all.length) return <p className="small muted">{t('Same exercises as the block before.')}</p>
  return S.routines.filter(r => all.some(c => c.rid === r.id)).map(r => <div key={r.id} className="blk-routine">
    <div className="small dim">{r.name}</div>
    {all.filter(c => c.rid === r.id).map(c => { const a = exOr(c.from), b = exOr(c.to); return <div key={c.from + c.to} className="blk-swap small">
      <span className={'muted ' + exerciseNameClass(a)}>{exerciseNameFor(a)}</span><Icon name="chevronRight" /><span className={exerciseNameClass(b)}>{exerciseNameFor(b)}</span></div> })}
  </div>)
}

function BlockList({ S, plan, now = -1, light }) {
  const blocks = plan.slots[0]?.ids.length || 0
  return Array.from({ length: blocks }, (_, b) => {
    const first = b * plan.every, last = Math.min(plan.weeks, first + plan.every)
    return <section key={b} className="card tools-card" data-block={b}>
      <h3 className="tools-h">{t('Block {0}', b + 1)}<span className="small dim blk-when">{t('Weeks {0} to {1}', first + 1, last)} · {fmtDate(plusWeeks(plan.from, first))}</span>{b === now && <span className="tag acc">{t('Now')}</span>}</h3>
      {b === 0 ? <p className="small muted" style={{ margin: 0 }}>{t('Your routines as they are.')}</p> : <Changes S={S} plan={plan} block={b} />}
      {light && last - first === plan.every && <p className="small dim blk-light"><Icon name="battery" />{t('Week {0} is a lighter one.', last)}</p>}
    </section>
  })
}

function Setup({ S }) {
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const usable = S.routines.filter(r => r.ex.length)
  const [out, setOut] = useState([])
  const [weeks, setWeeks] = useState(12)
  const [every, setEvery] = useState(4)
  const [keepMain, setKeepMain] = useState(true)
  const [light, setLight] = useState(true)
  const routineIds = usable.map(r => r.id).filter(id => !out.includes(id))
  const plan = useMemo(() => planBlocks(S, { routineIds, weeks, every, keepMain }), [S, out, weeks, every, keepMain]) // eslint-disable-line react-hooks/exhaustive-deps
  const running = programmeStatus(S)?.current
  // Exercises whose weight never moves by itself, because their progression is switched off.
  const still = usable.filter(r => routineIds.includes(r.id)).flatMap(r => r.ex.filter(x => modeOf(x) === 'reps' && policyFor(x, r, 'reps', profileRule(S)) === 'off')).length
  if (running) return <div className="card"><p className="muted" style={{ margin: 0 }}>{t('A programme is running and has its own weeks. Finish or end it first, then start a training block.')}</p></div>
  const start = () => { update(s => { startBlocks(s, plan, { light }) }); window.scrollTo(0, 0); toast(t('Your block starts this week.')) }
  return <>
    <section className="card tools-card">
      <h2 className="tools-h"><Icon name="clipboard" />{t('Which routines?')}</h2>
      <div className="list extras-list">{usable.map(r => { const on = !out.includes(r.id); const flip = () => setOut(on ? [...out, r.id] : out.filter(x => x !== r.id)); return <div key={r.id} className="item">
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span><div className="grow" onClick={flip}><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        <Check checked={on} onChange={flip} label={r.name} /></div> })}</div>
      <div className="about-lbl extras-gap">{t('How many weeks?')}</div>
      <Segmented value={String(weeks)} onChange={v => setWeeks(Number(v))} options={WEEK_CHOICES.map(n => ({ value: String(n), label: String(n) }))} />
      <div className="about-lbl extras-gap">{t('New exercises every … weeks')}</div>
      <Segmented value={String(every)} onChange={v => setEvery(Number(v))} options={EVERY_WEEKS.map(n => ({ value: String(n), label: String(n) }))} />
      <div className="extras-switch"><span><span>{t('Keep the main lifts')}</span><span className="small dim">{t('The first big lift of each routine stays, so you can watch it climb.')}</span></span>
        <Switch checked={keepMain} onChange={setKeepMain} aria-label={t('Keep the main lifts')} /></div>
      <div className="extras-switch"><span><span>{t('Lighter last week')}</span><span className="small dim">{t('Fewer sets at the end of each block, to recover before the next.')}</span></span>
        <Switch checked={light} onChange={setLight} aria-label={t('Lighter last week')} /></div>
    </section>
    <div className="card small muted">
      {t('The weight goes up by the progression rule of each exercise: hit your reps and next time it is a little heavier.')}
      {still > 0 && ' ' + t('Progression is switched off for some exercises ({0}), so they stay where they are. Open them in the routine to change that.', still)}
    </div>
    {plan ? <><BlockList S={S} plan={plan} light={light} /><Button variant="primary" icon="play" className="blk-start" onClick={start}>{t('Start this block')}</Button></>
      : <div className="card"><p className="muted" style={{ margin: 0 }}>{t('Nothing to change with this choice. Pick another routine, or let the main lifts change too.')}</p></div>}
  </>
}

function Running({ S, st }) {
  const update = useStore(s => s.update)
  const end = restore => { update(s => { endBlocks(s, { restore }) }); useUI.getState().toast(restore ? t('Your first exercises are back.') : t('Block ended. Your routines stay as they are now.')) }
  const back = () => confirmSheet({ title: t('Go back to your first exercises?'), message: t('Your routines get the exercises and numbers they had before the block. Logged workouts stay.'), confirmText: t('Put them back'), onConfirm: () => end(true) })
  return <>
    <section className="card tools-card">
      <div className="tools-big">{st.done ? t('Block finished. Well done!') : t('Week {0} of {1}', st.week, st.plan.weeks)}</div>
      <div className="small muted">{st.done ? t('Start a new one whenever you like. Your weights carry on from here.')
        : st.paused ? t('A programme is running, so the exercises wait until it is over.')
          : st.nextOn ? t('New exercises on {0}. They change by themselves.', fmtDate(st.nextOn)) : t('Last block. Keep going!')}</div>
      <div className="blk-bar" aria-hidden="true"><i style={{ width: (st.done ? 100 : st.week / st.plan.weeks * 100) + '%' }} /></div>
      <div className="photo-pick"><Button variant={st.done ? 'primary' : undefined} onClick={() => end(false)}>{st.done ? t('Plan a new block') : t('End it here')}</Button>
        <Button icon="undo" onClick={back}>{t('Put exercises back')}</Button></div>
    </section>
    <BlockList S={S} plan={st.plan} now={st.done ? -1 : st.block} light={S.deloadCycle?.every === st.plan.every && S.deloadCycle?.from === st.plan.from} />
  </>
}
