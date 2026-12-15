// Adresleme kuralları: G/Ç listesi, Modbus eşlemesi, otomatik adres atama
import { findController, findModule } from './catalog'
import type { DataType, PlcFamily, PlcProject, Tag } from './types'

export interface IoPoint {
  address: string
  kind: 'DI' | 'DQ' | 'AI' | 'AQ'
  slot: number // 0 = gömülü, 1.. = modül
  channel: number
  module: string
}

/** Seçilen donanımdan G/Ç listesini üretir */
export function buildIoList(plc: PlcProject): IoPoint[] {
  const out: IoPoint[] = []
  const ctrl = findController(plc.controller)
  if (!ctrl) return out
  const slots = [{ ref: ctrl.ref, di: ctrl.di, dq: ctrl.dq, ai: ctrl.ai, aq: ctrl.aq }]
  for (const mi of plc.modules) {
    const md = findModule(mi.ref)
    if (md) slots.push({ ref: md.ref, di: md.di, dq: md.dq, ai: md.ai, aq: md.aq })
  }
  if (plc.family === 'TM221') {
    slots.forEach((s, slot) => {
      for (let i = 0; i < s.di; i++) out.push({ address: `%I${slot}.${i}`, kind: 'DI', slot, channel: i, module: s.ref })
      for (let i = 0; i < s.dq; i++) out.push({ address: `%Q${slot}.${i}`, kind: 'DQ', slot, channel: i, module: s.ref })
      for (let i = 0; i < s.ai; i++) out.push({ address: `%IW${slot}.${i}`, kind: 'AI', slot, channel: i, module: s.ref })
      for (let i = 0; i < s.aq; i++) out.push({ address: `%QW${slot}.${i}`, kind: 'AQ', slot, channel: i, module: s.ref })
    })
  } else {
    // TM241: bayt tabanlı IEC adresleri. Machine Expert modül adreslerini kendisi atar;
    // burada gömülü G/Ç'den sonra kelime hizalı sıralı öneri üretilir.
    let ib = 0, qb = 0, iw = 0, qw = 0
    slots.forEach((s, slot) => {
      for (let i = 0; i < s.di; i++) out.push({ address: `%IX${ib + Math.floor(i / 8)}.${i % 8}`, kind: 'DI', slot, channel: i, module: s.ref })
      for (let i = 0; i < s.dq; i++) out.push({ address: `%QX${qb + Math.floor(i / 8)}.${i % 8}`, kind: 'DQ', slot, channel: i, module: s.ref })
      ib += Math.ceil(s.di / 16) * 2
      qb += Math.ceil(s.dq / 16) * 2
      if (slot === 0) { iw = Math.max(iw, Math.ceil(ib / 2)); qw = Math.max(qw, Math.ceil(qb / 2)) }
      for (let i = 0; i < s.ai; i++) out.push({ address: `%IW${iw + i}`, kind: 'AI', slot, channel: i, module: s.ref })
      for (let i = 0; i < s.aq; i++) out.push({ address: `%QW${qw + i}`, kind: 'AQ', slot, channel: i, module: s.ref })
      iw += s.ai; qw += s.aq
      ib = Math.max(ib, iw * 2); qb = Math.max(qb, qw * 2)
    })
  }
  return out
}

export interface ModbusRef {
  area: 'coil' | 'hr'
  address: number
  count: number
  bit?: number
}

/** PLC adresinden Modbus TCP sunucu adresine eşleme (0 tabanlı) */
export function modbusOf(address: string, family: PlcFamily, dataType?: DataType): ModbusRef | null {
  const a = address.trim().toUpperCase()
  let r: RegExpMatchArray | null
  if (family === 'TM221') {
    if ((r = a.match(/^%M(\d+)$/))) return { area: 'coil', address: +r[1], count: 1 }
    if ((r = a.match(/^%MW(\d+):X(\d+)$/))) return { area: 'hr', address: +r[1], count: 1, bit: +r[2] }
    if ((r = a.match(/^%MW(\d+)$/))) return { area: 'hr', address: +r[1], count: 1 }
    if ((r = a.match(/^%M[DF](\d+)$/))) return { area: 'hr', address: +r[1], count: 2 }
    return null
  }
  if ((r = a.match(/^%MX(\d+)\.(\d+)$/))) return { area: 'hr', address: Math.floor(+r[1] / 2), count: 1, bit: (+r[1] % 2) * 8 + +r[2] }
  if ((r = a.match(/^%MW(\d+)$/))) return { area: 'hr', address: +r[1], count: dataType && is32(dataType) ? 2 : 1 }
  if ((r = a.match(/^%MD(\d+)$/))) return { area: 'hr', address: +r[1] * 2, count: 2 }
  return null
}

export const is32 = (t: DataType) => t === 'DINT' || t === 'UDINT' || t === 'DWORD' || t === 'REAL'

export function modbusText(ref: ModbusRef | null): string {
  if (!ref) return '-'
  if (ref.area === 'coil') return `Coil ${ref.address}`
  const base = `HR ${ref.address}${ref.count === 2 ? `-${ref.address + 1}` : ''}`
  return ref.bit !== undefined ? `${base}.${ref.bit}` : base
}

/** Adresin işgal ettiği %MW kelimeleri (çakışma kontrolü için) */
function wordsOf(address: string, family: PlcFamily): number[] {
  const a = address.trim().toUpperCase()
  let r: RegExpMatchArray | null
  if (family === 'TM221') {
    if ((r = a.match(/^%MW(\d+)/))) return [+r[1]]
    if ((r = a.match(/^%M[DF](\d+)$/))) return [+r[1], +r[1] + 1]
    return []
  }
  if ((r = a.match(/^%MX(\d+)\./))) return [Math.floor(+r[1] / 2)]
  if ((r = a.match(/^%MB(\d+)$/))) return [Math.floor(+r[1] / 2)]
  if ((r = a.match(/^%MW(\d+)$/))) return [+r[1]]
  if ((r = a.match(/^%MD(\d+)$/))) return [+r[1] * 2, +r[1] * 2 + 1]
  return []
}

export function addressConflicts(tags: Tag[], family: PlcFamily): Map<string, string> {
  const words = new Map<number, string>()
  const bits = new Map<string, string>()
  const res = new Map<string, string>()
  for (const t of tags) {
    if (!t.address) continue
    const key = t.address.toUpperCase()
    if (/^%(M|MX|I|Q|IX|QX)\d/.test(key) && !/^%M[WDFB]/.test(key)) {
      const prev = bits.get(key)
      if (prev) res.set(t.id, `${prev} ile aynı adres`)
      else bits.set(key, t.name)
      if (family === 'TM221') continue
    }
    for (const w of wordsOf(key, family)) {
      const prev = words.get(w)
      if (prev && prev !== t.name && !(family === 'TM241' && /^%MX/.test(key))) res.set(t.id, `%MW${w} ${prev} ile çakışıyor`)
      words.set(w, t.name)
    }
  }
  return res
}

export const DEFAULT_REGIONS = {
  TM221: { bit: 0, word: 100, dword: 300, real: 500 },
  TM241: { bit: 0, word: 100, dword: 150, real: 200 }, // TM241: %MX0.0.. = %MW0..; %MD150 = %MW300
}

/** Tag için boş bir adres önerir */
export function allocateAddress(tags: Tag[], family: PlcFamily, dataType: DataType): string {
  const used = new Set(tags.map(t => t.address.toUpperCase()))
  const words = new Set<number>()
  tags.forEach(t => wordsOf(t.address, family).forEach(w => words.add(w)))
  const reg = DEFAULT_REGIONS[family]
  if (family === 'TM221') {
    if (dataType === 'BOOL') { let i = reg.bit; while (used.has(`%M${i}`)) i++; return `%M${i}` }
    const two = is32(dataType)
    let i = two ? (dataType === 'REAL' ? reg.real : reg.dword) : reg.word
    while (words.has(i) || (two && words.has(i + 1))) i += two ? 2 : 1
    return two ? `%M${dataType === 'REAL' ? 'F' : 'D'}${i}` : `%MW${i}`
  }
  if (dataType === 'BOOL') {
    for (let b = reg.bit; b < 20000; b++) for (let x = 0; x < 8; x++) {
      const a = `%MX${b}.${x}`
      const w = Math.floor(b / 2)
      if (!used.has(a) && (!words.has(w) || tags.some(t => /^%MX/i.test(t.address) && wordsOf(t.address, family)[0] === w))) return a
    }
  }
  if (is32(dataType)) {
    let i = dataType === 'REAL' ? reg.real : reg.dword
    while (words.has(i * 2) || words.has(i * 2 + 1)) i++
    return `%MD${i}`
  }
  let i = reg.word
  while (words.has(i)) i++
  return `%MW${i}`
}

/** Adres - veri tipi uyumu */
export function checkAddress(address: string, family: PlcFamily, dt: DataType): string | null {
  if (!address) return family === 'TM221' ? 'TM221 değişkenleri adres ister' : null
  const a = address.toUpperCase()
  const bitRe = family === 'TM221' ? /^%(I\d+\.\d+|Q\d+\.\d+|M\d+|MW\d+:X\d+|S\d+)$/ : /^%(IX\d+\.\d+|QX\d+\.\d+|MX\d+\.\d+)$/
  const wordRe = family === 'TM221' ? /^%(IW\d+\.\d+|QW\d+\.\d+|MW\d+|SW\d+|KW\d+)$/ : /^%(IW\d+|QW\d+|MW\d+)$/
  const dwordRe = family === 'TM221' ? /^%(MD\d+|KD\d+)$/ : /^%(MD\d+|ID\d+|QD\d+)$/
  const realRe = family === 'TM221' ? /^%(MF\d+|KF\d+)$/ : /^%(MD\d+)$/
  if (dt === 'BOOL') return bitRe.test(a) ? null : 'BOOL için bit adresi gerekli'
  if (dt === 'REAL') return realRe.test(a) ? null : family === 'TM221' ? 'REAL için %MF' : 'REAL için %MD'
  if (is32(dt)) return dwordRe.test(a) ? null : '32 bit için %MD'
  return wordRe.test(a) ? null : '16 bit için %MW / %IW / %QW'
}
