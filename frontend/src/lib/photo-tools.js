// The phone's half of the photo features (api/coach/photos.js has the server's): a photo made small,
// what the server can do with one, and the two requests. A photo is held in memory for the screen
// it was taken on and nowhere else.
import { useEffect, useState } from 'react'
import { api } from './api.js'
import { coachVia } from './coach-api.js'
import { useCoachGate } from './use-coach-gate.js'
import { decodeImage, encodeImage } from './media-ingest.js'
import { t } from './i18n.js'

export const BODY_EDGE = 1280
export const MACHINE_EDGE = 1024

const toBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] || '')
  r.onerror = () => reject(r.error)
  r.readAsDataURL(blob)
})
export const srcOf = p => `data:${p.mime};base64,${p.data}`

/** A picked file as { mime, data }: turned upright, at most `edge` px, and drawn anew, so where and
 *  when it was taken (EXIF) does not travel with it. Throws when it is no picture. */
export async function preparePhoto(file, edge) {
  const pic = await decodeImage(file, file.type || 'image/jpeg')
  try {
    const { blob, mime } = await encodeImage(pic, edge, 0.85)
    return { mime, data: await toBase64(blob) }
  } finally { pic.close() }
}

/**
 * What the server offers: { state: 'loading' | 'ready' | 'none' | 'error', why, scan, picture }.
 * `why` for 'none': 'off' (no Coach set up, or not signed in) or 'phone' (a phone on its own key,
 * which has no server to do it).
 */
export function usePhotoTools() {
  const gate = useCoachGate()
  const [got, setGot] = useState(null)
  const server = gate.ok && coachVia() === 'server'
  useEffect(() => {
    if (!server) return
    let gone = false
    api('/api/coach/photos').then(r => { if (!gone) setGot({ state: 'ready', scan: r.scan || null, picture: r.picture || null }) })
      .catch(() => { if (!gone) setGot({ state: 'error', scan: null, picture: null }) })
    return () => { gone = true }
  }, [server])
  if (!gate.known) return { state: 'loading', scan: null, picture: null }
  if (!server) return { state: 'none', why: gate.ok ? 'phone' : 'off', scan: null, picture: null }
  return got || { state: 'loading', scan: null, picture: null }
}

// Longer than the server's own limits, so its answer is the one that is shown.
export const scanMachine = photos => api('/api/coach/scan-machine', { method: 'POST', timeout: 140000, body: JSON.stringify({ agreed: true, photos }) })
export const futurePicture = body => api('/api/coach/future-picture', { method: 'POST', timeout: 280000, body: JSON.stringify({ ...body, agreed: true, myself: true }) })

/** A refusal in plain words. */
export function photoErrorText(e) {
  switch (e?.code) {
    case 'cap': return t('That was the last AI request for today. Try again tomorrow.')
    case 'busy': return t('One photo at a time. The last one is still being worked on.')
    case 'declined': return t('The AI service would not work with this photo. A clear photo in normal sports clothes usually works.')
    case 'timeout': return t('That took too long. Try again in a moment.')
    case 'unsupported': return t('The AI service set up here cannot do this with a photo.')
    case 'age': return t('Pictures are for adults only.')
    case 'off': return t('The AI Coach is not set up on this server.')
    case 'invalid': return t('That photo could not be used. Try another one.')
    default: return e?.status ? t('The AI service had a problem. Try again in a moment.') : (e?.message || t('Something went wrong. Try again.'))
  }
}

/** The made picture with "AI illustration" written on it, so a saved copy still says what it is. */
export async function labelled(photo, text) {
  // Not fetch(data:…): the web image's Content-Security-Policy (web/Dockerfile connect-src) refuses it.
  const blob = new Blob([Uint8Array.from(atob(photo.data), c => c.charCodeAt(0))], { type: photo.mime })
  const pic = await decodeImage(blob, photo.mime)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = pic.width; canvas.height = pic.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(pic.source, 0, 0)
    const size = Math.max(14, Math.round(pic.width / 34)), pad = Math.round(size * 0.7)
    ctx.font = `600 ${size}px system-ui, sans-serif`
    const w = ctx.measureText(text).width
    ctx.fillStyle = 'rgba(0,0,0,.6)'
    ctx.fillRect(0, pic.height - size - pad * 2, w + pad * 2, size + pad * 2)
    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'top'
    ctx.fillText(text, pad, pic.height - size - pad)
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  } finally { pic.close(); canvas.width = canvas.height = 0 }
}
