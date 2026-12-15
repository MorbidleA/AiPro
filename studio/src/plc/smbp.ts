// Machine Expert Basic (.smbp) içe / dışa aktarma.
// .smbp düz XML'dir (ProjectDescriptor). En güvenilir yol: kullanıcının Machine Expert Basic'te
// oluşturduğu (donanımı ayarlanmış) boş projeyi ŞABLON olarak almak ve sadece programı + sembolleri yamalamak.
import type { DataType, PlcProject, Pou, Rung, Tag } from '../model/types'
import { newRung, newTag, uid } from '../model/defaults'
import { buildIoList } from '../model/addressing'
import { findController, findModule } from '../model/catalog'

const kid = (el: Element | null | undefined, name: string) => el ? Array.from(el.children).find(c => c.localName === name) : undefined
const txt = (el: Element | null | undefined, name: string) => kid(el, name)?.textContent?.trim() ?? ''
const all = (root: Document | Element, name: string) => Array.from(root.getElementsByTagName(name))

export function dataTypeOfAddress(a: string): DataType {
  const u = a.toUpperCase()
  if (/^%(MF|KF)/.test(u)) return 'REAL'
  if (/^%(MD|KD)/.test(u)) return 'DINT'
  if (/^%(IW|QW|MW|KW|SW)/.test(u) && !/:X/.test(u)) return 'INT'
  return 'BOOL'
}

// ---------------- İçe aktarma ----------------
export interface SmbpImport {
  plc: Partial<PlcProject>
  warnings: string[]
  name: string
}

export function importSmbp(xml: string): SmbpImport {
  const doc = new DOMParser().parseFromString(xml.replace(/^﻿/, ''), 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('.smbp XML olarak okunamadı')
  const root = doc.documentElement
  if (root.localName !== 'ProjectDescriptor') throw new Error('Bu bir Machine Expert Basic projesi değil (ProjectDescriptor yok)')
  const warnings: string[] = []
  const cpu = all(doc, 'Cpu')[0]
  const controller = txt(cpu, 'Reference')
  if (controller && !findController(controller)) warnings.push(`Denetleyici ${controller} katalogda yok, olduğu gibi tutuldu`)
  const modules = all(doc, 'ModuleExtensionObject').map(me => txt(me, 'Reference')).filter(Boolean)
    .map(ref => { if (!findModule(ref)) warnings.push(`Modül ${ref} katalogda yok`); return { id: uid('m'), ref: ref.replace(/\/G$/, 'G') } })
  const eth = all(doc, 'EthernetConfiguration')[0]
  const ip = eth ? (txt(eth, 'IpAddress') || txt(eth, 'IPAddress')) : ''

  // Semboller: <Address> ve <Symbol> çocukları olan her öğe
  const tags: Tag[] = []
  const seen = new Set<string>()
  for (const ad of all(doc, 'Address')) {
    const parent = ad.parentElement
    if (!parent) continue
    const addr = ad.textContent?.trim() ?? ''
    const sym = txt(parent, 'Symbol')
    if (!addr || !sym || seen.has(addr.toUpperCase())) continue
    seen.add(addr.toUpperCase())
    const isIo = /^%[IQ]/i.test(addr)
    tags.push(newTag(sym, dataTypeOfAddress(addr), addr, txt(parent, 'Comment'), { hmi: !isIo, scada: !isIo }))
  }

  // Programlar
  const pous: Pou[] = []
  for (const pe of all(doc, 'ProgramOrganizationUnits')) {
    const rungs: Rung[] = []
    for (const re of all(pe, 'RungEntity')) {
      const lines = all(re, 'InstructionLine').map(l => l.textContent ?? '')
      if (!lines.length && kid(re, 'LadderElements')?.children.length) warnings.push(`${txt(pe, 'Name')}: IL satırı olmayan merdiven basamağı atlandı`)
      rungs.push(newRung(lines.join('\n'), txt(re, 'Name'), txt(re, 'MainComment')))
    }
    pous.push({ id: uid('p'), name: txt(pe, 'Name') || `POU${pous.length}`, kind: 'PROGRAM', comment: txt(pe, 'Description'), rungs, declaration: '', body: '' })
  }
  return {
    name: txt(root, 'Name') || 'İçe Aktarılan',
    warnings,
    plc: {
      family: 'TM221',
      controller: controller || 'TM221CE24T',
      modules,
      ethernet: { ip: ip || '192.168.1.10', mask: (eth && txt(eth, 'SubnetMask')) || '255.255.255.0', gateway: (eth && txt(eth, 'GatewayAddress')) || '0.0.0.0', modbusServer: true, modbusUnitId: 255 },
      tags, pous,
      smbpTemplate: xml, // içe aktarılan proje aynı zamanda şablon olur
    },
  }
}

// ---------------- Dışa aktarma ----------------
/** IL içindeki sembol adlarını adrese çevirir ve ME Basic biçiminde hizalar */
export function normalizeIl(il: string, tags: Tag[]): string[] {
  const byName = new Map(tags.map(t => [t.name.toUpperCase(), t.address]))
  return il.split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim()).map(line => {
    const m = line.trim().match(/^([A-Z]+\(?)\s+(.*)$/i)
    let out = line.trim()
    if (m) {
      const arg = m[2].replace(/\b[A-Za-z_]\w*\b/g, w => byName.get(w.toUpperCase()) ?? w)
      out = `${m[1].toUpperCase().padEnd(6)}${arg}`
    } else if (out.startsWith('[')) {
      out = out.replace(/\b[A-Za-z_]\w*\b/g, w => byName.get(w.toUpperCase()) ?? w)
    }
    return out
  })
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function setChild(doc: Document, parent: Element, name: string, value: string) {
  let e = kid(parent, name)
  if (!e) { e = doc.createElementNS(parent.namespaceURI, name); parent.appendChild(e) }
  e.textContent = value
}

export interface SmbpExport {
  xml: string
  warnings: string[]
  templated: boolean
}

export function exportSmbp(plc: PlcProject, projectName: string): SmbpExport {
  return plc.smbpTemplate ? patchTemplate(plc) : { xml: generateSmbp(plc, projectName), warnings: ['Şablonsuz üretildi (deneysel). Machine Expert Basic açamazsa, donanımı ayarlı boş bir .smbp\'yi "Şablon" olarak yükleyin.'], templated: false }
}

function patchTemplate(plc: PlcProject): SmbpExport {
  const warnings: string[] = []
  const doc = new DOMParser().parseFromString(plc.smbpTemplate!.replace(/^﻿/, ''), 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('Şablon .smbp okunamadı')
  const cpuRef = txt(all(doc, 'Cpu')[0], 'Reference')
  if (cpuRef && cpuRef !== plc.controller) warnings.push(`Şablondaki denetleyici ${cpuRef}, projede ${plc.controller}. Donanım şablondan alındı.`)
  const tplMods = all(doc, 'ModuleExtensionObject').map(e => txt(e, 'Reference').replace(/\/G$/, 'G'))
  const prjMods = plc.modules.map(m => m.ref)
  if (tplMods.join() !== prjMods.join()) warnings.push(`Şablon modülleri (${tplMods.join(', ') || 'yok'}) proje modülleriyle (${prjMods.join(', ') || 'yok'}) aynı değil. Donanımı ME Basic'te kontrol edin.`)

  // --- POU'lar ---
  const pouEls = all(doc, 'ProgramOrganizationUnits')
  if (!pouEls.length) throw new Error('Şablonda ProgramOrganizationUnits bulunamadı')
  const protoPou = pouEls[0].cloneNode(true) as Element
  const protoRung = all(protoPou, 'RungEntity')[0]?.cloneNode(true) as Element | undefined
  const protoLine = protoRung ? all(protoRung, 'InstructionLineEntity')[0]?.cloneNode(true) as Element | undefined : undefined
  const container = pouEls[0].parentElement!
  pouEls.forEach(e => e.remove())
  plc.pous.forEach((p, i) => {
    const pe = protoPou.cloneNode(true) as Element
    setChild(doc, pe, 'Name', p.name)
    if (kid(pe, 'SectionNumber')) setChild(doc, pe, 'SectionNumber', String(i))
    let rungsEl = kid(pe, 'Rungs')
    if (!rungsEl) { rungsEl = doc.createElementNS(pe.namespaceURI, 'Rungs'); pe.appendChild(rungsEl) }
    while (rungsEl.firstChild) rungsEl.removeChild(rungsEl.firstChild)
    for (const r of p.rungs) {
      const re = protoRung ? protoRung.cloneNode(true) as Element : doc.createElementNS(pe.namespaceURI, 'RungEntity')
      const lad = kid(re, 'LadderElements') ?? re.appendChild(doc.createElementNS(pe.namespaceURI, 'LadderElements'))
      while (lad.firstChild) lad.removeChild(lad.firstChild)
      let ilEl = kid(re, 'InstructionLines')
      if (!ilEl) { ilEl = doc.createElementNS(pe.namespaceURI, 'InstructionLines'); re.appendChild(ilEl) }
      while (ilEl.firstChild) ilEl.removeChild(ilEl.firstChild)
      for (const line of normalizeIl(r.il, plc.tags)) {
        const le = protoLine ? protoLine.cloneNode(true) as Element : doc.createElementNS(pe.namespaceURI, 'InstructionLineEntity')
        setChild(doc, le, 'InstructionLine', line)
        if (!kid(le, 'Comment')) le.appendChild(doc.createElementNS(pe.namespaceURI, 'Comment'))
        else kid(le, 'Comment')!.textContent = ''
        ilEl.appendChild(le)
      }
      setChild(doc, re, 'Name', r.name)
      setChild(doc, re, 'MainComment', r.comment)
      setChild(doc, re, 'IsLadderSelected', 'false')
      rungsEl.appendChild(re)
    }
    container.appendChild(pe)
  })

  // --- Semboller ---
  const byAddr = new Map<string, Element>()
  for (const ad of all(doc, 'Address')) byAddr.set((ad.textContent ?? '').trim().toUpperCase(), ad.parentElement!)
  const missing: Tag[] = []
  for (const t of plc.tags) {
    if (!t.address) continue
    const el = byAddr.get(t.address.toUpperCase())
    if (el) { setChild(doc, el, 'Symbol', t.name); setChild(doc, el, 'Comment', t.comment) }
    else missing.push(t)
  }
  // Şablonda bellek nesnesi listesi varsa (örn. <MemoryBits><MemoryBit>..), kardeşini klonlayarak ekle
  for (const t of [...missing]) {
    const kind = /^%M\d/i.test(t.address) ? 'MemoryBit' : /^%MW/i.test(t.address) ? 'MemoryWord' : /^%MF/i.test(t.address) ? 'MemoryFloat' : /^%MD/i.test(t.address) ? 'MemoryDoubleWord' : ''
    const sample = kind ? all(doc, kind)[0] : undefined
    if (!sample) continue
    const ne = sample.cloneNode(true) as Element
    setChild(doc, ne, 'Address', t.address)
    const idx = t.address.match(/(\d+)$/)
    if (kid(ne, 'Index') && idx) setChild(doc, ne, 'Index', idx[1])
    setChild(doc, ne, 'Symbol', t.name)
    setChild(doc, ne, 'Comment', t.comment)
    sample.parentElement!.appendChild(ne)
    missing.splice(missing.indexOf(t), 1)
  }
  if (missing.length) warnings.push(`${missing.length} sembol şablonda yer bulamadı (${missing.slice(0, 6).map(t => t.address).join(', ')}${missing.length > 6 ? '…' : ''}). IL'de adres olarak yazıldı; sembol listesi CSV ile ayrıca verildi.`)

  let xml = new XMLSerializer().serializeToString(doc)
  if (!xml.startsWith('<?xml')) xml = '<?xml version="1.0" encoding="utf-8"?>\n' + xml
  return { xml, warnings, templated: true }
}

function ioXml(plc: PlcProject, slot: number, tag: string, item: string, kind: 'DI' | 'DQ' | 'AI' | 'AQ', ind: string) {
  const sym = new Map(plc.tags.map(t => [t.address.toUpperCase(), t]))
  const pts = buildIoList(plc).filter(p => p.slot === slot && p.kind === kind)
  if (!pts.length) return ''
  return `${ind}<${tag}>\n` + pts.map(p => {
    const t = sym.get(p.address.toUpperCase())
    return `${ind}  <${item}>\n${ind}    <Address>${p.address}</Address>\n${ind}    <Index>${p.channel}</Index>\n${ind}    <Symbol>${esc(t?.name ?? '')}</Symbol>\n${ind}    <Comment>${esc(t?.comment ?? '')}</Comment>\n${ind}  </${item}>\n`
  }).join('') + `${ind}</${tag}>\n`
}

function memXml(plc: PlcProject, re: RegExp, group: string, item: string) {
  const ts = plc.tags.filter(t => re.test(t.address))
  if (!ts.length) return ''
  return `    <${group}>\n` + ts.map(t => `      <${item}>\n        <Address>${t.address}</Address>\n        <Index>${t.address.match(/(\d+)$/)?.[1] ?? 0}</Index>\n        <Symbol>${esc(t.name)}</Symbol>\n        <Comment>${esc(t.comment)}</Comment>\n      </${item}>\n`).join('') + `    </${group}>\n`
}

/** Şablonsuz üretim: Machine Expert Basic proje yapısının bilinen öğeleri */
function generateSmbp(plc: PlcProject, name: string): string {
  const now = new Date().toISOString().replace(/Z$/, '')
  let s = `<?xml version="1.0" encoding="utf-8"?>\n<ProjectDescriptor xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\n`
  s += `  <ProjectVersion>3.0.0.0</ProjectVersion>\n  <ManagementLevel>FunctLevelMan21_0</ManagementLevel>\n  <Name>${esc(name)}</Name>\n  <FullFilePath />\n  <CompanyName />\n`
  s += `  <UploadedBinaryNotLoaded>false</UploadedBinaryNotLoaded>\n  <CreationDate>${now}</CreationDate>\n  <ModifiedDate>${now}</ModifiedDate>\n`
  s += `  <HardwareConfiguration>\n    <Plc>\n      <Cpu>\n        <Index>0</Index>\n        <InstructionSet>3</InstructionSet>\n        <Reference>${plc.controller}</Reference>\n        <Name>MyController</Name>\n`
  s += ioXml(plc, 0, 'DigitalInputs', 'DiscretInput', 'DI', '        ') + ioXml(plc, 0, 'DigitalOutputs', 'DiscretOutput', 'DQ', '        ') + ioXml(plc, 0, 'AnalogInputs', 'AnalogIO', 'AI', '        ')
  if (findController(plc.controller)?.ethernet) {
    s += `        <EthernetConfiguration>\n          <IpAllocationMode>FixedAddress</IpAllocationMode>\n          <IpAddress>${plc.ethernet.ip}</IpAddress>\n          <SubnetMask>${plc.ethernet.mask}</SubnetMask>\n          <GatewayAddress>${plc.ethernet.gateway}</GatewayAddress>\n`
    s += `          <ModbusTcpSlave>\n            <IsEnabled>${plc.ethernet.modbusServer}</IsEnabled>\n            <UnitId>${plc.ethernet.modbusUnitId}</UnitId>\n          </ModbusTcpSlave>\n        </EthernetConfiguration>\n`
  }
  s += `      </Cpu>\n      <Extensions>\n`
  plc.modules.forEach((m, i) => {
    s += `        <ModuleExtensionObject>\n          <Index>${i + 1}</Index>\n          <Reference>${m.ref}</Reference>\n`
    s += ioXml(plc, i + 1, 'DigitalInputs', 'DiscretInput', 'DI', '          ') + ioXml(plc, i + 1, 'DigitalOutputs', 'DiscretOutput', 'DQ', '          ')
    s += ioXml(plc, i + 1, 'AnalogInputs', 'AnalogIO', 'AI', '          ') + ioXml(plc, i + 1, 'AnalogOutputs', 'AnalogIO', 'AQ', '          ')
    s += `        </ModuleExtensionObject>\n`
  })
  s += `      </Extensions>\n    </Plc>\n  </HardwareConfiguration>\n  <SoftwareConfiguration>\n    <Pous>\n`
  plc.pous.forEach((p, i) => {
    s += `      <ProgramOrganizationUnits>\n        <Name>${esc(p.name)}</Name>\n        <SectionNumber>${i}</SectionNumber>\n        <Rungs>\n`
    for (const r of p.rungs) {
      s += `          <RungEntity>\n            <LadderElements />\n            <InstructionLines>\n`
      for (const l of normalizeIl(r.il, plc.tags)) s += `              <InstructionLineEntity>\n                <InstructionLine>${esc(l)}</InstructionLine>\n                <Comment />\n              </InstructionLineEntity>\n`
      s += `            </InstructionLines>\n            <Name>${esc(r.name)}</Name>\n            <MainComment>${esc(r.comment)}</MainComment>\n            <Label />\n            <IsLadderSelected>false</IsLadderSelected>\n          </RungEntity>\n`
    }
    s += `        </Rungs>\n      </ProgramOrganizationUnits>\n`
  })
  s += `    </Pous>\n`
  s += memXml(plc, /^%M\d+$/i, 'MemoryBits', 'MemoryBit') + memXml(plc, /^%MW\d+$/i, 'MemoryWords', 'MemoryWord')
  s += memXml(plc, /^%MD\d+$/i, 'MemoryDoubleWords', 'MemoryDoubleWord') + memXml(plc, /^%MF\d+$/i, 'MemoryFloats', 'MemoryFloat')
  s += `  </SoftwareConfiguration>\n</ProjectDescriptor>\n`
  return s
}

/** Sembol listesi CSV (ME Basic: Araçlar > Sembol Listesi > İçe Aktar) */
export function symbolCsv(tags: Tag[]): string {
  const rows = [['Address', 'Symbol', 'Comment'], ...tags.filter(t => t.address).map(t => [t.address, t.name, t.comment])]
  return rows.map(r => r.map(c => /[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(';')).join('\r\n')
}
