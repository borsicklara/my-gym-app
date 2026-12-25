// "Scan a machine": a photo of what is standing there, and a workout for it. The AI service only names the
// machine; the exercises, sets and reps come from the catalogue (lib/machine-workout.ts). Typing the
// machine's name does the same without a photo and without any AI.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t, tn, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { uid } from '../lib/format.ts'
import { exLine } from '../lib/history.ts'
import { SURE_ENOUGH, LENGTHS, proposeWorkout, slotFor, typedMachine } from '../lib/machine-workout.ts'
import { usePhotoTools, scanMachine, photoErrorText, srcOf, MACHINE_EDGE } from '../lib/photo-tools.js'
import { startOrPreview } from '../components/StartSheets.jsx'
import PhotoPick, { PhotoOff } from '../components/PhotoPick.jsx'
import { Thumb } from '../components/Media.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Segmented, Switch, TextField } from '../components/ui.jsx'
import '../extras.css'

const MAX_PHOTOS = 3
const AIMS = () => [{ value: 'strength', label: t('Strength') }, { value: 'muscle', label: t('Muscle') }, { value: 'endurance', label: t('Endurance') }]

export default function ScanMachine() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const tools = usePhotoTools()
  const [photos, setPhotos] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [items, setItems] = useState(null)       // what was recognised or typed; null before that
  const [name, setName] = useState('')
  const [aim, setAim] = useState('muscle')
  const [size, setSize] = useState(5)
  const [extras, setExtras] = useState(true)
  const [gone, setGone] = useState([])

  const look = async () => {
    setBusy(true); setError(null)
    try { const r = await scanMachine(photos); setItems(r.items || []); setGone([]) } catch (e) { setError(photoErrorText(e)) } finally { setBusy(false) }
  }
  const type = () => {
    const it = typedMachine(S, name)
    setItems(it ? [it] : []); setGone([]); setError(null)
  }
  const picks = useMemo(() => (items?.length ? proposeWorkout(S, items, { size, extras }) : []), [S.customEx, S.equipProfiles, items, size, extras]) // eslint-disable-line react-hooks/exhaustive-deps
  const kept = picks.filter(p => !gone.includes(p.ex.id)).map(p => ({ ...p, slot: slotFor(S, p.ex, aim) }))
  const save = start => {
    const r = { id: uid(), name: items.map(i => i.name).slice(0, 2).join(' + ').slice(0, 60), emoji: 'machine', ex: kept.map(p => p.slot) }
    update(s => { s.routines.push(r) })
    if (start) startOrPreview([r.id])
    else nav('/plan/r/' + r.id)
  }
  const unsure = items?.some(i => i.sure < SURE_ENOUGH)

  return <div className="narrow">
    <div className="hdr"><button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={t('Home')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Scan a machine')}</h1>
        <div className="sub">{t('Show me the machine, get a workout for it.')}</div></div></div>

    <section className="card tools-card" aria-labelledby="sm-photo">
      <h2 id="sm-photo" className="tools-h"><Icon name="camera" />{t('What is standing there?')}</h2>
      {!tools.scan ? <PhotoOff tools={tools} /> : <>
        {photos.length > 0 && <div className="sm-photos">{photos.map((p, i) => <div key={i} className="sm-photo"><img src={srcOf(p)} alt={t('Photo {0}', i + 1)} />
          <button className="iconbtn" aria-label={t('Remove photo {0}', i + 1)} disabled={busy} onClick={() => setPhotos(photos.filter((_, j) => j !== i))}><Icon name="xmark" /></button></div>)}</div>}
        {photos.length < MAX_PHOTOS && <PhotoPick edge={MACHINE_EDGE} disabled={busy} onPhoto={p => { setPhotos(x => [...x, p]); setError(null) }} />}
        {photos.length > 0 ? <>
          <p className="small dim">{t('Photos go through your server to {0} and are not kept here. Try not to have other people in them.', tools.scan.name)}</p>
          <Button variant="primary" icon="sparkles" disabled={busy} onClick={look}>{busy ? t('Having a look…') : t('Send and find a workout')}</Button>
        </> : <p className="small muted extras-first">{t('Up to three photos, one per machine if you want to use several.')}</p>}
      </>}
      {error && <p className="small photo-err" role="alert">{error}</p>}
      <form className="sm-type" onSubmit={e => { e.preventDefault(); if (name.trim()) type() }}>
        <TextField value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder={t('Or type it, like leg press')} aria-label={t('Name of the machine')} />
        <Button type="submit" disabled={!name.trim()}>{t('Go')}</Button>
      </form>
    </section>

    {items && !items.length && <div className="card"><p className="muted" style={{ margin: 0 }} role="status">{t('No gym equipment found. Step back so the whole machine is in the photo, or type its name.')}</p></div>}
    {items?.length > 0 && !picks.length && <div className="card"><p className="muted" style={{ margin: 0 }} role="status">{t('Looks like: {0}. The library has no exercise for it, so try typing another name for it.', items.map(i => i.name).join(', '))}</p></div>}
    {picks.length > 0 && <section className="card tools-card" aria-labelledby="sm-plan">
      <h2 id="sm-plan" className="tools-h"><Icon name="dumbbell" />{items.map(i => i.name).join(' + ')}</h2>
      {unsure && <p className="small muted" data-unsure>{t('Not completely sure about this one. If the name is wrong, type the right one above.')}</p>}
      <Segmented value={aim} onChange={setAim} options={AIMS()} />
      <div className="extras-gap"><Segmented value={String(size)} onChange={v => setSize(Number(v))} options={LENGTHS.map(n => ({ value: String(n), label: tn('{0} exercise', '{0} exercises', n) }))} /></div>
      <div className="extras-switch"><span className="small">{t('Fill up with other exercises when the machine does only one thing')}</span>
        <Switch checked={extras} onChange={setExtras} aria-label={t('Fill up with other exercises when the machine does only one thing')} /></div>
      <div className="list extras-list">{kept.map(p => <div key={p.ex.id} className="item">
        <Thumb ex={p.ex} />
        <div className="grow"><div className={'tt ' + exerciseNameClass(p.ex)}>{exerciseNameFor(p.ex)}</div>
          <div className="ss">{exLine(p.slot, S.unit)}{p.from === 'extra' ? ' · ' + t('without the machine') : ''}</div></div>
        <button className="iconbtn" aria-label={t('Leave out {0}', exerciseNameFor(p.ex))} onClick={() => setGone([...gone, p.ex.id])}><Icon name="xmark" /></button>
      </div>)}</div>
      <p className="small dim">{t('Start light and find a weight that leaves two or three reps in the tank. From then on the app raises it for you.')}</p>
      <div className="photo-pick"><Button variant="primary" icon="play" disabled={!kept.length} onClick={() => save(true)}>{t('Save and start')}</Button>
        <Button icon="plus" disabled={!kept.length} onClick={() => save(false)}>{t('Save to my plan')}</Button></div>
    </section>}
  </div>
}
