import { update, useProject } from '../model/store'
import type { WidgetType } from '../model/types'
import { CanvasEditor } from './CanvasEditor'
import { NumInput } from './common'

const PALETTE: WidgetType[] = ['label', 'rect', 'lamp', 'button', 'toggle', 'value', 'input', 'bar', 'gauge', 'tank', 'motor', 'pump', 'valve', 'nav', 'trend', 'alarm']

export function ScadaPage() {
  const p = useProject()
  const s = p.scada
  const tags = p.plc.tags.filter(t => t.scada)
  return (
    <div className="page">
      <div className="subnav" style={{ alignItems: 'center', gap: 10, paddingBottom: 8, flexWrap: 'wrap' }}>
        <input value={s.title} onChange={e => update(d => { d.scada.title = e.target.value }, 'st')} style={{ fontWeight: 700, width: 160 }} title="Başlık" />
        <label className="chk muted">PLC <input value={s.plcHost} onChange={e => update(d => { d.scada.plcHost = e.target.value }, 'sh')} style={{ width: 120 }} /></label>
        <label className="chk muted">Port <NumInput value={s.plcPort} onChange={n => update(d => { d.scada.plcPort = n }, 'sp')} style={{ width: 70 }} /></label>
        <label className="chk muted">Unit <NumInput value={s.unitId} onChange={n => update(d => { d.scada.unitId = n }, 'su')} style={{ width: 60 }} /></label>
        <label className="chk muted">Tarama ms <NumInput value={s.pollMs} onChange={n => update(d => { d.scada.pollMs = n }, 'spm')} style={{ width: 70 }} /></label>
        <label className="chk muted">Web port <NumInput value={s.httpPort} onChange={n => update(d => { d.scada.httpPort = n }, 'shp')} style={{ width: 70 }} /></label>
        <label className="chk muted">32 bit sıra <select value={s.wordOrder} onChange={e => update(d => { d.scada.wordOrder = e.target.value as 'LowFirst' })}><option value="LowFirst">Düşük kelime önce (Schneider)</option><option value="HighFirst">Yüksek kelime önce</option></select></label>
        <label className="chk muted">Sayfa <NumInput value={s.width} onChange={n => update(d => { d.scada.width = n }, 'sw')} style={{ width: 70 }} />×<NumInput value={s.height} onChange={n => update(d => { d.scada.height = n }, 'shh')} style={{ width: 70 }} /></label>
        <label className="chk muted"><input type="checkbox" checked={s.simulate} onChange={e => update(d => { d.scada.simulate = e.target.checked })} />Hizmette simülasyon (PLC'siz test)</label>
      </div>
      <CanvasEditor kind="scada" screens={s.pages} access={d => d.scada.pages} width={s.width} height={s.height} tags={tags} palette={PALETTE} />
    </div>
  )
}
