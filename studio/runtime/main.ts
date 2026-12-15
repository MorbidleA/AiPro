// AiPro Web SCADA çalışma zamanı
import './style.css'
import { renderWidget } from '../src/shared/widgets'
import type { Screen, Widget } from '../src/model/types'

interface TagCfg { name: string; type: string; access: 'R' | 'RW'; comment: string }
interface Cfg { title: string; pollMs: number; width: number; height: number; pages: Screen[]; tags: TagCfg[]; simulate: boolean; editKey?: boolean }
interface Values { connected: boolean; simulate: boolean; time: string; error?: string; values: Record<string, number | boolean | null> }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const stage = $('stage')
let cfg: Cfg
let page = 0
let vals: Values['values'] = {}
let connected = false
const hist: Record<string, number[]> = {}
const alarmSince: Record<string, string> = {}
const cache = new Map<string, string>()
let editing = false
let editPages: Screen[] | null = null
let sel: string | null = null

const tagOf = (n?: string) => cfg.tags.find(t => t.name === n)
const pages = () => editPages ?? cfg.pages

async function api<T>(url: string, opts?: RequestInit): Promise<T> {
  const r = await fetch(url, opts)
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return r.json() as Promise<T>
}

async function write(tag: string, value: number | boolean) {
  const t = tagOf(tag)
  if (!t || t.access !== 'RW' || editing) return
  vals[tag] = value
  draw()
  try { await api('api/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag, value }) }) }
  catch (e) { status(`Yazma hatası: ${(e as Error).message}`, 'err') }
}

function askNumber(w: Widget, cur: unknown): Promise<number | null> {
  return new Promise(res => {
    const d = document.createElement('dialog')
    const min = w.props.min ?? -32768, max = w.props.max ?? 32767
    d.innerHTML = `<div>${w.tag} (${min} … ${max})</div><input type="number" step="any" value="${cur ?? 0}"><div class="b"><button value="c">Vazgeç</button><button value="ok">Yaz</button></div>`
    document.body.appendChild(d)
    const inp = d.querySelector('input')!
    const done = (v: number | null) => { d.close(); d.remove(); res(v) }
    d.querySelectorAll('button').forEach(b => b.onclick = () => {
      if (b.value !== 'ok') return done(null)
      const n = +inp.value
      if (isNaN(n) || n < min || n > max) { inp.style.outline = '2px solid red'; return }
      done(n)
    })
    inp.onkeydown = e => { if (e.key === 'Enter') (d.querySelector('button[value=ok]') as HTMLButtonElement).click() }
    d.showModal(); inp.select()
  })
}

function alarms() {
  const now = new Date().toLocaleTimeString('tr-TR')
  const list: { text: string; time: string; active: boolean }[] = []
  for (const t of cfg.tags) {
    if (t.type !== 'BOOL' || !(/^ALARM/i.test(t.name) || /alarm/i.test(t.comment))) continue
    if (vals[t.name]) { alarmSince[t.name] ??= now; list.push({ text: t.comment || t.name, time: alarmSince[t.name], active: true }) }
    else delete alarmSince[t.name]
  }
  return list
}

function bind(el: HTMLElement, w: Widget) {
  const t = tagOf(w.tag)
  const writable = t?.access === 'RW'
  if (w.type === 'nav') { el.classList.add('act'); el.onclick = () => { if (!editing) { const i = pages().findIndex(p => p.id === w.props.target); if (i >= 0) { page = i; build() } } }; return }
  if (!writable) { el.classList.add('ro'); return }
  el.classList.add('act')
  if (w.type === 'button') {
    const m = w.props.mode ?? 'momentary'
    el.onpointerdown = e => { if (editing) return; e.preventDefault(); el.setPointerCapture(e.pointerId); if (m === 'momentary' || m === 'set') write(w.tag!, true); else if (m === 'reset') write(w.tag!, false); else write(w.tag!, !vals[w.tag!]) }
    el.onpointerup = el.onpointercancel = () => { if (!editing && m === 'momentary') write(w.tag!, false) }
  } else if (w.type === 'toggle') el.onclick = () => { if (!editing) write(w.tag!, !vals[w.tag!]) }
  else if (w.type === 'input') el.onclick = async () => { if (editing) return; const n = await askNumber(w, vals[w.tag!]); if (n !== null) write(w.tag!, t!.type === 'REAL' ? n : Math.round(n)) }
}

function build() {
  const p = pages()[page] ?? pages()[0]
  $('pages').innerHTML = ''
  pages().forEach((s, i) => {
    const b = document.createElement('button')
    b.textContent = s.name
    b.className = i === page ? 'on' : ''
    b.onclick = () => { page = i; sel = null; build() }
    $('pages').appendChild(b)
  })
  stage.innerHTML = ''
  stage.style.width = cfg.width + 'px'
  stage.style.height = cfg.height + 'px'
  stage.style.background = p?.bg ?? '#eef1f5'
  cache.clear()
  for (const w of p?.widgets ?? []) {
    const el = document.createElement('div')
    el.className = 'w'
    el.dataset.id = w.id
    Object.assign(el.style, { left: w.x + 'px', top: w.y + 'px', width: w.w + 'px', height: w.h + 'px' })
    el.innerHTML = '<div class="c"></div><div class="rs"></div>'
    if (editing) bindEdit(el, w); else bind(el, w)
    if (w.id === sel) el.classList.add('sel')
    stage.appendChild(el)
  }
  fit()
  draw()
}

function draw() {
  const p = pages()[page]
  if (!p) return
  const al = alarms()
  for (const w of p.widgets) {
    const el = stage.querySelector<HTMLElement>(`[data-id="${w.id}"] .c`)
    if (!el) continue
    const v = w.tag ? vals[w.tag] ?? undefined : undefined
    const html = renderWidget(w, v === null ? undefined : v, { history: w.tag ? hist[w.tag] : undefined, alarms: al, design: editing })
    if (cache.get(w.id) !== html) { el.innerHTML = html; cache.set(w.id, html) }
  }
  stage.classList.toggle('stale', !connected && !editing)
}

function status(text: string, cls: string) { const s = $('status'); s.textContent = text; s.className = 'st ' + cls }

async function poll() {
  try {
    const r = await api<Values>('api/values')
    vals = { ...vals, ...r.values }
    connected = r.connected
    for (const [k, v] of Object.entries(r.values)) if (typeof v === 'number') (hist[k] ??= []).push(v), hist[k].length > 120 && hist[k].shift()
    status(r.simulate ? 'SİMÜLASYON' : r.connected ? `Bağlı · ${new Date(r.time).toLocaleTimeString('tr-TR')}` : `PLC bağlantısı yok${r.error ? ': ' + r.error : ''}`, r.simulate ? 'sim' : r.connected ? 'ok' : 'err')
  } catch { connected = false; status('Hizmete ulaşılamıyor', 'err') }
  if (!editing) draw()
  setTimeout(poll, cfg?.pollMs ?? 1000)
}

function fit() {
  const wrap = $('wrap')
  const on = ($('fit') as HTMLInputElement).checked && !editing
  const s = on ? Math.min((wrap.clientWidth - 20) / cfg.width, (wrap.clientHeight - 20) / cfg.height) : 1
  stage.style.transform = `scale(${s})`
  stage.style.marginRight = `${cfg.width * (s - 1)}px`
  stage.style.marginBottom = `${cfg.height * (s - 1)}px`
  stage.dataset.scale = String(s)
}

// ---------- Düzenleme (sürükle-bırak) ----------
function bindEdit(el: HTMLElement, w: Widget) {
  const rs = el.querySelector<HTMLElement>('.rs')!
  const start = (e: PointerEvent, mode: 'move' | 'size') => {
    e.stopPropagation(); e.preventDefault()
    sel = w.id
    stage.querySelectorAll('.w').forEach(x => x.classList.toggle('sel', (x as HTMLElement).dataset.id === w.id))
    const sx = e.clientX, sy = e.clientY, o = { ...w }
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - sx) / 5) * 5, dy = Math.round((ev.clientY - sy) / 5) * 5
      if (mode === 'move') { w.x = Math.max(0, o.x + dx); w.y = Math.max(0, o.y + dy) } else { w.w = Math.max(20, o.w + dx); w.h = Math.max(16, o.h + dy) }
      Object.assign(el.style, { left: w.x + 'px', top: w.y + 'px', width: w.w + 'px', height: w.h + 'px' })
      if (mode === 'size') { cache.delete(w.id); draw() }
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  el.onpointerdown = e => start(e, 'move')
  rs.onpointerdown = e => start(e, 'size')
}

function setEditing(on: boolean) {
  editing = on
  document.body.classList.toggle('editing', on)
  $('edit').hidden = on
  $('save').hidden = !on
  $('cancel').hidden = !on
  editPages = on ? structuredClone(cfg.pages) : null
  sel = null
  build()
}

window.addEventListener('keydown', e => {
  if (!editing || !sel) return
  const w = pages()[page].widgets.find(x => x.id === sel)
  if (!w) return
  const s = e.shiftKey ? 10 : 1
  if (e.key === 'ArrowLeft') w.x -= s; else if (e.key === 'ArrowRight') w.x += s; else if (e.key === 'ArrowUp') w.y -= s; else if (e.key === 'ArrowDown') w.y += s; else return
  e.preventDefault(); build()
})

$('edit').onclick = () => setEditing(true)
$('cancel').onclick = () => setEditing(false)
$('save').onclick = async () => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (cfg.editKey) { const k = prompt('Düzenleme şifresi'); if (k === null) return; headers['X-Edit-Key'] = k }
  try {
    await api('api/pages', { method: 'PUT', headers, body: JSON.stringify(editPages) })
    cfg.pages = editPages!
    setEditing(false)
  } catch (e) { alert('Kaydedilemedi: ' + (e as Error).message) }
}
$('fit').onchange = fit
window.addEventListener('resize', fit)

async function main() {
  cfg = await api<Cfg>('api/config')
  document.title = cfg.title
  $('title').textContent = cfg.title
  build()
  poll()
}
main().catch(e => { status('Yapılandırma okunamadı: ' + e.message, 'err') })
