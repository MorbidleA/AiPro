import { useState } from 'react'
import { replace, update, useProject } from '../model/store'
import { demoProject, newPou, newScreen } from '../model/defaults'
import { HMI_MODELS } from '../model/catalog'
import type { HmiFamily, PlcFamily, Project } from '../model/types'
import { convertPlc } from '../plc/convert'
import { Modal, Warnings, toast } from './common'

export function ProjectPage({ go }: { go: (t: 'plc' | 'hmi' | 'scada') => void }) {
  const p = useProject()
  const [wizard, setWizard] = useState(false)
  const [convWarn, setConvWarn] = useState<string[]>([])

  const switchFamily = (to: PlcFamily) => {
    if (to === p.plc.family) return
    if (!confirm(`PLC ailesi ${p.plc.family} -> ${to} değiştirilecek. Donanım eşdeğeri seçilir, adresler ve program dönüştürülür. Devam?`)) return
    const r = convertPlc(p.plc, to)
    update(d => { d.plc = r.plc })
    setConvWarn(r.warnings)
  }
  const switchHmi = (f: HmiFamily) => update(d => { d.hmi.family = f; d.hmi.model = HMI_MODELS.find(m => m.family === f)!.ref })

  return (
    <div className="page"><div className="scroll">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Proje Bilgileri</h3>
          <button onClick={() => setWizard(true)}>+ Yeni Proje</button>
        </div>
        <div className="grid2" style={{ marginTop: 10 }}>
          <label className="f">Proje adı<input value={p.name} onChange={e => update(d => { d.name = e.target.value }, 'pname')} /></label>
          <label className="f">Hazırlayan<input value={p.author} onChange={e => update(d => { d.author = e.target.value }, 'pauthor')} /></label>
        </div>
        <label className="f">Açıklama<textarea rows={2} value={p.description} onChange={e => update(d => { d.description = e.target.value }, 'pdesc')} /></label>
      </div>

      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <label className="chk"><input type="checkbox" checked={p.parts.plc} onChange={e => update(d => { d.parts.plc = e.target.checked })} /><h3 style={{ margin: 0 }}>PLC</h3></label>
            <button onClick={() => go('plc')}>Aç →</button>
          </div>
          <div className="row" style={{ margin: '10px 0' }}>
            <button className={p.plc.family === 'TM221' ? 'primary' : ''} onClick={() => switchFamily('TM221')}>TM221 · Machine Expert Basic</button>
            <button className={p.plc.family === 'TM241' ? 'primary' : ''} onClick={() => switchFamily('TM241')}>TM241 · Machine Expert</button>
          </div>
          <div className="muted">{p.plc.controller} + {p.plc.modules.length} modül · {p.plc.tags.length} değişken · {p.plc.pous.length} POU
            {p.plc.family === 'TM221' && <> · {p.plc.pous.reduce((a, x) => a + x.rungs.length, 0)} basamak</>}</div>
          <div className="muted" style={{ marginTop: 6 }}>Çıktı: {p.plc.family === 'TM221' ? '.smbp (ME Basic proje dosyası)' : 'PLCopen XML (ME: Proje > PLCopenXML içe aktar)'}
            {p.plc.smbpTemplateName && <> · şablon: <span className="pill ok">{p.plc.smbpTemplateName}</span></>}</div>
        </div>
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <label className="chk"><input type="checkbox" checked={p.parts.hmi} onChange={e => update(d => { d.parts.hmi = e.target.checked })} /><h3 style={{ margin: 0 }}>HMI Ekran</h3></label>
            <button onClick={() => go('hmi')}>Aç →</button>
          </div>
          <div className="row" style={{ margin: '10px 0' }}>
            <button className={p.hmi.family === 'VDB' ? 'primary' : ''} onClick={() => switchHmi('VDB')}>Vijeo Designer Basic</button>
            <button className={p.hmi.family === 'VD' ? 'primary' : ''} onClick={() => switchHmi('VD')}>Vijeo Designer</button>
          </div>
          <div className="muted">{p.hmi.model} · {p.hmi.screens.length} ekran · {p.plc.tags.filter(t => t.hmi).length} HMI değişkeni</div>
          <div className="muted" style={{ marginTop: 6 }}>Çıktı: değişken CSV + ekran çizimleri (SVG) + yerleşim tablosu</div>
        </div>
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <label className="chk"><input type="checkbox" checked={p.parts.scada} onChange={e => update(d => { d.parts.scada = e.target.checked })} /><h3 style={{ margin: 0 }}>Web SCADA</h3></label>
            <button onClick={() => go('scada')}>Aç →</button>
          </div>
          <div className="muted" style={{ margin: '10px 0' }}>Windows hizmeti Modbus TCP ile {p.scada.plcHost}:{p.scada.plcPort} okur, http://sunucu:{p.scada.httpPort} üzerinden yayınlar.</div>
          <div className="muted">{p.scada.pages.length} sayfa · {p.plc.tags.filter(t => t.scada).length} SCADA değişkeni</div>
          <div className="muted" style={{ marginTop: 6 }}>Çıktı: scada-config.json (hizmet bunu okur)</div>
        </div>
      </div>

      <div className="card">
        <h3>Nasıl çalışır?</h3>
        <ol className="muted" style={{ fontSize: 13, lineHeight: 1.7, margin: 0 }}>
          <li>Tüm bölümler <b>PLC &gt; Değişkenler</b> listesini paylaşır. Değişkene HMI / SCADA işareti koyunca ilgili tarafa aktarılır; Modbus adresi otomatik hesaplanır.</li>
          <li>Machine Expert Basic için en güvenli yol: ME Basic'te donanımı ayarlanmış boş bir proje kaydedip <b>İçe Aktar &gt; Şablon olarak</b> yüklemek. Dışa aktarım bu dosyayı yamalar.</li>
          <li><b>Dışa Aktar</b> penceresinde istediğiniz kombinasyonu seçin (sadece PLC, PLC + HMI, PLC + SCADA…). Aynı seçim <b>Yazdır</b> için de geçerlidir.</li>
          <li>Proje tarayıcıda otomatik kaydedilir. <span className="kbd">Ctrl+S</span> proje dosyasını (.aipro.json) indirir, <span className="kbd">Ctrl+Z</span> geri alır.</li>
        </ol>
      </div>
      <Warnings items={convWarn} />
      {wizard && <NewProjectWizard onClose={() => setWizard(false)} />}
    </div></div>
  )
}

function NewProjectWizard({ onClose }: { onClose: () => void }) {
  const [plc, setPlc] = useState<PlcFamily>('TM221')
  const [hmi, setHmi] = useState<HmiFamily>('VDB')
  const [name, setName] = useState('Yeni Proje')
  const [demo, setDemo] = useState(true)
  const [parts, setParts] = useState({ plc: true, hmi: true, scada: true })
  const create = () => {
    const p: Project = demoProject(plc, hmi)
    p.name = name
    p.parts = parts
    if (!demo) {
      p.plc.tags = []
      p.plc.pous = [newPou(plc, plc === 'TM221' ? 'Ana_Program' : 'PLC_PRG')]
      p.hmi.screens = [newScreen('Ana Ekran', 1)]
      p.scada.pages = [newScreen('Genel Bakış', 1, '#eef1f5')]
    }
    replace(p)
    toast('Yeni proje oluşturuldu')
    onClose()
  }
  return (
    <Modal title="Yeni Proje" onClose={onClose} foot={<><button onClick={onClose}>Vazgeç</button><button className="primary" onClick={create}>Oluştur</button></>}>
      <label className="f">Proje adı<input value={name} onChange={e => setName(e.target.value)} autoFocus /></label>
      <div className="muted" style={{ marginBottom: 6 }}>Bölümler</div>
      <div className="row" style={{ marginBottom: 12 }}>
        {(['plc', 'hmi', 'scada'] as const).map(k => <label key={k} className="chk"><input type="checkbox" checked={parts[k]} onChange={e => setParts({ ...parts, [k]: e.target.checked })} />{k === 'plc' ? 'PLC' : k === 'hmi' ? 'HMI' : 'Web SCADA'}</label>)}
      </div>
      <div className="choice-row">
        <div className={`choice ${plc === 'TM221' ? 'on' : ''}`} onClick={() => setPlc('TM221')}><input type="radio" readOnly checked={plc === 'TM221'} /><div><b>TM221 · Machine Expert Basic</b><span className="muted">Ladder / IL, .smbp çıktısı</span></div></div>
        <div className={`choice ${plc === 'TM241' ? 'on' : ''}`} onClick={() => setPlc('TM241')}><input type="radio" readOnly checked={plc === 'TM241'} /><div><b>TM241 · Machine Expert</b><span className="muted">IEC 61131-3 ST, PLCopen XML çıktısı</span></div></div>
        <div className={`choice ${hmi === 'VDB' ? 'on' : ''}`} onClick={() => setHmi('VDB')}><input type="radio" readOnly checked={hmi === 'VDB'} /><div><b>Vijeo Designer Basic</b><span className="muted">HMIGXU / GXO serisi</span></div></div>
        <div className={`choice ${hmi === 'VD' ? 'on' : ''}`} onClick={() => setHmi('VD')}><input type="radio" readOnly checked={hmi === 'VD'} /><div><b>Vijeo Designer</b><span className="muted">HMIST6 / STU / GTO serisi</span></div></div>
      </div>
      <label className="chk"><input type="checkbox" checked={demo} onChange={e => setDemo(e.target.checked)} />Örnek içerikle başla (motor start/stop, tank seviyesi)</label>
    </Modal>
  )
}
