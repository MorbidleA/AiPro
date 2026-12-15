import { update, useProject } from '../model/store'
import { HMI_MODELS, findHmi } from '../model/catalog'
import type { WidgetType } from '../model/types'
import { CanvasEditor } from './CanvasEditor'
import { hmiAddress } from '../io/exports'

const PALETTE: WidgetType[] = ['label', 'rect', 'lamp', 'button', 'toggle', 'value', 'input', 'bar', 'gauge', 'tank', 'motor', 'pump', 'valve', 'nav']

export function HmiPage() {
  const p = useProject()
  const m = findHmi(p.hmi.model)
  const W = m?.width ?? 800, H = m?.height ?? 480
  const hmiTags = p.plc.tags.filter(t => t.hmi)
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
        <span className="muted" title={hmiTags.map(t => `${t.name} = ${hmiAddress(t, p.plc)}`).join('\n')}>ⓘ adresler</span>
      </div>
      <CanvasEditor kind="hmi" screens={p.hmi.screens} access={d => d.hmi.screens} width={W} height={H} tags={hmiTags} palette={PALETTE} />
    </div>
  )
}
