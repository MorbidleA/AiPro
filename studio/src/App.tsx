import { useEffect, useState } from 'react'
import { redo, undo, useProject } from './model/store'
import { ProjectPage } from './ui/ProjectPage'
import { PlcPage } from './ui/PlcPage'
import { HmiPage } from './ui/HmiPage'
import { ScadaPage } from './ui/ScadaPage'
import { ExportDialog } from './ui/ExportDialog'
import { ImportDialog } from './ui/ImportDialog'
import { Toast } from './ui/common'
import { download } from './io/exports'

type Tab = 'project' | 'plc' | 'hmi' | 'scada'

export default function App() {
  const p = useProject()
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('aipro.tab') as Tab) || 'project')
  const [dlg, setDlg] = useState<'' | 'export' | 'import' | 'print'>('')

  useEffect(() => { localStorage.setItem('aipro.tab', tab) }, [tab])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); download(`${p.name}.aipro.json`, JSON.stringify(p, null, 2), 'application/json') }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [p])

  const tabs: { id: Tab; label: string; off?: boolean; sub?: string }[] = [
    { id: 'project', label: 'Proje' },
    { id: 'plc', label: 'PLC', off: !p.parts.plc, sub: p.plc.family === 'TM221' ? 'ME Basic' : 'Machine Expert' },
    { id: 'hmi', label: 'HMI', off: !p.parts.hmi, sub: p.hmi.family === 'VDB' ? 'Vijeo Basic' : 'Vijeo Designer' },
    { id: 'scada', label: 'Web SCADA', off: !p.parts.scada },
  ]

  return (
    <>
      <div className="topbar">
        <div className="brand">⚙ AiPro Studio <small>{p.name}</small></div>
        {tabs.map(t => (
          <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}{t.sub && <span className="muted" style={{ color: '#9fb3c8' }}>{t.sub}</span>}{t.off && <span className="off">kapalı</span>}
          </button>
        ))}
        <div className="sp" />
        <button className="act ghost" title="Geri al (Ctrl+Z)" onClick={undo}>↶</button>
        <button className="act ghost" title="Yinele (Ctrl+Y)" onClick={redo}>↷</button>
        <button className="act" onClick={() => setDlg('import')}>İçe Aktar</button>
        <button className="act" onClick={() => setDlg('print')}>Yazdır</button>
        <button className="act primary" onClick={() => setDlg('export')}>Dışa Aktar</button>
      </div>
      <div className="main">
        {tab === 'project' && <ProjectPage go={t => setTab(t)} />}
        {tab === 'plc' && <PlcPage />}
        {tab === 'hmi' && <HmiPage />}
        {tab === 'scada' && <ScadaPage />}
      </div>
      {(dlg === 'export' || dlg === 'print') && <ExportDialog mode={dlg} onClose={() => setDlg('')} />}
      {dlg === 'import' && <ImportDialog onClose={() => setDlg('')} />}
      <Toast />
    </>
  )
}
