import { useState } from 'react'
import { useProject } from '../model/store'
import { buildZip, download, openPrint, type ExportSel } from '../io/exports'
import { exportSmbp, symbolCsv } from '../plc/smbp'
import { exportPlcOpen } from '../plc/plcopen'
import { scadaConfig, hmiVariablesCsv } from '../io/exports'
import { fromBase64, patchVdz } from '../hmi/vdz'
import { Modal, Warnings, toast } from './common'

export function ExportDialog({ mode, onClose }: { mode: 'export' | 'print'; onClose: () => void }) {
  const p = useProject()
  const [sel, setSel] = useState<ExportSel>({ ...p.parts })
  const [warn, setWarn] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const none = !sel.plc && !sel.hmi && !sel.scada
  const presets: [string, ExportSel][] = [
    ['Hepsi', { plc: true, hmi: true, scada: true }], ['PLC + HMI', { plc: true, hmi: true, scada: false }],
    ['PLC + Web SCADA', { plc: true, hmi: false, scada: true }], ['Sadece PLC', { plc: true, hmi: false, scada: false }],
    ['Sadece HMI', { plc: false, hmi: true, scada: false }], ['Sadece Web SCADA', { plc: false, hmi: false, scada: true }],
  ]
  const go = async () => {
    if (mode === 'print') { openPrint(p, sel); onClose(); return }
    setBusy(true)
    try {
      const r = await buildZip(p, sel)
      download(`${p.name}.zip`, r.blob)
      setWarn(r.warnings)
      toast('ZIP indirildi')
      if (!r.warnings.length) onClose()
    } catch (e) { alert((e as Error).message) } finally { setBusy(false) }
  }
  const single = async (what: string) => {
    try {
      if (what === 'vdz' && p.hmi.vdzTemplate) {
        const r = await patchVdz(fromBase64(p.hmi.vdzTemplate), { ip: p.plc.ethernet.ip, port: 502, unitId: p.plc.ethernet.modbusUnitId })
        download(`${p.name}.vdz`, new Blob([r.data as BlobPart]))
        setWarn(r.changed ? [] : ['Şablonda Modbus TCP ekipmanı yok, IP yamalanmadı'])
      }
      if (what === 'smbp') { const r = exportSmbp(p.plc, p.name); download(`${p.name}.smbp`, '﻿' + r.xml, 'application/xml'); setWarn(r.warnings) }
      if (what === 'plcopen') download(`${p.name}_PLCopen.xml`, exportPlcOpen(p.plc, p.name), 'application/xml')
      if (what === 'sym') download('Sembol_listesi.csv', '﻿' + symbolCsv(p.plc.tags), 'text/csv')
      if (what === 'hmi') download('Degiskenler_VijeoDesigner.csv', hmiVariablesCsv(p), 'text/csv')
      if (what === 'scada') download('scada-config.json', JSON.stringify(scadaConfig(p), null, 2), 'application/json')
      if (what === 'json') download(`${p.name}.aipro.json`, JSON.stringify(p, null, 2), 'application/json')
    } catch (e) { alert((e as Error).message) }
  }
  return (
    <Modal title={mode === 'print' ? 'Yazdır / PDF' : 'Dışa Aktar'} onClose={onClose}
      foot={<><button onClick={onClose}>Kapat</button><button className="primary" disabled={none || busy} onClick={go}>{mode === 'print' ? 'Yazdır' : busy ? 'Hazırlanıyor…' : 'ZIP indir'}</button></>}>
      <div className="row" style={{ marginBottom: 10 }}>
        {presets.map(([l, s]) => <button key={l} className={JSON.stringify(s) === JSON.stringify(sel) ? 'primary' : ''} onClick={() => setSel(s)}>{l}</button>)}
      </div>
      {([['plc', 'PLC', p.plc.family === 'TM221' ? `.smbp (Machine Expert Basic) + sembol listesi + IL + G/Ç listesi` : `PLCopen XML (Machine Expert) + .st dosyaları + GVL + G/Ç listesi`],
        ['hmi', 'HMI', `${p.hmi.family === 'VDB' ? 'Vijeo Designer Basic' : 'Vijeo Designer'} ${p.hmi.vdzTemplate ? '.vdz (şablon, IP yamalı) + ' : ''}değişken CSV + ${p.hmi.screens.length} ekran (SVG + yerleşim tablosu)`],
        ['scada', 'Web SCADA', `scada-config.json · ${p.scada.pages.length} sayfa, ${p.plc.tags.filter(t => t.scada).length} tag`]] as const).map(([k, l, d]) => (
        <div key={k} className={`choice ${sel[k] ? 'on' : ''}`} onClick={() => setSel({ ...sel, [k]: !sel[k] })}>
          <input type="checkbox" readOnly checked={sel[k]} /><div><b>{l}</b><span className="muted">{d}</span></div>
        </div>))}
      {mode === 'export' && <>
        <div className="muted" style={{ margin: '12px 0 6px' }}>Tek dosya:</div>
        <div className="row">
          {p.plc.family === 'TM221' ? <button onClick={() => single('smbp')}>.smbp</button> : <button onClick={() => single('plcopen')}>PLCopen XML</button>}
          <button onClick={() => single('sym')}>Sembol CSV</button>
          {p.hmi.vdzTemplate && <button onClick={() => single('vdz')}>.vdz</button>}
          <button onClick={() => single('hmi')}>HMI değişken CSV</button>
          <button onClick={() => single('scada')}>scada-config.json</button>
          <button onClick={() => single('json')}>Proje (.aipro.json)</button>
        </div>
      </>}
      <Warnings items={warn} />
    </Modal>
  )
}
