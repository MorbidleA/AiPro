import { useRef, useState } from 'react'
import { replace, update } from '../model/store'
import { analyzeImport, type ImportOutcome } from '../io/imports'
import { Modal, Warnings, toast } from './common'

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [mode, setMode] = useState<'full' | 'template'>('full')
  const [res, setRes] = useState<ImportOutcome | null>(null)
  const [err, setErr] = useState('')
  const [over, setOver] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  const analyze = async (f: File, m = mode) => {
    setFile(f); setErr(''); setRes(null)
    try { setRes(await analyzeImport(f, m)) } catch (e) { setErr((e as Error).message) }
  }
  const apply = () => {
    if (!res) return
    if (res.replaceProject) replace(res.replaceProject)
    else update(res.apply)
    toast('İçe aktarıldı')
    onClose()
  }
  const isSmbp = file?.name.toLowerCase().endsWith('.smbp')
  return (
    <Modal title="İçe Aktar" onClose={onClose} foot={<><button onClick={onClose}>Vazgeç</button><button className="primary" disabled={!res} onClick={apply}>Uygula</button></>}>
      <div className={`drop ${over ? 'over' : ''}`} onClick={() => ref.current?.click()}
        onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) analyze(f) }}>
        {file ? <b>{file.name}</b> : 'Dosyayı buraya bırakın veya tıklayın'}
        <div className="muted" style={{ marginTop: 8 }}>.smbp (Machine Expert Basic) · PLCopen .xml (Machine Expert) · .csv (değişken / sembol listesi) · .aipro.json (proje)</div>
      </div>
      <input ref={ref} type="file" hidden accept=".smbp,.xml,.csv,.txt,.json,.vdz" onChange={e => { const f = e.target.files?.[0]; if (f) analyze(f); e.target.value = '' }} />
      {isSmbp && <div style={{ marginTop: 12 }}>
        <div className={`choice ${mode === 'full' ? 'on' : ''}`} onClick={() => { setMode('full'); analyze(file!, 'full') }}><input type="radio" readOnly checked={mode === 'full'} /><div><b>Projeyi al</b><span className="muted">Donanım, semboller ve tüm basamaklar Studio'ya gelir (PLC bölümü değişir). Dosya şablon olarak da saklanır.</span></div></div>
        <div className={`choice ${mode === 'template' ? 'on' : ''}`} onClick={() => { setMode('template'); analyze(file!, 'template') }}><input type="radio" readOnly checked={mode === 'template'} /><div><b>Sadece şablon olarak kullan</b><span className="muted">Mevcut program ve değişkenler kalır; dışa aktarımda bu dosyanın donanım yapılandırması kullanılır.</span></div></div>
      </div>}
      {err && <p className="pill err" style={{ display: 'block', padding: 8, marginTop: 10 }}>{err}</p>}
      {res && <p style={{ marginTop: 12 }}>✓ {res.message}</p>}
      {res && <Warnings items={res.warnings} />}
    </Modal>
  )
}
