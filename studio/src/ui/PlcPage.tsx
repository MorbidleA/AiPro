import { useMemo, useRef, useState } from 'react'
import { update, useProject } from '../model/store'
import { CONTROLLERS, MAX_MODULES, MODULES, findController, findModule } from '../model/catalog'
import { addressConflicts, allocateAddress, buildIoList, checkAddress, modbusOf, modbusText } from '../model/addressing'
import { newPou, newRung, newTag, uid } from '../model/defaults'
import { DATA_TYPES, type DataType, type PlcProject, type Pou, type Project, type TimerBase, type TimerCfg, type TimerType } from '../model/types'
import { rungToSvg } from '../plc/il'
import { TEMPLATES, type Template } from '../plc/templates'
import { gvlText } from '../plc/plcopen'
import { readFileText } from '../io/imports'
import { TIMER_BASE_MS, importSmbp, usedCounters, usedTimers } from '../plc/smbp'
import { Modal, Warnings, toast } from './common'

type Sub = 'hw' | 'tags' | 'prog' | 'tpl'

export function PlcPage() {
  const p = useProject()
  const [sub, setSub] = useState<Sub>(() => (localStorage.getItem('aipro.plcsub') as Sub) || 'hw')
  const set = (s: Sub) => { setSub(s); localStorage.setItem('aipro.plcsub', s) }
  return (
    <div className="page">
      <div className="subnav">
        {([['hw', 'Donanım'], ['tags', `Değişkenler (${p.plc.tags.length})`], ['prog', 'Program'], ['tpl', 'Hazır Fonksiyonlar']] as [Sub, string][]).map(([k, l]) =>
          <button key={k} className={sub === k ? 'on' : ''} onClick={() => set(k)}>{l}</button>)}
        <div style={{ flex: 1 }} />
        <span className="pill" style={{ alignSelf: 'center' }}>{p.plc.family} · {p.plc.family === 'TM221' ? 'Machine Expert Basic' : 'Machine Expert'}</span>
      </div>
      {sub === 'hw' && <Hardware p={p} />}
      {sub === 'tags' && <Tags p={p} />}
      {sub === 'prog' && (p.plc.family === 'TM221' ? <LadderProgram p={p} /> : <StProgram p={p} />)}
      {sub === 'tpl' && <TemplatesView p={p} onDone={() => set('prog')} />}
    </div>
  )
}

// ---------------- Donanım ----------------
function Hardware({ p }: { p: Project }) {
  const plc = p.plc
  const ctrl = findController(plc.controller)
  const io = useMemo(() => buildIoList(plc), [plc])
  const [cat, setCat] = useState<string>('')
  const fileRef = useRef<HTMLInputElement>(null)
  const sym = new Map(plc.tags.map(t => [t.address.toUpperCase(), t]))
  const setSymbol = (address: string, kind: string, name: string) => update(d => {
    const t = d.plc.tags.find(t => t.address.toUpperCase() === address.toUpperCase())
    if (t) { if (name) t.name = name; else d.plc.tags = d.plc.tags.filter(x => x !== t) }
    else if (name) d.plc.tags.push(newTag(name, kind === 'AI' || kind === 'AQ' ? 'INT' : 'BOOL', address, '', { hmi: false, scada: false }))
  }, 'sym' + address)

  const loadTemplate = async (f: File) => {
    try {
      const text = await readFileText(f)
      const r = importSmbp(text)
      update(d => {
        d.plc.smbpTemplate = text; d.plc.smbpTemplateName = f.name
        d.plc.controller = r.plc.controller!; d.plc.modules = r.plc.modules!
        if (r.plc.ethernet?.ip) d.plc.ethernet = { ...d.plc.ethernet, ...r.plc.ethernet, modbusServer: d.plc.ethernet.modbusServer, modbusUnitId: d.plc.ethernet.modbusUnitId }
      })
      toast(`Şablon yüklendi: ${r.plc.controller} + ${r.plc.modules?.length} modül`)
    } catch (e) { alert((e as Error).message) }
  }

  return (
    <div className="scroll">
      <div className="card">
        <h3>Denetleyici</h3>
        <div className="row">
          <select value={plc.controller} onChange={e => update(d => { d.plc.controller = e.target.value })} style={{ minWidth: 260 }}>
            {CONTROLLERS.filter(c => c.family === plc.family).map(c => <option key={c.ref} value={c.ref}>{c.ref} — {c.di}DI/{c.dq}DQ{c.ai ? `/${c.ai}AI` : ''} {c.output}{c.ethernet ? ' · Ethernet' : ''}</option>)}
          </select>
          {ctrl?.note && <span className="pill warn">{ctrl.note}</span>}
          {!ctrl?.ethernet && <span className="pill err">Ethernet yok: HMI/SCADA Modbus TCP çalışmaz</span>}
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Raf ({plc.modules.length}/{MAX_MODULES} TM3 modül)</h3>
          <span className="muted">Aşağıdaki katalogdan ekleyin, sırayı ◀ ▶ ile değiştirin</span>
        </div>
        <div className="rack">
          <div className="mod cpu">
            <div className="head">{plc.controller}</div>
            <div className="body">{ctrl && <>{ctrl.di} DI · {ctrl.dq} DQ{ctrl.ai ? ` · ${ctrl.ai} AI` : ''}<br />{ctrl.output}<br />{ctrl.ethernet ? `IP ${plc.ethernet.ip}` : 'Seri port'}</>}</div>
          </div>
          {plc.modules.map((m, i) => {
            const md = findModule(m.ref)
            return (
              <div className="mod" key={m.id}>
                <button className="x" title="Kaldır" onClick={() => update(d => { d.plc.modules.splice(i, 1) })}>×</button>
                <div className="head" style={{ background: md?.kind.startsWith('A') || md?.kind === 'TI' ? '#2d6cdf' : md?.kind === 'DQ' ? '#c2410c' : undefined }}>{m.ref}</div>
                <div className="body">Slot {i + 1}<br />{md?.desc}</div>
                <div className="mv">
                  <button disabled={i === 0} onClick={() => update(d => { const [x] = d.plc.modules.splice(i, 1); d.plc.modules.splice(i - 1, 0, x) })}>◀</button>
                  <button disabled={i === plc.modules.length - 1} onClick={() => update(d => { const [x] = d.plc.modules.splice(i, 1); d.plc.modules.splice(i + 1, 0, x) })}>▶</button>
                </div>
              </div>)
          })}
          {plc.modules.length < MAX_MODULES * 2 && <div className="addmod">TM3 ekle ↓</div>}
        </div>
        <div className="row" style={{ margin: '12px 0 8px' }}>
          {['', 'DI', 'DQ', 'DM', 'AI', 'AQ', 'AM', 'TI'].map(k => <button key={k} className={cat === k ? 'primary' : ''} onClick={() => setCat(k)}>{k || 'Tümü'}</button>)}
        </div>
        <div className="catalog">
          {MODULES.filter(m => !cat || m.kind === cat).map(m => (
            <button key={m.ref} onClick={() => { if (plc.modules.length >= MAX_MODULES && !confirm('7 modülü aşmak için TM3 veri yolu genişletici gerekir. Eklensin mi?')) return; update(d => { d.plc.modules.push({ id: uid('m'), ref: m.ref }) }) }}>
              <b>+ {m.ref}</b><span>{m.desc}</span>
            </button>))}
        </div>
      </div>

      <div className="card">
        <h3>Ethernet / Modbus TCP</h3>
        <div className="grid2">
          <label className="f">IP adresi<input value={plc.ethernet.ip} onChange={e => update(d => { d.plc.ethernet.ip = e.target.value; d.scada.plcHost = e.target.value }, 'ip')} /></label>
          <label className="f">Alt ağ maskesi<input value={plc.ethernet.mask} onChange={e => update(d => { d.plc.ethernet.mask = e.target.value }, 'mask')} /></label>
          <label className="f">Ağ geçidi<input value={plc.ethernet.gateway} onChange={e => update(d => { d.plc.ethernet.gateway = e.target.value }, 'gw')} /></label>
          <label className="f">Modbus Unit ID<input type="number" value={plc.ethernet.modbusUnitId} onChange={e => update(d => { d.plc.ethernet.modbusUnitId = +e.target.value; d.scada.unitId = +e.target.value }, 'uid')} /></label>
        </div>
        <label className="chk"><input type="checkbox" checked={plc.ethernet.modbusServer} onChange={e => update(d => { d.plc.ethernet.modbusServer = e.target.checked })} />Modbus TCP sunucu etkin (HMI ve SCADA için gerekli)</label>
      </div>

      {plc.family === 'TM221' && (
        <div className="card">
          <h3>Machine Expert Basic şablonu (.smbp)</h3>
          <p className="muted" style={{ marginTop: 0 }}>ME Basic'te denetleyici ve modülleri seçilmiş boş bir proje kaydedip burada yükleyin. Dışa aktarma bu dosyanın donanım yapılandırmasını aynen korur, sadece programı ve sembolleri yazar. Şablon yoksa dosya sıfırdan üretilir (deneysel).</p>
          <div className="row">
            {plc.smbpTemplateName ? <span className="pill ok">✓ {plc.smbpTemplateName}</span> : <span className="pill warn">Şablon yok</span>}
            <button onClick={() => fileRef.current?.click()}>Şablon .smbp yükle</button>
            {plc.smbpTemplate && <button className="danger" onClick={() => update(d => { d.plc.smbpTemplate = undefined; d.plc.smbpTemplateName = undefined })}>Şablonu kaldır</button>}
            <input ref={fileRef} type="file" accept=".smbp,.xml" hidden onChange={e => { const f = e.target.files?.[0]; if (f) loadTemplate(f); e.target.value = '' }} />
          </div>
        </div>
      )}

      <div className="card">
        <h3>G/Ç Listesi ({io.length}) {plc.family === 'TM241' && <span className="pill warn">TM3 adresleri öneridir, ME atadıktan sonra kontrol edin</span>}</h3>
        <table className="tbl">
          <thead><tr><th>Adres</th><th>Tip</th><th>Modül</th><th>Kanal</th><th>Sembol (yazın)</th><th>Açıklama</th></tr></thead>
          <tbody>{io.map(x => {
            const t = sym.get(x.address.toUpperCase())
            return <tr key={x.address}><td><b>{x.address}</b></td><td>{x.kind}</td><td>{x.module}</td><td>{x.channel}</td>
              <td><input placeholder="—" value={t?.name ?? ''} onChange={e => setSymbol(x.address, x.kind, e.target.value.replace(/[^\w]/g, '_'))} /></td>
              <td><input value={t?.comment ?? ''} disabled={!t} onChange={e => update(d => { const tt = d.plc.tags.find(q => q.id === t!.id); if (tt) tt.comment = e.target.value }, 'c' + x.address)} /></td></tr>
          })}</tbody>
        </table>
      </div>
    </div>
  )
}

// ---------------- Değişkenler ----------------
function Tags({ p }: { p: Project }) {
  const plc = p.plc
  const [q, setQ] = useState('')
  const conflicts = useMemo(() => addressConflicts(plc.tags, plc.family), [plc.tags, plc.family])
  const names = new Map<string, number>()
  plc.tags.forEach(t => names.set(t.name.toUpperCase(), (names.get(t.name.toUpperCase()) ?? 0) + 1))
  const list = plc.tags.filter(t => !q || (t.name + t.address + t.comment).toLowerCase().includes(q.toLowerCase()))
  const add = () => update(d => { d.plc.tags.push(newTag(`TAG_${d.plc.tags.length + 1}`, 'BOOL', allocateAddress(d.plc.tags, d.plc.family, 'BOOL'))) })
  const setT = (id: string, fn: (t: PlcProject['tags'][0]) => void, key: string) => update(d => { const t = d.plc.tags.find(x => x.id === id); if (t) fn(t) }, key + id)
  return (
    <div className="scroll">
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="primary" onClick={add}>+ Değişken</button>
        <button onClick={() => update(d => { d.plc.tags.forEach(t => { if (!t.address) t.address = allocateAddress(d.plc.tags, d.plc.family, t.dataType) }) })}>Boş adreslere otomatik ata</button>
        <input placeholder="Ara…" value={q} onChange={e => setQ(e.target.value)} style={{ width: 200 }} />
        <span className="muted">Modbus sütunu HMI ve Web SCADA'nın kullanacağı adrestir. %I / %Q adresleri Modbus'tan okunmaz: HMI/SCADA için %M / %MW kullanın.</span>
      </div>
      <table className="tbl">
        <thead><tr><th style={{ width: 190 }}>Ad</th><th style={{ width: 90 }}>Tip</th><th style={{ width: 130 }}>Adres</th><th style={{ width: 110 }}>Modbus</th><th>HMI</th><th>SCADA</th><th style={{ width: 70 }}>Erişim</th><th>Açıklama</th><th /></tr></thead>
        <tbody>{list.map(t => {
          const aerr = checkAddress(t.address, plc.family, t.dataType) ?? conflicts.get(t.id)
          const nerr = !/^[A-Za-z_]\w*$/.test(t.name) ? 'Geçersiz ad' : (names.get(t.name.toUpperCase()) ?? 0) > 1 ? 'Aynı ad' : null
          const mb = modbusOf(t.address, plc.family, t.dataType)
          return (
            <tr key={t.id}>
              <td className={nerr ? 'err' : ''} title={nerr ?? ''}><input value={t.name} onChange={e => setT(t.id, x => { x.name = e.target.value.replace(/\s/g, '_') }, 'n')} /></td>
              <td><select value={t.dataType} onChange={e => setT(t.id, x => { x.dataType = e.target.value as DataType }, 'd')}>{DATA_TYPES.map(d => <option key={d}>{d}</option>)}</select></td>
              <td className={aerr ? 'err' : ''} title={aerr ?? ''}><div className="row" style={{ flexWrap: 'nowrap', gap: 2 }}>
                <input value={t.address} onChange={e => setT(t.id, x => { x.address = e.target.value.toUpperCase().replace(/\s/g, '') }, 'a')} />
                <button className="ghost" title="Otomatik adres" onClick={() => update(d => { const x = d.plc.tags.find(y => y.id === t.id)!; x.address = ''; x.address = allocateAddress(d.plc.tags, d.plc.family, x.dataType) })}>⟳</button></div></td>
              <td>{(t.hmi || t.scada) && !mb ? <span className="pill warn">Modbus yok</span> : <span className="muted">{modbusText(mb)}</span>}</td>
              <td><input type="checkbox" checked={t.hmi} onChange={e => setT(t.id, x => { x.hmi = e.target.checked }, 'h')} /></td>
              <td><input type="checkbox" checked={t.scada} onChange={e => setT(t.id, x => { x.scada = e.target.checked }, 's')} /></td>
              <td><select value={t.access} onChange={e => setT(t.id, x => { x.access = e.target.value as 'R' | 'RW' }, 'ac')}><option value="RW">R/W</option><option value="R">R</option></select></td>
              <td><input value={t.comment} onChange={e => setT(t.id, x => { x.comment = e.target.value }, 'c')} /></td>
              <td><button className="ghost danger" title="Sil" onClick={() => update(d => { d.plc.tags = d.plc.tags.filter(x => x.id !== t.id) })}>🗑</button></td>
            </tr>)
        })}</tbody>
      </table>
      {!plc.tags.length && <p className="muted">Henüz değişken yok. "+ Değişken" ile ekleyin veya İçe Aktar ile CSV / .smbp / PLCopen yükleyin.</p>}
    </div>
  )
}

// ---------------- POU listesi (ortak) ----------------
function PouList({ p, sel, setSel }: { p: Project; sel: string; setSel: (id: string) => void }) {
  return (
    <div className="side">
      <h4>{p.plc.family === 'TM221' ? 'POU (Master görev)' : 'POU'}</h4>
      {p.plc.pous.map(x => (
        <div key={x.id} className={`item ${x.id === sel ? 'on' : ''}`} onClick={() => setSel(x.id)}>
          <span>{x.name}</span><span className="muted">{p.plc.family === 'TM221' ? x.rungs.length : x.kind === 'PROGRAM' ? 'PRG' : x.kind === 'FUNCTION_BLOCK' ? 'FB' : 'FC'}</span>
        </div>))}
      <div style={{ padding: 10 }}>
        <button onClick={() => { const name = prompt('POU adı', p.plc.family === 'TM221' ? `POU_${p.plc.pous.length + 1}` : `PRG_${p.plc.pous.length + 1}`); if (!name) return; const np = newPou(p.plc.family, name.replace(/\W/g, '_')); update(d => { d.plc.pous.push(np) }); setSel(np.id) }}>+ POU</button>
      </div>
      {p.plc.family === 'TM241' && <><h4>GVL (değişkenlerden)</h4><div className="item" onClick={() => setSel('__gvl')} style={{ fontStyle: 'italic' }}>GVL <span className="muted">{p.plc.tags.length}</span></div></>}
    </div>)
}

function usePouSel(p: Project): [Pou | undefined, string, (id: string) => void] {
  const [sel, setSel] = useState(p.plc.pous[0]?.id ?? '')
  const pou = p.plc.pous.find(x => x.id === sel) ?? (sel === '__gvl' ? undefined : p.plc.pous[0])
  return [pou, sel === '__gvl' ? sel : pou?.id ?? '', setSel]
}

function PouHeader({ pou }: { pou: Pou }) {
  const setP = (fn: (x: Pou) => void, k: string) => update(d => { const x = d.plc.pous.find(q => q.id === pou.id); if (x) fn(x) }, k + pou.id)
  return (
    <div className="row" style={{ marginBottom: 12 }}>
      <input value={pou.name} onChange={e => setP(x => { x.name = e.target.value.replace(/\W/g, '_') }, 'pn')} style={{ fontWeight: 700, width: 200 }} />
      <input placeholder="Açıklama" value={pou.comment} onChange={e => setP(x => { x.comment = e.target.value }, 'pc')} style={{ flex: 1, minWidth: 200 }} />
      <button className="danger" onClick={() => { if (confirm(`${pou.name} silinsin mi?`)) update(d => { d.plc.pous = d.plc.pous.filter(q => q.id !== pou.id) }) }}>POU sil</button>
    </div>)
}

// ---------------- TM221 merdiven / IL ----------------
function LadderProgram({ p }: { p: Project }) {
  const [pou, , setSel] = usePouSel(p)
  const [selR, setSelR] = useState('')
  const tags = p.plc.tags
  const res = useMemo(() => {
    const byName = new Map(tags.map(t => [t.name.toUpperCase(), t]))
    const byAddr = new Map(tags.map(t => [t.address.toUpperCase(), t]))
    return (op: string) => { const t = byName.get(op.toUpperCase()) ?? byAddr.get(op.toUpperCase()); return t ? { name: t.name, address: t.address } : {} }
  }, [tags])
  const setRung = (rid: string, fn: (r: Pou['rungs'][0]) => void, key: string) => update(d => {
    const r = d.plc.pous.find(x => x.id === pou!.id)?.rungs.find(r => r.id === rid); if (r) fn(r)
  }, key + rid)
  const insertAt = (i: number) => update(d => { d.plc.pous.find(x => x.id === pou!.id)!.rungs.splice(i, 0, newRung('LD    \nST    ')) })
  return (
    <div className="split">
      <PouList p={p} sel={pou?.id ?? ''} setSel={setSel} />
      <div className="scroll">
        {!pou ? <p className="muted">POU ekleyin.</p> : <>
          <PouHeader pou={pou} />
          <TimerTable plc={p.plc} />
          <CounterTable plc={p.plc} />
          <datalist id="taglist">{tags.map(t => <option key={t.id} value={t.name}>{t.address}</option>)}</datalist>
          {pou.rungs.map((r, i) => {
            const svg = rungToSvg(r.il, res)
            return (
              <div key={r.id} className={`rung ${selR === r.id ? 'sel' : ''}`} onClick={() => setSelR(r.id)}>
                <div className="rhead">
                  <span className="no">{i + 1}</span>
                  <input placeholder="Basamak adı" value={r.name} onChange={e => setRung(r.id, x => { x.name = e.target.value }, 'rn')} style={{ width: 170, fontWeight: 600 }} />
                  <input placeholder="Açıklama" value={r.comment} onChange={e => setRung(r.id, x => { x.comment = e.target.value }, 'rc')} style={{ flex: 1 }} />
                  <button className="ghost" title="Yukarı" disabled={i === 0} onClick={() => update(d => { const rs = d.plc.pous.find(x => x.id === pou.id)!.rungs; [rs[i - 1], rs[i]] = [rs[i], rs[i - 1]] })}>▲</button>
                  <button className="ghost" title="Aşağı" disabled={i === pou.rungs.length - 1} onClick={() => update(d => { const rs = d.plc.pous.find(x => x.id === pou.id)!.rungs; [rs[i + 1], rs[i]] = [rs[i], rs[i + 1]] })}>▼</button>
                  <button className="ghost" title="Kopyala" onClick={() => update(d => { const rs = d.plc.pous.find(x => x.id === pou.id)!.rungs; rs.splice(i + 1, 0, { ...structuredClone(r), id: uid('r') }) })}>⧉</button>
                  <button className="ghost" title="Altına ekle" onClick={() => insertAt(i + 1)}>＋</button>
                  <button className="ghost danger" title="Sil" onClick={() => update(d => { const rs = d.plc.pous.find(x => x.id === pou.id)!.rungs; rs.splice(i, 1) })}>🗑</button>
                </div>
                <div className="rbody">
                  <div className="ladder">
                    {svg.svg ? <div dangerouslySetInnerHTML={{ __html: svg.svg }} /> : <div className="err">⚠ {svg.error} — IL olarak dışa aktarılır</div>}
                  </div>
                  <div className="ilbox">
                    <textarea className="code" spellCheck={false} value={r.il} rows={Math.max(4, r.il.split('\n').length + 1)}
                      onChange={e => setRung(r.id, x => { x.il = e.target.value }, 'il')} />
                  </div>
                </div>
              </div>)
          })}
          <div className="row">
            <button className="primary" onClick={() => insertAt(pou.rungs.length)}>+ Basamak</button>
            <span className="muted">IL komutları: LD, LDN, LDR, LDF, AND, ANDN, OR, ORN, AND(, OR(, ), ST, STN, S, R, [ %MW0 := %MW1 + 1 ], LD [ %MW0 &gt; 10 ]. Sembol veya adres yazılabilir. Zamanlayıcı: BLK %TM0 / LD giriş / IN / OUT_BLK / LD Q / ST çıkış / END_BLK. MPS gibi yapılar IL olarak korunur.</span>
          </div>
        </>}
      </div>
    </div>
  )
}

const BASES: [TimerBase, string][] = [['1ms', '1 ms'], ['10ms', '10 ms'], ['100ms', '100 ms'], ['1s', '1 s'], ['1min', '1 dk']]

/** TM221 %TM yapılandırması: programda geçen zamanlayıcılar */
function TimerTable({ plc }: { plc: PlcProject }) {
  const list = usedTimers(plc)
  if (!list.length) return null
  const sym = new Map(plc.tags.map(t => [t.address.toUpperCase(), t.name]))
  const set = (t: TimerCfg, patch: Partial<TimerCfg>) => update(d => {
    d.plc.timers = [...(d.plc.timers ?? []).filter(x => x.address !== t.address), { ...t, ...patch }]
  }, 'tm' + t.address)
  return (
    <div className="card" style={{ marginBottom: 10 }}>
      <b>Zamanlayıcılar</b> <span className="muted">(ME Basic: Tools &gt; Timers)</span>
      <table className="tbl" style={{ marginTop: 6 }}>
        <thead><tr><th>Adres</th><th>Sembol</th><th>Tip</th><th>Taban</th><th>Ön ayar</th><th>Süre</th></tr></thead>
        <tbody>{list.map(t => (
          <tr key={t.address}>
            <td>{t.address}</td><td>{sym.get(t.address) ?? ''}</td>
            <td><select value={t.type} onChange={e => set(t, { type: e.target.value as TimerType })}>{['TON', 'TOF', 'TP'].map(x => <option key={x}>{x}</option>)}</select></td>
            <td><select value={t.base} onChange={e => set(t, { base: e.target.value as TimerBase })}>{BASES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
            <td><input type="number" min={0} max={65535} value={t.preset} style={{ width: 90 }} onChange={e => set(t, { preset: Math.max(0, Math.min(65535, +e.target.value || 0)) })} /></td>
            <td style={{ color: t.preset ? undefined : "var(--err)" }}>{t.preset ? `${(t.preset * TIMER_BASE_MS[t.base] / 1000).toLocaleString('tr-TR')} sn` : 'ön ayar yok'}</td>
          </tr>))}</tbody>
      </table>
    </div>)
}

/** TM221 %C ön ayarları */
function CounterTable({ plc }: { plc: PlcProject }) {
  const list = usedCounters(plc)
  if (!list.length) return null
  const sym = new Map(plc.tags.map(t => [t.address.toUpperCase(), t.name]))
  return (
    <div className="card" style={{ marginBottom: 10 }}>
      <b>Sayaçlar</b> <span className="muted">(ME Basic: Tools &gt; Counters · girişler R, S, CU, CD · çıkışlar E alt taşma, D ön ayara ulaştı, F üst taşma)</span>
      <table className="tbl" style={{ marginTop: 6 }}>
        <thead><tr><th>Adres</th><th>Sembol</th><th>Ön ayar</th><th>Değer / ön ayar adresi</th></tr></thead>
        <tbody>{list.map(c => (
          <tr key={c.address}>
            <td>{c.address}</td><td>{sym.get(c.address) ?? ''}</td>
            <td><input type="number" min={0} max={65535} value={c.preset} style={{ width: 90, color: c.preset ? undefined : 'var(--err)' }}
              onChange={e => update(d => { d.plc.counters = [...(d.plc.counters ?? []).filter(x => x.address !== c.address), { address: c.address, preset: Math.max(0, Math.min(65535, +e.target.value || 0)) }] }, 'ct' + c.address)} /></td>
            <td className="muted">{c.address}.V · {c.address}.P</td>
          </tr>))}</tbody>
      </table>
    </div>)
}

// ---------------- TM241 ST ----------------
function StProgram({ p }: { p: Project }) {
  const [pou, sel, setSel] = usePouSel(p)
  const setP = (fn: (x: Pou) => void, k: string) => update(d => { const x = d.plc.pous.find(q => q.id === pou!.id); if (x) fn(x) }, k + pou!.id)
  return (
    <div className="split">
      <PouList p={p} sel={sel} setSel={setSel} />
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column' }}>
        {sel === '__gvl' ? <>
          <h3 style={{ marginTop: 0 }}>GVL <span className="muted">(Değişkenler sekmesinden üretilir, salt okunur)</span></h3>
          <textarea className="code" readOnly value={gvlText(p.plc.tags)} style={{ flex: 1 }} />
        </> : !pou ? <p className="muted">POU ekleyin.</p> : <>
          <PouHeader pou={pou} />
          <div className="row" style={{ marginBottom: 8 }}>
            <select value={pou.kind} onChange={e => setP(x => {
              x.kind = e.target.value as Pou['kind']
              x.declaration = x.declaration.replace(/^(PROGRAM|FUNCTION_BLOCK|FUNCTION)\s+\w+(\s*:\s*\w+)?/i, `${x.kind} ${x.name}${x.kind === 'FUNCTION' ? ' : INT' : ''}`)
            }, 'pk')}>
              <option value="PROGRAM">PROGRAM</option><option value="FUNCTION_BLOCK">FUNCTION_BLOCK</option><option value="FUNCTION">FUNCTION</option>
            </select>
            <span className="muted">Global değişkenlere (GVL) adlarıyla erişilir. MAST görevine eklenecek programlar PROGRAM tipinde olmalı.</span>
          </div>
          <div className="stbox">
            <label className="muted">Bildirim</label>
            <textarea className="code" spellCheck={false} value={pou.declaration} rows={8} style={{ flex: 'none' }} onChange={e => setP(x => { x.declaration = e.target.value }, 'pd')} />
            <label className="muted">Gövde (ST)</label>
            <textarea className="code" spellCheck={false} value={pou.body} onChange={e => setP(x => { x.body = e.target.value }, 'pb')}
              onKeyDown={e => { if (e.key === 'Tab') { e.preventDefault(); const t = e.currentTarget; const s = t.selectionStart; const v = t.value.slice(0, s) + '\t' + t.value.slice(t.selectionEnd); setP(x => { x.body = v }, 'pb'); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 1 }) } }} />
          </div>
        </>}
      </div>
    </div>
  )
}

// ---------------- Hazır fonksiyonlar ----------------
function TemplatesView({ p, onDone }: { p: Project; onDone: () => void }) {
  const [tpl, setTpl] = useState<Template | null>(null)
  return (
    <div className="scroll">
      <p className="muted" style={{ marginTop: 0 }}>Şablon seçin, değişken adlarını girin. {p.plc.family === 'TM221' ? 'IL basamakları' : 'ST kodu'} seçili POU'ya eklenir, eksik değişkenler otomatik adresle oluşturulur.</p>
      <div className="catalog" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
        {TEMPLATES.map(t => <button key={t.id} onClick={() => setTpl(t)} style={{ padding: 12 }}><b>{t.name}</b><span>{t.desc}</span></button>)}
      </div>
      {tpl && <TemplateForm p={p} tpl={tpl} onClose={() => setTpl(null)} onDone={onDone} />}
    </div>)
}

function TemplateForm({ p, tpl, onClose, onDone }: { p: Project; tpl: Template; onClose: () => void; onDone: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(tpl.params.map(x => [x.key, x.def])))
  const [pouId, setPouId] = useState(p.plc.pous[0]?.id ?? '')
  const idx = p.plc.family === 'TM221'
    ? (tpl.id === 'ctu' ? usedCounters(p.plc).reduce((a, c) => Math.max(a, +c.address.slice(2) + 1), 0) : usedTimers(p.plc).reduce((a, t) => Math.max(a, +t.address.slice(3) + 1), 0))
    : p.plc.pous.reduce((a, x) => a + (x.body.match(/\bTON\b/g)?.length ?? 0), 0)
  const preview = tpl.build(vals, p.plc.family, idx)
  const missing = tpl.params.filter(x => x.kind !== 'number' && !p.plc.tags.some(t => t.name.toUpperCase() === vals[x.key].toUpperCase()))
  const apply = () => {
    update(d => {
      for (const prm of missing) d.plc.tags.push(newTag(vals[prm.key], prm.dataType, allocateAddress(d.plc.tags, d.plc.family, prm.dataType), `${tpl.name}: ${prm.label}`))
      let pou = d.plc.pous.find(x => x.id === pouId)
      if (!pou) { pou = newPou(d.plc.family, d.plc.family === 'TM221' ? 'Ana_Program' : 'PLC_PRG'); d.plc.pous.push(pou) }
      if (d.plc.family === 'TM221') {
        if (pou.rungs.length === 1 && !pou.rungs[0].il.trim()) pou.rungs = []
        pou.rungs.push(...preview.rungs.map(r => newRung(r.il, r.name, r.comment)))
        for (const t of preview.timers ?? []) d.plc.timers = [...(d.plc.timers ?? []).filter(x => x.address !== t.address), t]
        for (const c of preview.counters ?? []) d.plc.counters = [...(d.plc.counters ?? []).filter(x => x.address !== c.address), c]
      } else {
        pou.body = (pou.body ? pou.body + '\n\n' : '') + `// ---- ${tpl.name} ----\n${preview.st}`
        if (preview.stDecl.length) pou.declaration = pou.declaration.replace(/(VAR\b[^\n]*\n)/, `$1${preview.stDecl.map(x => '\t' + x).join('\n')}\n`)
      }
    })
    toast(`${tpl.name} eklendi${missing.length ? `, ${missing.length} değişken oluşturuldu` : ''}`)
    onClose(); onDone()
  }
  return (
    <Modal title={tpl.name} onClose={onClose} foot={<><button onClick={onClose}>Vazgeç</button><button className="primary" onClick={apply}>Programa ekle</button></>}>
      <datalist id="tpltags">{p.plc.tags.map(t => <option key={t.id} value={t.name}>{t.dataType} {t.address}</option>)}</datalist>
      <div className="grid2">
        {tpl.params.map(x => (
          <label key={x.key} className="f">{x.label} {x.kind !== 'number' && <span>({x.dataType}){missing.includes(x) && <span className="pill">yeni</span>}</span>}
            <input list={x.kind === 'number' ? undefined : 'tpltags'} type={x.kind === 'number' ? 'number' : 'text'} value={vals[x.key]} onChange={e => setVals({ ...vals, [x.key]: e.target.value.replace(/\s/g, '_') })} />
          </label>))}
        <label className="f">Hedef POU<select value={pouId} onChange={e => setPouId(e.target.value)}>{p.plc.pous.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      </div>
      <label className="muted">Önizleme</label>
      <pre className="kbd" style={{ display: 'block', padding: 8, whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>
        {p.plc.family === 'TM221' ? preview.rungs.map(r => `(* ${r.name} *)\n${r.il}`).join('\n\n') : `${preview.stDecl.join('\n')}\n\n${preview.st}`}
      </pre>
      <Warnings items={preview.notes} />
    </Modal>)
}
