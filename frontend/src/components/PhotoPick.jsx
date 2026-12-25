// "Take a photo" and "Choose a photo": two plain file inputs, so the phone's own camera and gallery
// do the work and it also works where a web page may not open the camera itself (no HTTPS).
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { preparePhoto } from '../lib/photo-tools.js'
import { Button } from './ui.jsx'

export default function PhotoPick({ edge, facing = 'environment', onPhoto, disabled }) {
  const cam = useRef(null), lib = useRef(null)
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)
  const pick = async ev => {
    const file = ev.target.files[0]
    ev.target.value = ''
    if (!file) return
    setBusy(true); setBad(false)
    try { onPhoto(await preparePhoto(file, edge)) } catch { setBad(true) } finally { setBusy(false) }
  }
  return <>
    <input ref={cam} type="file" accept="image/*" capture={facing} onChange={pick} hidden data-pick="camera" />
    <input ref={lib} type="file" accept="image/*" onChange={pick} hidden data-pick="library" />
    <div className="photo-pick">
      <Button variant="tinted" icon="camera" disabled={busy || disabled} onClick={() => cam.current.click()}>{t('Take a photo')}</Button>
      <Button icon="image" disabled={busy || disabled} onClick={() => lib.current.click()}>{t('Choose a photo')}</Button>
    </div>
    {bad && <p className="small photo-err" role="alert">{t('That photo could not be read. Try another one.')}</p>}
  </>
}

/** Why a photo feature is not there, and who can change that. `need` is the picture's own reason. */
export function PhotoOff({ tools, need }) {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  if (tools.state === 'loading') return <p className="small dim">{t('Checking what this server can do…')}</p>
  const why = tools.state === 'error' ? t('The server could not be reached. Try again in a moment.')
    : tools.why === 'phone' ? t('Photos need your own server. They do not work with an API key kept on the phone yet.')
      : !user ? t('Photos need an account and the AI Coach. Sign in first.')
        : need || t('Photos need the AI Coach. It is not set up on this server yet.')
  return <div className="photo-off">
    <p className="small muted">{why}</p>
    {user?.admin && tools.state !== 'error' && tools.why !== 'phone' && <Button size="sm" variant="tinted" icon="gear" onClick={() => nav('/admin')}>{t('Set it up in Admin')}</Button>}
  </div>
}
