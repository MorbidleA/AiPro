// Machine Expert Basic (.smbp) içe / dışa aktarma.
// .smbp düz XML'dir (ProjectDescriptor). En güvenilir yol: kullanıcının Machine Expert Basic'te
// oluşturduğu (donanımı ayarlanmış) boş projeyi ŞABLON olarak almak ve sadece programı + sembolleri yamalamak.
import { ilToLadder, ladderXml } from './ladder'
import type { CounterCfg, DataType, PlcProject, Pou, Rung, Tag, TimerBase, TimerCfg } from '../model/types'
import { newRung, newTag, uid } from '../model/defaults'
import { buildIoList } from '../model/addressing'
import { baseModuleRef, findController, findModule } from '../model/catalog'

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
    .map(ref => { if (!findModule(ref)) warnings.push(`Modül ${ref} katalogda yok`); return { id: uid('m'), ref } })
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
    if (!addr || !sym || seen.has(addr.toUpperCase()) || /^%S/i.test(addr)) continue // %S/%SW sistem nesneleri hazır tanımlı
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
      const r = newRung(lines.join('\n'), txt(re, 'Name'), txt(re, 'MainComment'))
      const lad = kid(re, 'LadderElements')
      if (lad && lad.children.length) r.native = { il: r.il, ladder: new XMLSerializer().serializeToString(lad), ladderSelected: txt(re, 'IsLadderSelected') === 'true' }
      rungs.push(r)
    }
    pous.push({ id: uid('p'), name: txt(pe, 'Name') || `POU${pous.length}`, kind: 'PROGRAM', comment: txt(pe, 'Description'), rungs, declaration: '', body: '' })
  }
  // Zamanlayıcılar
  const timers: TimerCfg[] = []
  for (const te of all(doc, 'TimerTM')) {
    const address = txt(te, 'Address').toUpperCase()
    if (!/^%TM\d+$/.test(address)) continue
    const bs = txt(te, 'Base')
    const base = (Object.keys(TIMER_BASE) as TimerBase[]).find(k => TIMER_BASE[k] === bs)
    if (!base) warnings.push(`${address}: bilinmeyen zaman tabanı "${bs}", 1 s kabul edildi`)
    const ty = txt(te, 'Type').toUpperCase()
    timers.push({ address, type: ty === 'TOF' || ty === 'TP' ? ty : 'TON', base: base ?? '1s', preset: +txt(te, 'Preset') || 0 })
  }
  const counters: CounterCfg[] = all(doc, 'Counter').map(c => ({ address: txt(c, 'Address').toUpperCase(), preset: +txt(c, 'Preset') || 0 }))
    .filter(c => /^%C\d+$/.test(c.address))
  return {
    name: txt(root, 'Name') || 'İçe Aktarılan',
    warnings,
    plc: {
      family: 'TM221',
      controller: controller || 'TM221CE24T',
      modules,
      ethernet: { ip: ip || '192.168.1.10', mask: (eth && txt(eth, 'SubnetMask')) || '255.255.255.0', gateway: (eth && txt(eth, 'GatewayAddress')) || '0.0.0.0', modbusServer: true, modbusUnitId: 255 },
      tags, pous, timers, counters,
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

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;')

/** .NET XmlSerializer biçiminde yazar: 2 boşluk girinti, CRLF, boş öğe "<X />" */
export function writeDotNetXml(doc: Document): string {
  const out: string[] = ['<?xml version="1.0" encoding="utf-8"?>']
  const walk = (el: Element, depth: number) => {
    const ind = '  '.repeat(depth)
    const attrs = Array.from(el.attributes).map(a => ` ${a.name}="${escAttr(a.value)}"`).join('')
    const kidsEl = Array.from(el.children)
    if (!kidsEl.length) {
      const t = el.textContent ?? ''
      out.push(t === '' ? `${ind}<${el.tagName}${attrs} />` : `${ind}<${el.tagName}${attrs}>${escText(t)}</${el.tagName}>`)
      return
    }
    out.push(`${ind}<${el.tagName}${attrs}>`)
    kidsEl.forEach(k => walk(k, depth + 1))
    out.push(`${ind}</${el.tagName}>`)
  }
  walk(doc.documentElement, 0)
  return out.join('\r\n')
}

/** Symbol ve Comment'i ME Basic sırasıyla (Address, Index, Symbol, Comment, ...) yazar */
function setSymbol(doc: Document, el: Element, symbol: string, comment: string) {
  let ref: Element | undefined = kid(el, 'Index') ?? kid(el, 'Address')
  for (const [n, v] of [['Symbol', symbol], ['Comment', comment]] as const) {
    let c = kid(el, n)
    if (!c) {
      c = doc.createElementNS(el.namespaceURI, n)
      el.insertBefore(c, ref ? ref.nextElementSibling : el.firstElementChild)
    }
    c.textContent = v
    ref = c
  }
}

export interface SmbpExport {
  xml: string
  warnings: string[]
  templated: boolean
}

/** ME Basic TimerTM/Base değerleri (hepsi gerçek ME Basic dosyalarıyla doğrulandı) */
export const TIMER_BASE: Record<TimerBase, string> = { '1ms': 'OneMilliSeconds', '10ms': 'TenMilliSeconds', '100ms': 'OneHundredMilliSeconds', '1s': 'OneSecond', '1min': 'OneMinute' }
export const TIMER_BASE_MS: Record<TimerBase, number> = { '1ms': 1, '10ms': 10, '100ms': 100, '1s': 1000, '1min': 60000 }

/** Programda geçen %TM'ler + tanımlı olanlar (varsayılan TON / 1 s / 0) */
export function usedTimers(plc: PlcProject): TimerCfg[] {
  const map = new Map<string, TimerCfg>()
  for (const t of plc.timers ?? []) map.set(t.address.toUpperCase(), t)
  const byName = new Map(plc.tags.map(t => [t.name.toUpperCase(), t.address.toUpperCase()]))
  for (const pou of plc.pous) for (const r of pou.rungs) for (const m of r.il.matchAll(/%TM\d+|\b[A-Za-z_]\w*\b/gi)) {
    const a = /^%TM/i.test(m[0]) ? m[0].toUpperCase() : byName.get(m[0].toUpperCase())
    if (a && /^%TM\d+$/.test(a) && !map.has(a)) map.set(a, { address: a, type: 'TON', base: '1s', preset: 0 })
  }
  return [...map.values()].sort((a, b) => +a.address.slice(3) - +b.address.slice(3))
}

/** Programda geçen %C'ler + tanımlı olanlar (varsayılan ön ayar 0) */
export function usedCounters(plc: PlcProject): CounterCfg[] {
  const map = new Map<string, CounterCfg>()
  for (const c of plc.counters ?? []) map.set(c.address.toUpperCase(), c)
  const byName = new Map(plc.tags.map(t => [t.name.toUpperCase(), t.address.toUpperCase()]))
  for (const pou of plc.pous) for (const r of pou.rungs) for (const m of r.il.matchAll(/%C\d+|\b[A-Za-z_]\w*\b/gi)) {
    const a = /^%C\d/i.test(m[0]) ? m[0].toUpperCase() : byName.get(m[0].toUpperCase())
    if (a && /^%C\d+$/.test(a) && !map.has(a)) map.set(a, { address: a, preset: 0 })
  }
  return [...map.values()].sort((a, b) => +a.address.slice(2) - +b.address.slice(2))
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
  const tplMods = all(doc, 'ModuleExtensionObject').map(e => baseModuleRef(txt(e, 'Reference')))
  const prjMods = plc.modules.map(m => baseModuleRef(m.ref))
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
      let lad = kid(re, 'LadderElements') ?? re.appendChild(doc.createElementNS(pe.namespaceURI, 'LadderElements'))
      while (lad.firstChild) lad.removeChild(lad.firstChild)
      const keepLadder = r.native && r.native.il === r.il
      if (keepLadder) {
        const frag = new DOMParser().parseFromString(r.native!.ladder, 'application/xml').documentElement
        const imported = doc.importNode(frag, true) as Element
        re.replaceChild(imported, lad)
        lad = imported
      }
      const ilLines = normalizeIl(r.il, plc.tags)
      // Değişmemiş içe aktarılmış basamak değilse: IL'den LD ızgarası üret (çizilemiyorsa IL kalır)
      const gen = keepLadder ? null : ilToLadder(ilLines)
      if (gen) {
        const frag = new DOMParser().parseFromString(ladderXml(gen, '', '\n'), 'application/xml').documentElement
        const imported = doc.importNode(frag, true) as Element
        re.replaceChild(imported, lad)
        lad = imported
      }
      if (ilLines.some(l => /^(LD|AND|OR)[RF]\s+%(?![IM])/i.test(l))) warnings.push(`"${p.name}" / ${r.name || 'basamak'}: ME Basic yükselen/düşen kenarı sadece %I ve %M için kabul eder (%Q yerine durum bitini %M'ye yazıp onu kullanın)`)
      if (!gen && !keepLadder && r.il.trim()) warnings.push(`"${p.name}" / ${r.name || 'basamak'}: merdivene çevrilemedi, IL olarak yazıldı`)
      let ilEl = kid(re, 'InstructionLines')
      if (!ilEl) { ilEl = doc.createElementNS(pe.namespaceURI, 'InstructionLines'); re.appendChild(ilEl) }
      while (ilEl.firstChild) ilEl.removeChild(ilEl.firstChild)
      for (const line of ilLines) {
        const le = protoLine ? protoLine.cloneNode(true) as Element : doc.createElementNS(pe.namespaceURI, 'InstructionLineEntity')
        setChild(doc, le, 'InstructionLine', line)
        if (!kid(le, 'Comment')) le.appendChild(doc.createElementNS(pe.namespaceURI, 'Comment'))
        else kid(le, 'Comment')!.textContent = ''
        ilEl.appendChild(le)
      }
      setChild(doc, re, 'Name', r.name)
      setChild(doc, re, 'MainComment', r.comment)
      setChild(doc, re, 'IsLadderSelected', gen || (keepLadder && r.native!.ladderSelected) ? 'true' : 'false')
      rungsEl.appendChild(re)
    }
    container.appendChild(pe)
  })

  // --- Ethernet / Modbus TCP sunucu ---
  const eth = all(doc, 'EthernetConfiguration')[0]
  if (eth) {
    setChild(doc, eth, 'IpAddress', plc.ethernet.ip)
    setChild(doc, eth, 'SubnetMask', plc.ethernet.mask)
    setChild(doc, eth, 'GatewayAddress', plc.ethernet.gateway)
    if (kid(eth, 'IpAllocationMode')) setChild(doc, eth, 'IpAllocationMode', 'FixedAddress')
    const en = plc.ethernet.modbusServer ? 'true' : 'false'
    // Güvenlik parametreleri (ETH1 sayfası): programlama protokolü + Modbus sunucu. HMI/SCADA %M/%MW'ye
    // doğrudan eriştiği için ModbusTcpSlave altındaki "Modbus mapping" (%IWM/%QWM) açılmaz; açılırsa
    // ME Basic UnitId/HoldingRegister/InputRegister (1..247 / 1..20) ve NetworkObject listeleri ister.
    if (kid(eth, 'ModbusServerEnabled')) setChild(doc, eth, 'ModbusServerEnabled', en)
    if (kid(eth, 'ProgrammingProtocolEnabled')) setChild(doc, eth, 'ProgrammingProtocolEnabled', 'true')
  } else if (findController(plc.controller)?.ethernet) warnings.push('Şablonda EthernetConfiguration yok; IP ayarlarını ME Basic\'te yapın.')

  // --- Zamanlayıcılar (SoftwareConfiguration/Timers/TimerTM: Address, Index, Preset, Base) ---
  const swc = all(doc, 'SoftwareConfiguration')[0]
  const timersEl = swc ? kid(swc, 'Timers') : undefined
  const tms = usedTimers(plc)
  if (tms.length && !timersEl) warnings.push('Şablonda Timers bölümü yok; zamanlayıcıları ME Basic\'te ayarlayın.')
  if (timersEl) {
    for (const t of tms) {
      const idx = +t.address.slice(3)
      let el = Array.from(timersEl.children).find(c => txt(c, 'Address').toUpperCase() === t.address)
      if (!el) {
        el = doc.createElementNS(timersEl.namespaceURI, 'TimerTM')
        for (const n of ['Address', 'Index', 'Preset', 'Base']) el.appendChild(doc.createElementNS(timersEl.namespaceURI, n))
        setChild(doc, el, 'Address', t.address)
        setChild(doc, el, 'Index', String(idx))
        timersEl.insertBefore(el, Array.from(timersEl.children).find(c => +txt(c, 'Index') > idx) ?? null)
      }
      setChild(doc, el, 'Preset', String(Math.max(0, Math.min(65535, Math.round(t.preset)))))
      setChild(doc, el, 'Base', TIMER_BASE[t.base])
      if (t.type !== 'TON') setChild(doc, el, 'Type', t.type) // Base'den sonra <Type>TOF|TP</Type> (ME Basic'te doğrulandı)
      else kid(el, 'Type')?.remove()
      if (!t.preset) warnings.push(`${t.address}: ön ayar (Preset) 0`)
    }
  }

  // --- Sayaçlar (SoftwareConfiguration/Counters/Counter: Address, Index, Preset) ---
  const countersEl = swc ? kid(swc, 'Counters') : undefined
  const cts = usedCounters(plc)
  if (cts.length && !countersEl) warnings.push('Şablonda Counters bölümü yok; sayaçları ME Basic\'te ayarlayın.')
  if (countersEl) {
    for (const c of cts) {
      const idx = +c.address.slice(2)
      let el = Array.from(countersEl.children).find(x => txt(x, 'Address').toUpperCase() === c.address)
      if (!el) {
        el = doc.createElementNS(countersEl.namespaceURI, 'Counter')
        for (const n of ['Address', 'Index', 'Preset']) el.appendChild(doc.createElementNS(countersEl.namespaceURI, n))
        setChild(doc, el, 'Address', c.address)
        setChild(doc, el, 'Index', String(idx))
        countersEl.insertBefore(el, Array.from(countersEl.children).find(x => +txt(x, 'Index') > idx) ?? null)
      }
      setChild(doc, el, 'Preset', String(Math.max(0, Math.min(65535, Math.round(c.preset)))))
    }
  }

  // --- Semboller ---
  // Donanım (G/Ç) öğeleri: <Address> kardeşine Symbol/Comment yazılır (boşsa ME Basic hiç yazmaz, Index'ten sonra eklenir)
  const byAddr = new Map<string, Element>()
  for (const ad of all(doc, 'Address')) byAddr.set((ad.textContent ?? '').trim().toUpperCase(), ad.parentElement!)
  const sw = all(doc, 'SoftwareConfiguration')[0]
  const MEM: [RegExp, string, string, string][] = [
    [/^%M(\d+)$/i, 'MemoryBits', 'MemoryBit', 'MemoryBitsMemoryAllocation'],
    [/^%MW(\d+)$/i, 'MemoryWords', 'MemoryWord', 'MemoryWordsMemoryAllocation'],
    [/^%MD(\d+)$/i, 'MemoryDoubleWords', 'MemoryDoubleWord', 'MemoryWordsMemoryAllocation'],
    [/^%MF(\d+)$/i, 'MemoryFloats', 'MemoryFloat', 'MemoryWordsMemoryAllocation'],
    [/^%KW(\d+)$/i, 'ConstantWords', 'ConstantWord', 'ConstantWordsMemoryAllocation'],
  ]
  const need = new Map<string, number>() // ayırma bloğu -> gereken adet
  const missing: Tag[] = []
  for (const t of plc.tags) {
    if (!t.address) continue
    const A = t.address.toUpperCase()
    const existing = byAddr.get(A)
    if (existing) { setSymbol(doc, existing, t.name, t.comment); continue }
    const mem = MEM.find(m => m[0].test(A))
    const box = mem && sw ? kid(sw, mem[1]) : undefined
    if (!mem || !box) { if (!/^%(I|Q|IW|QW)\d/.test(A)) missing.push(t); else warnings.push(`${t.address} donanımda yok (modül eksik olabilir)`); continue }
    const idx = +A.match(mem[0])![1]
    const el = doc.createElementNS(box.namespaceURI, mem[2])
    for (const [n, v] of [['Address', A], ['Index', String(idx)], ['Symbol', t.name], ['Comment', t.comment]]) {
      const c = doc.createElementNS(box.namespaceURI, n); if (v) c.textContent = v; el.appendChild(c)
    }
    // indekse göre sıralı ekle
    const after = Array.from(box.children).find(c => +(txt(c, 'Index') || 0) > idx)
    box.insertBefore(el, after ?? null)
    byAddr.set(A, el)
    const words = /^%M[DF]/.test(A) ? idx + 2 : idx + 1
    need.set(mem[3], Math.max(need.get(mem[3]) ?? 0, words))
  }
  // Manuel bellek ayırmada adres sınırı aşılıyorsa ForcedCount'u büyüt
  for (const [allocName, count] of need) {
    const al = sw ? kid(sw, allocName) : undefined
    if (al && txt(al, 'Allocation') === 'Manual' && +txt(al, 'ForcedCount') < count) {
      setChild(doc, al, 'ForcedCount', String(count))
      warnings.push(`${allocName}: ayrılan adet ${count} yapıldı`)
    }
  }
  if (missing.length) warnings.push(`${missing.length} sembol şablonda yer bulamadı (${missing.slice(0, 6).map(t => t.address).join(', ')}${missing.length > 6 ? '…' : ''}). IL'de adres olarak yazıldı; sembol listesi CSV ile ayrıca verildi.`)

  return { xml: writeDotNetXml(doc), warnings, templated: true }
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
    s += `        <ModuleExtensionObject>\n          <Index>${i}</Index>\n          <Reference>${m.ref}</Reference>\n`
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
