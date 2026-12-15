// Sürükle-bırak ekran editörü: HMI ve Web SCADA sayfaları için ortak
import { useEffect, useMemo, useRef, useState } from 'react'
import { update } from '../model/store'
import { WIDGET_LABELS, newScreen, newWidget, uid } from '../model/defaults'
import type { Project, Screen, Tag, Widget, WidgetType } from '../model/types'
import { renderWidget, sampleValue } from '../shared/widgets'
import { NumInput, TagSelect } from './common'

const ICONS: Record<WidgetType, string> = {
  label: 'T', rect: '▭', lamp: '●', button: '⏺', toggle: '⇆', value: '123', input: '✎', bar: '▮', gauge: '◔',
  tank: '⛁', motor: 'M', valve: '⋈', pump: '⊳', nav: '›', trend: '〰', alarm: '⚠',
}

export interface CanvasEditorProps {
  screens: Screen[]
  access: (d: Project) => Screen[]
  width: number
  height: number
  tags: Tag[]
  palette: WidgetType[]
  kind: 'hmi' | 'scada'
}

const SNAP = 5
const snap = (v: number) => Math.round(v / SNAP) * SNAP

export function CanvasEditor({ screens, access, width, height, tags, palette, kind }: CanvasEditorProps) {
  const [cur, setCur] = useState(screens[0]?.id ?? '')
  const screen = screens.find(s => s.id === cur) ?? screens[0]
  const [sel, setSel] = useState<string[]>([])
  const [zoom, setZoom] = useState(1)
  const [grid, setGrid] = useState(true)
  const [sim, setSim] = useState(false)
  const [simVals, setSimVals] = useState<Record<string, unknown>>({})
  const [hist, setHist] = useState<Record<string, number[]>>({})
  const canvasRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ mode: 'move' | 'resize'; sx: number; sy: number; orig: Widget[] } | null>(null)
  const [, force] = useState(0)

  const mut = (fn: (s: Screen) => void, key = '') => update(d => { const s = access(d).find(x => x.id === screen.id); if (s) fn(s) }, key)
  const selected = screen?.widgets.filter(w => sel.includes(w.id)) ?? []
  const tagMap = useMemo(() => new Map(tags.map(t => [t.name, t])), [tags])

  // Simülasyon: salt okunur analog değerler dalgalanır
  useEffect(() => {
    if (!sim) return
    const iv = setInterval(() => {
      setSimVals(v => {
        const n = { ...v }
        for (const t of tags) if (t.access === 'R' && t.dataType !== 'BOOL') {
          const prev = typeof n[t.name] === 'number' ? n[t.name] as number : 50
          n[t.name] = Math.max(0, Math.min(100, prev + (Math.random() - 0.5) * 8))
        }
        setHist(h => { const o = { ...h }; for (const t of tags) if (typeof n[t.name] === 'number') o[t.name] = [...(o[t.name] ?? []), n[t.name] as number].slice(-60); return o })
        return n
      })
    }, 500)
    return () => clearInterval(iv)
  }, [sim, tags])

  // Klavye
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || !sel.length || sim) return
      const step = e.shiftKey ? 10 : 1
      const mv = (dx: number, dy: number) => { e.preventDefault(); mut(s => s.widgets.forEach(w => { if (sel.includes(w.id)) { w.x += dx; w.y += dy } }), 'kmove') }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); mut(s => { s.widgets = s.widgets.filter(w => !sel.includes(w.id)) }); setSel([]) }
      else if (e.key === 'ArrowLeft') mv(-step, 0)
      else if (e.key === 'ArrowRight') mv(step, 0)
      else if (e.key === 'ArrowUp') mv(0, -step)
      else if (e.key === 'ArrowDown') mv(0, step)
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        const ids: string[] = []
        mut(s => { s.widgets.filter(w => sel.includes(w.id)).forEach(w => { const c = { ...structuredClone(w), id: uid('w'), x: w.x + 20, y: w.y + 20 }; ids.push(c.id); s.widgets.push(c) }) })
        setSel(ids)
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  if (!screen) return <div className="scroll"><button onClick={() => update(d => { access(d).push(newScreen('Ekran 1', 1)) })}>+ Ekran ekle</button></div>

  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const type = e.dataTransfer.getData('text/widget') as WidgetType
    if (!type) return
    const { x, y } = toCanvas(e)
    const w = newWidget(type, snap(x - 20), snap(y - 10))
    if (type === 'nav') w.props.target = screens.find(s => s.id !== screen.id)?.id
    mut(s => { s.widgets.push(w) })
    setSel([w.id])
  }

  const startDrag = (e: React.PointerEvent, w: Widget, mode: 'move' | 'resize') => {
    e.stopPropagation()
    if (sim) return
    let ids = sel
    if (e.shiftKey) ids = sel.includes(w.id) ? sel.filter(x => x !== w.id) : [...sel, w.id]
    else if (!sel.includes(w.id)) ids = [w.id]
    setSel(ids)
    const p = toCanvas(e)
    drag.current = { mode, sx: p.x, sy: p.y, orig: screen.widgets.filter(x => ids.includes(x.id)).map(x => ({ ...x })) }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toCanvas(e)
    const dx = p.x - d.sx, dy = p.y - d.sy
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    mut(s => {
      for (const o of d.orig) {
        const w = s.widgets.find(x => x.id === o.id)
        if (!w) continue
        if (d.mode === 'move') { w.x = Math.max(0, Math.min(width - 10, snap(o.x + dx))); w.y = Math.max(0, Math.min(height - 10, snap(o.y + dy))) }
        else { w.w = Math.max(20, snap(o.w + dx)); w.h = Math.max(16, snap(o.h + dy)) }
      }
    }, 'drag')
  }
  const endDrag = () => { drag.current = null; force(x => x + 1) }

  const valueOf = (w: Widget) => {
    if (!w.tag) return undefined
    if (sim) return simVals[w.tag] ?? (tagMap.get(w.tag)?.dataType === 'BOOL' ? false : 0)
    return sampleValue(w)
  }
  const simClick = (w: Widget, down: boolean) => {
    if (!sim) return
    if (w.type === 'nav' && down && w.props.target) { setCur(w.props.target); setSel([]); return }
    if (!w.tag) return
    const t = tagMap.get(w.tag)
    if (w.type === 'button') {
      const m = w.props.mode ?? 'momentary'
      if (m === 'momentary') setSimVals(v => ({ ...v, [w.tag!]: down }))
      else if (!down) return
      else if (m === 'toggle') setSimVals(v => ({ ...v, [w.tag!]: !v[w.tag!] }))
      else setSimVals(v => ({ ...v, [w.tag!]: m === 'set' }))
      // set/reset kipindeki HMI komut bitlerini kısa süre sonra PLC gibi sıfırla
      if (m === 'set') setTimeout(() => setSimVals(v => ({ ...v, [w.tag!]: false })), 300)
    } else if (w.type === 'toggle' && down) setSimVals(v => ({ ...v, [w.tag!]: !v[w.tag!] }))
    else if (w.type === 'input' && down && t) {
      const n = prompt(`${t.name} değeri`, String(simVals[t.name] ?? 0))
      if (n !== null && n.trim() !== '' && !isNaN(+n)) setSimVals(v => ({ ...v, [t.name]: +n }))
    }
  }

  const one = selected.length === 1 ? selected[0] : null
  const setW = (fn: (w: Widget) => void, key: string) => mut(s => { const w = s.widgets.find(x => x.id === one!.id); if (w) fn(w) }, key + one!.id)
  const align = (how: 'l' | 't' | 'r' | 'b' | 'w' | 'h') => mut(s => {
    const ws = s.widgets.filter(w => sel.includes(w.id))
    const ref = ws[0]
    ws.forEach(w => {
      if (how === 'l') w.x = Math.min(...ws.map(q => q.x))
      if (how === 't') w.y = Math.min(...ws.map(q => q.y))
      if (how === 'r') w.x = Math.max(...ws.map(q => q.x + q.w)) - w.w
      if (how === 'b') w.y = Math.max(...ws.map(q => q.y + q.h)) - w.h
      if (how === 'w') w.w = ref.w
      if (how === 'h') w.h = ref.h
    })
  })

  return (
    <div className="page">
      <div className="screens">
        {screens.map(s => <span key={s.id} className={`sc ${s.id === screen.id ? 'on' : ''}`} onClick={() => { setCur(s.id); setSel([]) }}>{s.number}. {s.name}</span>)}
        <button onClick={() => { const s = newScreen(`Ekran ${screens.length + 1}`, Math.max(0, ...screens.map(x => x.number)) + 1, screen.bg); update(d => { access(d).push(s) }); setCur(s.id) }}>+ {kind === 'hmi' ? 'Ekran' : 'Sayfa'}</button>
        <button onClick={() => { const s = { ...structuredClone(screen), id: uid('s'), name: screen.name + ' kopya', number: Math.max(...screens.map(x => x.number)) + 1 }; s.widgets.forEach(w => { w.id = uid('w') }); update(d => { access(d).push(s) }); setCur(s.id) }}>Çoğalt</button>
        <div style={{ flex: 1 }} />
        <label className="chk"><input type="checkbox" checked={grid} onChange={e => setGrid(e.target.checked)} />Izgara</label>
        <select value={zoom} onChange={e => setZoom(+e.target.value)}>{[0.5, 0.75, 1, 1.25, 1.5].map(z => <option key={z} value={z}>%{z * 100}</option>)}</select>
        <button className={sim ? 'primary' : ''} onClick={() => { setSim(!sim); setSel([]) }}>{sim ? '■ Simülasyonu durdur' : '▶ Simülasyon'}</button>
      </div>
      <div className="editor">
        <div className="palette">
          <div className="muted" style={{ marginBottom: 6 }}>Sürükle → bırak</div>
          {palette.map(t => (
            <div key={t} className="pi" draggable onDragStart={e => e.dataTransfer.setData('text/widget', t)}
              onDoubleClick={() => { const w = newWidget(t, 20, 20); mut(s => { s.widgets.push(w) }); setSel([w.id]) }}>
              <span style={{ width: 22, textAlign: 'center', fontWeight: 700, color: 'var(--accent)' }}>{ICONS[t]}</span>{WIDGET_LABELS[t]}
            </div>))}
        </div>
        <div className="canvas-wrap" onPointerDown={() => !sim && setSel([])}>
          <div style={{ width: width * zoom, height: height * zoom }}>
            <div ref={canvasRef} className={`canvas ${grid && !sim ? 'grid' : ''}`} style={{ width, height, background: screen.bg, transform: `scale(${zoom})` }}
              onDragOver={e => e.preventDefault()} onDrop={onDrop} onPointerMove={onMove} onPointerUp={endDrag}>
              {screen.widgets.map(w => (
                <div key={w.id} className={`wdg ${sel.includes(w.id) ? 'sel' : ''}`} style={{ left: w.x, top: w.y, width: w.w, height: w.h, cursor: sim ? 'pointer' : undefined }}
                  onPointerDown={e => { if (sim) { e.stopPropagation(); simClick(w, true) } else startDrag(e, w, 'move') }}
                  onPointerUp={() => simClick(w, false)}>
                  <div style={{ pointerEvents: 'none' }} dangerouslySetInnerHTML={{ __html: renderWidget(w, valueOf(w), { design: !sim, history: w.tag ? hist[w.tag] : undefined }) }} />
                  {!sim && sel.includes(w.id) && w.tag && <span className="tagname">{w.tag}</span>}
                  {!sim && sel.length === 1 && sel[0] === w.id && <div className="rs" onPointerDown={e => startDrag(e, w, 'resize')} />}
                </div>))}
            </div>
          </div>
        </div>
        <div className="props">
          {one ? <WidgetProps w={one} tags={tags} screens={screens} setW={setW} onDelete={() => { mut(s => { s.widgets = s.widgets.filter(x => x.id !== one.id) }); setSel([]) }} />
            : selected.length > 1 ? <>
              <h4>{selected.length} nesne seçili</h4>
              <div className="row">
                <button onClick={() => align('l')}>⇤ Sol</button><button onClick={() => align('r')}>Sağ ⇥</button>
                <button onClick={() => align('t')}>⤒ Üst</button><button onClick={() => align('b')}>Alt ⤓</button>
                <button onClick={() => align('w')}>Aynı genişlik</button><button onClick={() => align('h')}>Aynı yükseklik</button>
                <button className="danger" onClick={() => { mut(s => { s.widgets = s.widgets.filter(w => !sel.includes(w.id)) }); setSel([]) }}>Sil</button>
              </div>
            </> : <>
              <h4>{kind === 'hmi' ? 'Ekran' : 'Sayfa'} ayarları</h4>
              <label className="f">Ad<input value={screen.name} onChange={e => mut(s => { s.name = e.target.value }, 'sn')} /></label>
              <label className="f">Numara<NumInput value={screen.number} onChange={n => mut(s => { s.number = n }, 'snum')} /></label>
              <label className="f">Arka plan<input type="color" value={screen.bg} onChange={e => mut(s => { s.bg = e.target.value }, 'sbg')} /></label>
              <button className="danger" disabled={screens.length < 2} onClick={() => { if (confirm(`${screen.name} silinsin mi?`)) { update(d => { const a = access(d); a.splice(a.findIndex(s => s.id === screen.id), 1) }); setCur(screens.find(s => s.id !== screen.id)!.id) } }}>Sil</button>
              <p className="muted" style={{ marginTop: 18, lineHeight: 1.6 }}>Paletten sürükleyin (çift tık = ekle). Shift+tık çoklu seçim, oklar ile taşı (Shift = 10px), <span className="kbd">Del</span> sil, <span className="kbd">Ctrl+D</span> çoğalt. Simülasyonda butonlar ve girişler çalışır.</p>
            </>}
        </div>
      </div>
    </div>
  )
}

function WidgetProps({ w, tags, screens, setW, onDelete }: { w: Widget; tags: Tag[]; screens: Screen[]; setW: (fn: (w: Widget) => void, k: string) => void; onDelete: () => void }) {
  const P = w.props
  const sp = <K extends keyof Widget['props']>(k: K, v: Widget['props'][K]) => setW(x => { x.props[k] = v }, 'p' + k)
  const boolOnly = ['lamp', 'button', 'toggle', 'motor', 'valve', 'pump'].includes(w.type)
  const numOnly = ['value', 'input', 'bar', 'gauge', 'tank', 'trend'].includes(w.type)
  const hasText = ['label', 'rect', 'lamp', 'button', 'nav', 'motor'].includes(w.type)
  const hasRange = ['bar', 'gauge', 'tank', 'trend', 'input'].includes(w.type)
  const color = (k: 'color' | 'onColor' | 'offColor' | 'bg', label: string) => <label className="f">{label}<input type="color" value={P[k] ?? '#000000'} onChange={e => sp(k, e.target.value)} /></label>
  return (
    <>
      <h4>{WIDGET_LABELS[w.type]}</h4>
      {w.type !== 'rect' && w.type !== 'nav' && w.type !== 'alarm' && (
        <label className="f">Değişken (tag)
          <TagSelect tags={tags} value={w.tag} onChange={v => setW(x => { x.tag = v }, 'tag')}
            filter={boolOnly ? t => t.dataType === 'BOOL' : numOnly ? t => t.dataType !== 'BOOL' : undefined} />
        </label>)}
      {hasText && <label className="f">Metin<input value={w.text ?? ''} onChange={e => setW(x => { x.text = e.target.value }, 'text')} /></label>}
      {w.type === 'button' && <label className="f">Buton davranışı<select value={P.mode ?? 'momentary'} onChange={e => sp('mode', e.target.value as Widget['props']['mode'])}>
        <option value="momentary">Anlık (basılıyken 1)</option><option value="toggle">Aç/Kapa (toggle)</option><option value="set">Set (1 yaz)</option><option value="reset">Reset (0 yaz)</option></select></label>}
      {w.type === 'nav' && <label className="f">Hedef ekran<select value={P.target ?? ''} onChange={e => sp('target', e.target.value)}><option value="">—</option>{screens.map(s => <option key={s.id} value={s.id}>{s.number}. {s.name}</option>)}</select></label>}
      {w.type === 'toggle' && <div className="grid2"><label className="f">Açık metni<input value={P.onText ?? ''} onChange={e => sp('onText', e.target.value)} /></label><label className="f">Kapalı metni<input value={P.offText ?? ''} onChange={e => sp('offText', e.target.value)} /></label></div>}
      {hasRange && <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="f">Min<NumInput value={P.min} onChange={n => sp('min', n)} /></label>
        <label className="f">Max<NumInput value={P.max} onChange={n => sp('max', n)} /></label></div>}
      {(numOnly || w.type === 'label') && w.type !== 'bar' && w.type !== 'trend' && <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <label className="f">Ondalık<NumInput value={P.decimals} min={0} max={4} onChange={n => sp('decimals', n)} /></label>
        <label className="f">Birim<input value={P.unit ?? ''} onChange={e => sp('unit', e.target.value)} /></label></div>}
      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {boolOnly && w.type !== 'button' && <>{color('onColor', 'Açık renk')}{color('offColor', 'Kapalı renk')}</>}
        {['button', 'value', 'input', 'rect', 'nav', 'bar'].includes(w.type) && color('bg', 'Zemin')}
        {['label', 'button', 'value', 'input', 'rect', 'nav', 'bar', 'gauge', 'tank', 'trend'].includes(w.type) && color('color', w.type === 'bar' || w.type === 'tank' || w.type === 'gauge' || w.type === 'trend' ? 'Dolgu' : 'Yazı')}
        {['label', 'button', 'value', 'input', 'nav'].includes(w.type) && <label className="f">Yazı boyutu<NumInput value={P.fontSize} onChange={n => sp('fontSize', n)} /></label>}
        {w.type === 'label' && <label className="f">Hizalama<select value={P.align ?? 'left'} onChange={e => sp('align', e.target.value as 'left')}><option value="left">Sol</option><option value="center">Orta</option><option value="right">Sağ</option></select></label>}
      </div>
      {w.type === 'alarm' && <p className="muted">Alarm listesi, SCADA tarafında BOOL olup adı ALARM ile başlayan veya açıklamasında "alarm" geçen değişkenleri gösterir.</p>}
      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 4 }}>
        <label className="f">X<NumInput value={w.x} onChange={n => setW(x => { x.x = n }, 'x')} /></label>
        <label className="f">Y<NumInput value={w.y} onChange={n => setW(x => { x.y = n }, 'y')} /></label>
        <label className="f">G<NumInput value={w.w} onChange={n => setW(x => { x.w = n }, 'w')} /></label>
        <label className="f">Y<NumInput value={w.h} onChange={n => setW(x => { x.h = n }, 'h')} /></label>
      </div>
      <button className="danger" onClick={onDelete}>Sil</button>
    </>)
}
