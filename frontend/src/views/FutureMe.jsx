// "Future me": what training could change and how long it would take (lib/body-projection.ts), and,
// where the server has an image key, a picture of it on the person's own photo.
//
// The numbers are worked out here and need no AI and no photo. The photo is asked for once per
// picture, with the AI service named right above the button. Neither photo is saved anywhere by the
// app; the made one can be saved to the phone, with "AI illustration" written on it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.ts'
import { lastBW } from '../lib/history.ts'
import { sexOf, ageOf } from '../lib/strength-level.js'
import { lengthUnitOf } from '../lib/measurements.js'
import { LB_PER_KG, CM_PER_IN } from '../lib/calculators.js'
import { project, middle, MIN_AGE } from '../lib/body-projection.ts'
import { usePhotoTools, futurePicture, photoErrorText, labelled, srcOf, BODY_EDGE } from '../lib/photo-tools.js'
import { saveImage } from '../lib/share-image.js'
import PhotoPick, { PhotoOff } from '../components/PhotoPick.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Check, Segmented, Stepper } from '../components/ui.jsx'
import '../extras.css'

const GOALS = () => [{ value: 'lose', label: t('Lose fat') }, { value: 'build', label: t('Build muscle') }, { value: 'both', label: t('Both') }]
const LEVELS = () => [{ value: 'beginner', label: t('New') }, { value: 'intermediate', label: t('1 to 3 years') }, { value: 'advanced', label: t('Longer') }]

export default function FutureMe() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const unit = S.unit === 'lb' ? 'lb' : 'kg'
  const per = unit === 'lb' ? LB_PER_KG : 1
  const lenUnit = lengthUnitOf(S)
  const perLen = lenUnit === 'in' ? CM_PER_IN : 1
  const show = kg => fmtNum(Math.abs(kg * per) >= 10 ? Math.round(kg * per) : Math.round(kg * per * 2) / 2)

  const [goal, setGoal] = useState('both')
  const [level, setLevel] = useState((S.workouts || []).length > 150 ? 'intermediate' : 'beginner')
  const [days, setDays] = useState(3)
  const [bw, setBw] = useState(null)
  const [target, setTarget] = useState(null)
  const [months, setMonths] = useState(6)
  const year = new Date().getFullYear()
  const age = ageOf(S), sex = sexOf(S)
  const heightCm = Number(S.heightCm) > 0 ? Number(S.heightCm) : null
  const weight = bw ?? (Number(lastBW(S)?.w) > 0 ? Number(lastBW(S).w) : 0)
  const wanted = target ?? (Number(S.targetW) > 0 ? Number(S.targetW) : 0)

  const p = useMemo(() => project({ sex, age, heightCm, weightKg: weight / per, goal, level, days, targetKg: wanted / per || null }),
    [sex, age, heightCm, weight, per, goal, level, days, wanted])
  const stage = p.ok ? p.stages.find(s => s.months === months) : null

  return <div className="narrow">
    <div className="hdr"><button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={t('Home')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Future me')}</h1>
        <div className="sub">{t('What training could change, and how long it takes.')}</div></div></div>

    <section className="card tools-card" aria-labelledby="fm-you">
      <h2 id="fm-you" className="tools-h"><Icon name="person" />{t('About you')}</h2>
      <Segmented value={sex || ''} onChange={v => update(s => { s.sex = v })} options={[{ value: 'female', label: t('Female') }, { value: 'male', label: t('Male') }]} />
      <div className="row cfgrow extras-gap">
        <Stepper label={t('Year of birth')} value={Number(S.birthYear) > 0 ? Number(S.birthYear) : null} nullable placeholder="–" min={1920} max={year - 10} step={1} decimal={false}
          onChange={v => update(s => { if (v > 0) s.birthYear = Math.round(v); else delete s.birthYear })} />
        <Stepper label={t('Height ({0})', lenUnit)} value={heightCm ? Math.round(heightCm / perLen * 10) / 10 : 0} step={lenUnit === 'in' ? 0.5 : 1}
          onChange={v => update(s => { if (v > 0) s.heightCm = Math.round(v * perLen * 10) / 10; else delete s.heightCm })} />
      </div>
      <div className="row cfgrow extras-gap">
        <Stepper label={t('Body weight ({0})', unit)} value={weight} step={0.5} onChange={setBw} />
        <Stepper label={t('Target ({0}), optional', unit)} value={wanted} step={0.5} onChange={setTarget} />
      </div>
    </section>

    <section className="card tools-card" aria-labelledby="fm-goal">
      <h2 id="fm-goal" className="tools-h"><Icon name="target" />{t('Your goal')}</h2>
      <Segmented value={goal} onChange={setGoal} options={GOALS()} />
      <div className="about-lbl extras-gap">{t('How long have you lifted?')}</div>
      <Segmented value={level} onChange={setLevel} options={LEVELS()} />
      <div className="row cfgrow extras-gap"><Stepper label={t('Training days a week')} value={days} min={1} max={7} step={1} decimal={false} onChange={setDays} /></div>
    </section>

    {!p.ok ? <div className="card"><p className="muted" style={{ margin: 0 }} data-refused={p.reason}>{
      p.reason === 'age' ? t('This page is for adults only. Everything else in the app is yours to use.')
        : p.reason === 'lean' ? t('You are already lean for your height, so losing weight is not something this page will plan. Building muscle is a great goal from here.')
          : t('Fill in your year of birth, height and weight, and your timeline shows up here.')}</p></div>
      : <>
        <section className="card tools-card" aria-labelledby="fm-time">
          <h2 id="fm-time" className="tools-h"><Icon name="calendar" />{t('Your timeline')}</h2>
          {p.weeksToTarget && <div className="tools-result"><div className="tools-big" data-weeks>{weeksText(p.weeksToTarget)}</div>
            <div className="small muted">{t('to reach about {0}', show(p.targetKg) + ' ' + unit)}</div></div>}
          {p.raised && <p className="small muted">{t('Your target was under a healthy weight for your height, so this plans to {0} instead.', show(p.targetKg) + ' ' + unit)}</p>}
          <Segmented value={String(months)} onChange={v => setMonths(Number(v))} options={p.stages.map(s => ({ value: String(s.months), label: t('{0} months', s.months) }))} />
          <div className="tiles tools-tiles extras-gap">
            <Tile label={t('Fat')} range={stage.fatKg} show={show} unit={unit} />
            <Tile label={t('Muscle')} range={stage.muscleKg} show={show} unit={unit} />
          </div>
          <div className="small muted">{t('Body weight then: {0} to {1} {2}', show(stage.weightKg[0]), show(stage.weightKg[1]), unit)}</div>
          <p className="small dim" style={{ margin: '10px 0 0' }}>{t('You will feel stronger within 2 to 4 weeks. Most people see a change themselves after 6 to 8.')}</p>
        </section>
        <Picture key={months} age={age} heightCm={heightCm} weightKg={weight / per} stage={stage} />
      </>}
    <p className="small dim tools-foot">{t('Estimates for healthy adults who train and eat well most weeks. Not medical advice. If you are pregnant, have a health condition or a hard time with food or body image, talk to a doctor first.')}</p>
  </div>
}

const weeksText = ([a, b]) => (a >= 26 || b >= 40
  ? t('{0} to {1} months', Math.max(1, Math.round(a / 4.35)), Math.round(b / 4.35)) : t('{0} to {1} weeks', a, b))

function Tile({ label, range: [slow, fast], show, unit }) {
  const sign = v => (v < 0 ? '−' : '+') + show(Math.abs(v))
  const flat = Math.abs(slow) < 0.25 && Math.abs(fast) < 0.25
  return <div className="tile"><div className="l">{label}</div>
    <div className="v v-sm">{flat ? t('About the same') : sign(slow) === sign(fast) ? sign(slow) + ' ' + unit : t('{0} to {1}', sign(slow), sign(fast)) + ' ' + unit}</div></div>
}

function Picture({ age, heightCm, weightKg, stage }) {
  const tools = usePhotoTools()
  const [photo, setPhoto] = useState(null)
  const [mine, setMine] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [made, setMade] = useState(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const toast = useUI(s => s.toast)
  const make = async () => {
    setBusy(true); setError(null)
    try {
      const r = await futurePicture({ photo, age, heightCm, weightKg, months: stage.months, ...middle(stage) })
      if (alive.current) setMade(r.image)
    } catch (e) { if (alive.current) setError(photoErrorText(e)) } finally { if (alive.current) setBusy(false) }
  }
  const save = async () => saveImage(await labelled(made, t('AI illustration')), 'future-me.png', t('Future me'), toast)
  const pickNew = p => { setPhoto(p); setMade(null); setError(null) }

  return <section className="card tools-card" aria-labelledby="fm-pic">
    <h2 id="fm-pic" className="tools-h"><Icon name="sparkles" />{t('See it on you')}</h2>
    {!tools.picture
      ? <PhotoOff tools={tools} need={tools.state === 'ready' ? t('A picture needs an OpenAI or Google Gemini key on this server. Your timeline works without one.') : null} />
      : <>
        {!photo && <p className="small muted extras-first">{t('Stand facing the camera in normal sports clothes, your whole body in the frame, in good light.')}</p>}
        {photo && <div className={'fm-pair' + (made ? ' two' : '')}>
          <figure><img src={srcOf(photo)} alt={t('Your photo')} /><figcaption>{t('Today')}</figcaption></figure>
          {made && <figure><img src={srcOf(made)} alt={t('AI illustration of you after {0} months', stage.months)} data-made />
            <figcaption>{t('{0} months', stage.months)} · {t('AI illustration')}</figcaption></figure>}
        </div>}
        {made ? <>
          <p className="small muted">{t('This is a drawing of one possibility, not a promise. Bodies change in their own way.')}</p>
          <div className="photo-pick"><Button variant="tinted" icon="download" onClick={save}>{t('Save picture')}</Button><Button icon="xmark" onClick={() => pickNew(null)}>{t('Start over')}</Button></div>
        </> : <>
          <PhotoPick edge={BODY_EDGE} facing="user" onPhoto={pickNew} disabled={busy} />
          {photo && <>
            <div className="fm-agree"><Check checked={mine} onChange={setMine} label={t('I am 18 or older and this is a photo of me.')} />
              <span className="small" onClick={() => setMine(!mine)}>{t('I am 18 or older and this is a photo of me.')}</span></div>
            <p className="small dim">{t('Your photo goes through your server to {0}, with how much fat and muscle to show. It handles both under its own privacy terms. Your server and this app do not keep the photo.', tools.picture.name)}</p>
            <Button variant="primary" icon="sparkles" disabled={!mine || busy || age < MIN_AGE} onClick={make}>{busy ? t('Making your picture…') : t('Send photo and make picture')}</Button>
            {busy && <p className="small dim" role="status">{t('This can take a minute or two. Stay on this page.')}</p>}
          </>}
        </>}
        {error && <p className="small photo-err" role="alert">{error}</p>}
      </>}
  </section>
}
