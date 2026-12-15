// İçe aktarma: .aipro.json, .smbp (ME Basic), PLCopen .xml (Machine Expert), .csv (tag / sembol listesi)
import type { DataType, Project, Tag } from '../model/types'
import { DATA_TYPES } from '../model/types'
import { newTag } from '../model/defaults'
import { importSmbp, dataTypeOfAddress } from '../plc/smbp'
import { importPlcOpen } from '../plc/plcopen'
import { findHmi } from '../model/catalog'
import { readVdz, toBase64 } from '../hmi/vdz'

export type ImportKind = 'project' | 'smbp' | 'plcopen' | 'csv' | 'unknown'

export function detectKind(name: string, text: string): ImportKind {
  const n = name.toLowerCase()
  if (n.endsWith('.smbp') || text.includes('<ProjectDescriptor')) return 'smbp'
  if (n.endsWith('.json')) return 'project'
  if (n.endsWith('.xml') && text.includes('plcopen.org')) return 'plcopen'
  if (n.endsWith('.csv') || n.endsWith('.txt')) return 'csv'
  return 'unknown'
}

export async function readFileText(f: File): Promise<string> {
  const buf = await f.arrayBuffer()
  // UTF-8 dene, bozuksa Windows-1254 (Türkçe) kabul et
  const u = new TextDecoder('utf-8', { fatal: false }).decode(buf)
  if (!u.includes('�')) return u.replace(/^﻿/, '')
  return new TextDecoder('windows-1254').decode(buf)
}

function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/)[0] ?? ''
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch
    } else if (ch === '"') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.some(c => c.trim()))
}

/** Tag CSV'si: AiPro (Ad;Tip;Adres;..), ME Basic sembol (Address;Symbol;Comment) veya Vijeo (Name,DataType,..,DeviceAddress) */
export function importTagsCsv(text: string): { tags: Tag[]; warnings: string[] } {
  const rows = parseCsv(text)
  const warnings: string[] = []
  if (!rows.length) return { tags: [], warnings: ['Boş dosya'] }
  const h = rows[0].map(c => c.trim().toLowerCase())
  const col = (...names: string[]) => h.findIndex(c => names.includes(c))
  const iName = col('ad', 'name', 'symbol', 'sembol', 'isim')
  const iAddr = col('adres', 'address', 'deviceaddress', 'device address')
  const iType = col('tip', 'type', 'datatype', 'data type', 'veri tipi')
  const iCom = col('açıklama', 'aciklama', 'comment', 'description', 'yorum')
  if (iName < 0 || iAddr < 0) return { tags: [], warnings: ['Başlıkta Ad/Name/Symbol ve Adres/Address sütunları bulunamadı'] }
  const tags: Tag[] = []
  for (const r of rows.slice(1)) {
    const name = r[iName]?.trim()
    const addr = r[iAddr]?.trim() ?? ''
    if (!name) continue
    let dt = (iType >= 0 ? r[iType]?.trim().toUpperCase() : '') as DataType
    if (!DATA_TYPES.includes(dt)) dt = dataTypeOfAddress(addr)
    const io = /^%[IQ]/i.test(addr)
    tags.push(newTag(name.replace(/[^\w]/g, '_'), dt, addr, iCom >= 0 ? r[iCom]?.trim() ?? '' : '', { hmi: !io, scada: !io }))
  }
  return { tags, warnings }
}

/** Tag listesini isim/adres ile birleştir (aynı ad varsa günceller) */
export function mergeTags(existing: Tag[], incoming: Tag[]): Tag[] {
  const out = [...existing]
  for (const t of incoming) {
    const i = out.findIndex(x => x.name.toUpperCase() === t.name.toUpperCase() || (!!t.address && x.address.toUpperCase() === t.address.toUpperCase()))
    if (i >= 0) out[i] = { ...out[i], name: t.name, address: t.address || out[i].address, dataType: t.dataType, comment: t.comment || out[i].comment }
    else out.push(t)
  }
  return out
}

export interface ImportOutcome {
  message: string
  warnings: string[]
  apply: (draft: Project) => void
  replaceProject?: Project
}

/** Vijeo Designer Basic .vdz şablonu: model ve ekipman bilgisi okunur, dosya dışa aktarmada yamalanmak üzere saklanır */
export async function analyzeVdz(file: File): Promise<ImportOutcome> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const info = await readVdz(bytes)
  const warnings: string[] = []
  const model = info.model ?? info.targetType
  if (!model) warnings.push('Panel modeli okunamadı')
  else if (!findHmi(model)) warnings.push(`${model} katalogda yok; model alanı yine de ayarlanacak`)
  if (!info.equipments.length) warnings.push('Modbus TCP ekipmanı bulunamadı: IP yamalanamaz')
  const eq = info.equipments.map(e => `${e.equipment} ${e.ip}:${e.port} unit ${e.unitId}`).join(', ')
  return {
    message: `${file.name}: ${model ?? '?'}${eq ? ` · ${eq}` : ''} (HMI şablonu olarak saklanacak)`, warnings,
    apply: d => {
      d.hmi.vdzTemplate = toBase64(bytes)
      d.hmi.vdzTemplateName = file.name
      d.hmi.family = 'VDB'
      if (model) d.hmi.model = model
    },
  }
}

export async function analyzeImport(file: File, smbpMode: 'full' | 'template' = 'full'): Promise<ImportOutcome> {
  if (/\.vdz$/i.test(file.name)) return analyzeVdz(file)
  const text = await readFileText(file)
  const kind = detectKind(file.name, text)
  if (kind === 'project') {
    const p = JSON.parse(text) as Project
    if (p.format !== 'aipro') throw new Error('AiPro proje dosyası değil')
    return { message: `Proje "${p.name}" açılacak`, warnings: [], apply: () => {}, replaceProject: p }
  }
  if (kind === 'smbp') {
    const r = importSmbp(text)
    if (smbpMode === 'template') {
      return {
        message: `${file.name} şablon olarak yüklenecek (denetleyici ${r.plc.controller}, ${r.plc.modules?.length ?? 0} modül)`, warnings: r.warnings,
        apply: d => {
          d.plc.smbpTemplate = text
          d.plc.smbpTemplateName = file.name
          d.plc.family = 'TM221'
          d.plc.controller = r.plc.controller!
          d.plc.modules = r.plc.modules!
          if (r.plc.ethernet?.ip) d.plc.ethernet = { ...d.plc.ethernet, ip: r.plc.ethernet.ip, mask: r.plc.ethernet.mask, gateway: r.plc.ethernet.gateway }
        },
      }
    }
    return {
      message: `${file.name}: ${r.plc.pous?.length} POU, ${r.plc.pous?.reduce((a, p) => a + p.rungs.length, 0)} basamak, ${r.plc.tags?.length} sembol, ${r.plc.controller}`,
      warnings: r.warnings,
      apply: d => {
        d.plc = { ...d.plc, ...r.plc, smbpTemplateName: file.name } as Project['plc']
        if (d.name === 'Yeni Proje') d.name = r.name
        d.scada.plcHost = d.plc.ethernet.ip
      },
    }
  }
  if (kind === 'plcopen') {
    const r = importPlcOpen(text)
    return {
      message: `${file.name}: ${r.pous.length} POU, ${r.tags.length} global değişken`, warnings: r.warnings,
      apply: d => {
        if (d.plc.family !== 'TM241') { d.plc.family = 'TM241'; d.plc.controller = 'TM241CE24T'; d.plc.smbpTemplate = undefined }
        const names = new Set(r.pous.map(p => p.name.toUpperCase()))
        d.plc.pous = [...d.plc.pous.filter(p => !names.has(p.name.toUpperCase()) && (p.body.trim() || p.rungs.length === 0 ? true : false)), ...r.pous]
        d.plc.tags = mergeTags(d.plc.tags, r.tags)
      },
    }
  }
  if (kind === 'csv') {
    const r = importTagsCsv(text)
    return { message: `${file.name}: ${r.tags.length} değişken birleştirilecek`, warnings: r.warnings, apply: d => { d.plc.tags = mergeTags(d.plc.tags, r.tags) } }
  }
  throw new Error('Desteklenmeyen dosya. Desteklenen: .aipro.json, .smbp, PLCopen .xml, .csv, .vdz')
}
