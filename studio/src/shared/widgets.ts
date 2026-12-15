// Ortak nesne çizici: Studio editörü, HMI önizleme ve Web SCADA çalışma zamanı aynı kodu kullanır.
// Bağımlılıksız saf fonksiyon -> SVG metni.
import type { Widget } from '../model/types'

export interface RenderCtx {
  history?: number[]
  alarms?: { text: string; time: string; active: boolean }[]
  pressed?: boolean
  design?: boolean
}

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'boolean' ? (v ? 1 : 0) : NaN).toFixed(d)
const on = (v: unknown) => v === true || (typeof v === 'number' && v !== 0)
const frac = (v: unknown, min = 0, max = 100) => {
  const n = typeof v === 'number' ? v : 0
  return Math.max(0, Math.min(1, (n - min) / ((max - min) || 1)))
}

export function renderWidget(w: Widget, value: unknown, ctx: RenderCtx = {}): string {
  const { w: W, h: H } = w
  const p = w.props
  const fs = p.fontSize ?? 16
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;overflow:visible">`
  let s = ''
  const font = `font-family="Segoe UI,Arial,sans-serif"`
  const txt = (x: number, y: number, t: string, size: number, color: string, anchor = 'middle', weight = 600) =>
    `<text x="${x}" y="${y}" ${font} font-size="${size}" fill="${color}" text-anchor="${anchor}" dominant-baseline="central" font-weight="${weight}">${esc(t)}</text>`
  switch (w.type) {
    case 'label': {
      const a = p.align ?? 'left'
      const x = a === 'left' ? 2 : a === 'right' ? W - 2 : W / 2
      const text = w.tag && value !== undefined ? `${w.text ?? ''}${typeof value === 'number' ? num(value, p.decimals ?? 0) : on(value) ? (p.onText ?? '1') : (p.offText ?? '0')}` : (w.text ?? '')
      s = txt(x, H / 2, text, fs, p.color ?? '#1f2933', a === 'left' ? 'start' : a === 'right' ? 'end' : 'middle', 600)
      break
    }
    case 'rect':
      s = `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="6" fill="${p.bg ?? '#fff'}" stroke="${p.color ?? '#7b8794'}" stroke-width="2"/>` + (w.text ? txt(10, 14, w.text, 13, p.color ?? '#52606d', 'start') : '')
      break
    case 'lamp': {
      const r = Math.min(W, H - (w.text ? 18 : 0)) / 2 - 3
      const c = on(value) ? (p.onColor ?? '#2ecc40') : (p.offColor ?? '#56606b')
      s = `<defs><radialGradient id="g${w.id}" cx="35%" cy="35%"><stop offset="0" stop-color="#fff" stop-opacity=".8"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${c}"/></radialGradient></defs>`
      s += `<circle cx="${W / 2}" cy="${r + 3}" r="${r}" fill="url(#g${w.id})" stroke="#333" stroke-width="2"/>`
      if (w.text) s += txt(W / 2, H - 8, w.text, 12, '#1f2933')
      break
    }
    case 'button': {
      const pressed = ctx.pressed || (p.mode === 'toggle' && on(value))
      s = `<rect x="2" y="${pressed ? 4 : 2}" width="${W - 4}" height="${H - 6}" rx="8" fill="${p.bg ?? '#2d6cdf'}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>`
      if (!pressed) s += `<rect x="2" y="${H - 8}" width="${W - 4}" height="6" rx="3" fill="rgba(0,0,0,.25)"/>`
      s += txt(W / 2, H / 2 + (pressed ? 2 : -1), w.text ?? '', fs, p.color ?? '#fff')
      break
    }
    case 'toggle': {
      const o = on(value)
      const r = H / 2 - 2
      s = `<rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="${r}" fill="${o ? (p.onColor ?? '#2ecc40') : (p.offColor ?? '#9aa5b1')}"/>`
      s += `<circle cx="${o ? W - r - 2 : r + 2}" cy="${H / 2}" r="${r - 3}" fill="#fff"/>`
      s += txt(o ? (W - 2 * r) / 2 + 2 : W / 2 + r, H / 2, o ? (p.onText ?? 'ON') : (p.offText ?? 'OFF'), Math.min(14, H / 3), '#fff')
      break
    }
    case 'value':
    case 'input': {
      const v = value === undefined ? '----' : num(value, p.decimals ?? 0)
      s = `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="4" fill="${p.bg ?? '#0b1d2a'}" stroke="${w.type === 'input' ? '#2d6cdf' : '#52606d'}" stroke-width="${w.type === 'input' ? 2 : 1}"/>`
      s += txt(W - 8 - (p.unit ? 6 + p.unit.length * fs * 0.45 : 0), H / 2, v, fs, p.color ?? '#5cf2a0', 'end', 700)
      if (p.unit) s += txt(W - 6, H / 2, p.unit, fs * 0.6, p.color ?? '#5cf2a0', 'end', 400)
      if (w.type === 'input') s += `<path d="M6 ${H - 6} l3 -9 l6 6 z" fill="#2d6cdf" opacity=".6"/>`
      break
    }
    case 'bar': {
      const f = frac(value, p.min, p.max)
      const horiz = W > H
      s = `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="${p.bg ?? '#e4e7eb'}" stroke="#7b8794"/>`
      s += horiz ? `<rect x="2" y="2" width="${(W - 4) * f}" height="${H - 4}" fill="${p.color ?? '#2d6cdf'}"/>`
        : `<rect x="2" y="${2 + (H - 4) * (1 - f)}" width="${W - 4}" height="${(H - 4) * f}" fill="${p.color ?? '#2d6cdf'}"/>`
      break
    }
    case 'gauge': {
      const f = frac(value, p.min, p.max)
      const cx = W / 2, cy = H * 0.72, r = Math.min(W / 2, H * 0.7) - 8
      const pt = (a: number, rr: number) => `${cx + rr * Math.cos(Math.PI * (1 - a))},${cy - rr * Math.sin(Math.PI * (1 - a))}`
      s = `<path d="M${pt(0, r)} A${r},${r} 0 0,1 ${pt(1, r)}" stroke="#d9dee4" stroke-width="12" fill="none"/>`
      if (f > 0.001) s += `<path d="M${pt(0, r)} A${r},${r} 0 0,1 ${pt(f, r)}" stroke="${p.color ?? '#2d6cdf'}" stroke-width="12" fill="none"/>`
      s += `<line x1="${cx}" y1="${cy}" x2="${pt(f, r - 14).split(',')[0]}" y2="${pt(f, r - 14).split(',')[1]}" stroke="#1f2933" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="5" fill="#1f2933"/>`
      s += txt(cx, H - 10, `${value === undefined ? '--' : num(value, p.decimals ?? 0)} ${p.unit ?? ''}`, 15, '#1f2933')
      s += txt(cx - r, cy + 12, String(p.min ?? 0), 10, '#7b8794') + txt(cx + r, cy + 12, String(p.max ?? 100), 10, '#7b8794')
      break
    }
    case 'tank': {
      const f = frac(value, p.min, p.max)
      const top = 14, bot = H - 6, ih = bot - top
      s = `<path d="M4 ${top} Q4 4 ${W / 2} 4 Q${W - 4} 4 ${W - 4} ${top} L${W - 4} ${bot} Q${W - 4} ${H - 2} ${W / 2} ${H - 2} Q4 ${H - 2} 4 ${bot} Z" fill="#e9eef3" stroke="#52606d" stroke-width="2"/>`
      s += `<clipPath id="c${w.id}"><rect x="6" y="${top}" width="${W - 12}" height="${ih}"/></clipPath>`
      s += `<rect x="6" y="${top + ih * (1 - f)}" width="${W - 12}" height="${ih * f}" fill="${p.color ?? '#3fa7f5'}" clip-path="url(#c${w.id})" opacity=".85"/>`
      s += txt(W / 2, H / 2, `${value === undefined ? '--' : num(value, p.decimals ?? 0)}${p.unit ?? ''}`, 16, '#102a43', 'middle', 700)
      break
    }
    case 'motor': {
      const c = on(value) ? (p.onColor ?? '#2ecc40') : (p.offColor ?? '#9aa5b1')
      const r = Math.min(W, H) / 2 - 8
      s = `<rect x="${W / 2 - r - 6}" y="${H / 2 - r / 2}" width="8" height="${r}" fill="#52606d"/><circle cx="${W / 2}" cy="${H / 2}" r="${r}" fill="${c}" stroke="#1f2933" stroke-width="3"/>`
      s += txt(W / 2, H / 2, 'M', r * 0.9, '#1f2933', 'middle', 800)
      if (w.text) s += txt(W / 2, H - 4, w.text, 11, '#1f2933')
      break
    }
    case 'pump': {
      const c = on(value) ? (p.onColor ?? '#2ecc40') : (p.offColor ?? '#9aa5b1')
      const r = Math.min(W, H) / 2 - 6
      s = `<circle cx="${W / 2}" cy="${H / 2}" r="${r}" fill="${c}" stroke="#1f2933" stroke-width="3"/>`
      s += `<path d="M${W / 2 - r * 0.5} ${H / 2 - r * 0.6} L${W / 2 + r * 0.75} ${H / 2} L${W / 2 - r * 0.5} ${H / 2 + r * 0.6} Z" fill="#fff" stroke="#1f2933" stroke-width="2"/>`
      break
    }
    case 'valve': {
      const c = on(value) ? (p.onColor ?? '#2ecc40') : (p.offColor ?? '#9aa5b1')
      const m = H * 0.6
      s = `<path d="M4 ${m - H * 0.3} L${W / 2} ${m} L4 ${m + H * 0.3} Z M${W - 4} ${m - H * 0.3} L${W / 2} ${m} L${W - 4} ${m + H * 0.3} Z" fill="${c}" stroke="#1f2933" stroke-width="2"/>`
      s += `<line x1="${W / 2}" y1="${m}" x2="${W / 2}" y2="8" stroke="#1f2933" stroke-width="3"/><rect x="${W / 2 - 14}" y="2" width="28" height="8" fill="#52606d"/>`
      break
    }
    case 'nav':
      s = `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="6" fill="${p.bg ?? '#3e4c59'}"/>` + txt(W / 2, H / 2, `${w.text ?? ''} ›`, fs, p.color ?? '#fff')
      break
    case 'trend': {
      const hist = ctx.history ?? []
      const min = p.min ?? 0, max = p.max ?? 100
      s = `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="#fff" stroke="#9aa5b1"/>`
      for (let i = 1; i < 4; i++) s += `<line x1="0" y1="${(H * i) / 4}" x2="${W}" y2="${(H * i) / 4}" stroke="#eef1f5"/>`
      s += txt(4, 8, String(max), 10, '#7b8794', 'start', 400) + txt(4, H - 8, String(min), 10, '#7b8794', 'start', 400)
      if (hist.length > 1) {
        const pts = hist.map((v, i) => `${(i / (hist.length - 1)) * (W - 4) + 2},${H - 2 - frac(v, min, max) * (H - 4)}`).join(' ')
        s += `<polyline points="${pts}" fill="none" stroke="${p.color ?? '#2d6cdf'}" stroke-width="2"/>`
      } else s += txt(W / 2, H / 2, ctx.design ? `Trend: ${w.tag ?? ''}` : 'veri bekleniyor…', 13, '#9aa5b1', 'middle', 400)
      break
    }
    case 'alarm': {
      const list = ctx.alarms ?? []
      s = `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="#fff" stroke="#9aa5b1"/><rect x="0.5" y="0.5" width="${W - 1}" height="22" fill="#3e4c59"/>`
      s += txt(8, 12, 'Zaman', 12, '#fff', 'start') + txt(110, 12, 'Alarm', 12, '#fff', 'start')
      const rows = Math.floor((H - 24) / 20)
      list.slice(0, rows).forEach((a, i) => {
        const y = 24 + i * 20
        s += `<rect x="1" y="${y}" width="${W - 2}" height="20" fill="${a.active ? '#ffe3e3' : '#f5f7fa'}"/>`
        s += txt(8, y + 10, a.time, 11, '#1f2933', 'start', 400) + txt(110, y + 10, a.text, 12, a.active ? '#c92a2a' : '#52606d', 'start')
      })
      if (!list.length) s += txt(W / 2, (H + 22) / 2, ctx.design ? 'Alarm listesi (SCADA)' : 'Aktif alarm yok', 12, '#9aa5b1', 'middle', 400)
      break
    }
  }
  return open + s + '</svg>'
}

/** Tasarım modunda gösterilecek örnek değer */
export function sampleValue(w: Widget): unknown {
  switch (w.type) {
    case 'lamp': case 'motor': case 'pump': case 'valve': case 'toggle': return true
    case 'bar': case 'gauge': case 'tank': return ((w.props.max ?? 100) - (w.props.min ?? 0)) * 0.6 + (w.props.min ?? 0)
    case 'value': case 'input': return 123.4
    default: return undefined
  }
}
