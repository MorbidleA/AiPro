import { update, useProject } from '../model/store'
import { HMI_MODELS, findHmi } from '../model/catalog'
import type { WidgetType } from '../model/types'
import { CanvasEditor } from './CanvasEditor'
import { hmiAddress } from '../io/exports'
import { analyzeVdz } from '../io/imports'
import { useRef } from 'react'
import { toast } from './common'

const PALETTE: WidgetType[] = ['label', 'rect', 'lamp', 'button', 'toggle', 'value', 'input', 'bar', 'gauge', 'tank', 'motor', 'pump', 'valve', 'nav']

export function HmiPage() {
  const p = useProject()
  const m = findHmi(p.hmi.model)
  const W = m?.width ?? 800, H = m?.height ?? 480
  const hmiTags = p.plc.tags.filter(t => t.hmi)
  const fileRef = useRef<HTMLInputElement>(null)
  const loadVdz = async (f: File) => {
    try {
      const r = await analyzeVdz(f)
      update(r.apply)
      toast(r.message + (r.warnings.length ? ' · ' + r.warnings.join('; ') : ''))
    } catch (e) { toast(`.vdz okunamadı: ${(e as Error).message}`) }
  }
  const outside = p.hmi.screens.flatMap(s => s.widgets).filter(w => w.x + w.w > W || w.y + w.h > H).length
  return (
    <div className="page">
      <div className="subnav" style={{ alignItems: 'center', gap: 10, paddingBottom: 8 }}>
        <b>{p.hmi.family === 'VDB' ? 'Vijeo Designer Basic' : 'Vijeo Designer'}</b>
        <select value={p.hmi.model} onChange={e => update(d => { d.hmi.model = e.target.value })}>
          {HMI_MODELS.filter(x => x.family === p.hmi.family).map(x => <option key={x.ref} value={x.ref}>{x.ref} · {x.size} · {x.width}×{x.height}{x.ethernet ? '' : ' · Ethernet yok'}</option>)}
        </select>
        {!m?.ethernet && <span className="pill err">Bu model Ethernet'siz: PLC ile seri Modbus gerekir</span>}
        {outside > 0 && <span className="pill warn">{outside} nesne ekran dışına taşıyor</span>}
        <span className="muted">{hmiTags.length} HMI değişkeni · Ekipman: Modbus TCP {p.plc.ethernet.ip} / Unit {p.plc.ethernet.modbusUnitId}</span>
        {p.hmi.family === 'VDB' && <>
          {p.hmi.vdzTemplateName ? <span className="pill ok" title="Dışa aktarmada ekipman IP/Unit ID'si PLC ayarlarına göre yamalanır">✓ {p.hmi.vdzTemplateName}</span> : <span className="pill warn">.vdz şablonu yok</span>}
          <button onClick={() => fileRef.current?.click()}>Şablon .vdz yükle</button>
          {p.hmi.vdzTemplate && <button className="danger" onClick={() => update(d => { d.hmi.vdzTemplate = undefined; d.hmi.vdzTemplateName = undefined })}>Kaldır</button>}
          <input ref={fileRef} type="file" accept=".vdz" hidden onChange={e => { const f = e.target.files?.[0]; if (f) loadVdz(f); e.target.value = '' }} />
        </>}
        <span className="muted" title={hmiTags.map(t => `${t.name} = ${hmiAddress(t, p.plc)}`).join('\n')}>ⓘ adresler</span>
      </div>
      <CanvasEditor kind="hmi" screens={p.hmi.screens} access={d => d.hmi.screens} width={W} height={H} tags={hmiTags} palette={PALETTE} />
    </div>
  )
}
