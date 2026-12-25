// The three additions on Home, one row each, and the hook that moves the routines on when a new
// training block begins (lib/exercise-blocks.ts).
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtDate, todayISO } from '../lib/format.ts'
import { applyBlock, blockDue, blockStatus, changesAt } from '../lib/exercise-blocks.ts'
import { Row, Section } from './ui.jsx'

export function blockLine(S, today) {
  const st = blockStatus(S, today)
  if (!st) return t('Heavier week by week, new exercises every few weeks.')
  if (st.done) return t('Finished. Time for a new one?')
  const fresh = st.block > 0 && (st.week - 1) % st.plan.every === 0 && !st.paused ? changesAt(st.plan, st.block).length : 0
  return t('Week {0} of {1}', st.week, st.plan.weeks) + ' · ' + (fresh ? t('new exercises this week: {0}', fresh)
    : st.nextOn ? t('new exercises on {0}', fmtDate(st.nextOn)) : t('last block'))
}

export function ExtrasCard({ S }) {
  const nav = useNavigate()
  return <Section className="extras-home">
    <Row icon="sparkles" iconTint="var(--indigo)" title={t('Future me')} subtitle={t('What training could change, and when.')} accessory="chevron" onClick={() => nav('/future-me')} />
    <Row icon="camera" iconTint="var(--blue)" title={t('Scan a machine')} subtitle={t('Take a photo, get a workout.')} accessory="chevron" onClick={() => nav('/scan-machine')} />
    <Row icon="chartLine" iconTint="var(--green)" title={t('Training block')} subtitle={blockLine(S)} accessory="chevron" onClick={() => nav('/plan/blocks')} />
  </Section>
}

/** Once the profile is loaded: on opening the app, on coming back to it, and after a workout. */
export function useExerciseBlocks(ready) {
  const S = useStore(s => s.S)
  useEffect(() => {
    if (!ready) return
    const move = () => {
      const { S: now, update } = useStore.getState()
      if (document.visibilityState === 'hidden' || !blockDue(now, todayISO())) return
      const n = changesAt(blockStatus(now).plan, blockStatus(now).block).length
      update(s => { applyBlock(s) })
      useUI.getState().toast(t('A new block starts. New exercises: {0}', n))
    }
    move()
    document.addEventListener('visibilitychange', move)
    return () => document.removeEventListener('visibilitychange', move)
  }, [ready, S?.exBlocks, S?.active, S?.programme]) // eslint-disable-line react-hooks/exhaustive-deps
}
