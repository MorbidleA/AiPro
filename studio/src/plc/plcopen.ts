// TM241 / Machine Expert (CODESYS) için PLCopen XML (TC6 v2.00) dışa/içe aktarma.
// Machine Expert: Proje > PLCopenXML İçe Aktar ile tüm POU'lar ve GVL eklenir.
import type { DataType, PlcProject, Pou, PouKind, Tag } from '../model/types'
import { newTag, uid } from '../model/defaults'

export interface DeclVar {
  name: string
  type: string
  address?: string
  init?: string
  comment?: string
}

export interface DeclSection {
  kind: string // VAR, VAR_INPUT, VAR_OUTPUT, VAR_IN_OUT, VAR_GLOBAL, VAR_TEMP, VAR_STAT
  constant: boolean
  vars: DeclVar[]
}

export interface ParsedDecl {
  pouKind?: PouKind
  name?: string
  returnType?: string
  sections: DeclSection[]
  errors: string[]
}

/** IEC 61131-3 bildirim metnini çözer */
export function parseDeclaration(text: string): ParsedDecl {
  const res: ParsedDecl = { sections: [], errors: [] }
  const clean = text.replace(/\(\*[\s\S]*?\*\)/g, m => m.replace(/[^\n]/g, ' '))
  const lines = clean.split('\n')
  const orig = text.split('\n')
  let cur: DeclSection | null = null
  lines.forEach((raw, i) => {
    let line = raw
    let comment: string | undefined
    const ci = line.indexOf('//')
    if (ci >= 0) { comment = line.slice(ci + 2).trim(); line = line.slice(0, ci) }
    const blockComment = orig[i].match(/\(\*(.*?)\*\)/)
    if (!comment && blockComment) comment = blockComment[1].trim()
    line = line.trim()
    if (!line) return
    let m = line.match(/^(PROGRAM|FUNCTION_BLOCK|FUNCTION)\s+(\w+)(?:\s*:\s*(\w+))?/i)
    if (m) { res.pouKind = m[1].toUpperCase() as PouKind; res.name = m[2]; res.returnType = m[3]; return }
    m = line.match(/^(VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_GLOBAL|VAR_TEMP|VAR_STAT|VAR_EXTERNAL|VAR)\b\s*(CONSTANT|RETAIN|PERSISTENT)?/i)
    if (m) { cur = { kind: m[1].toUpperCase(), constant: /CONSTANT/i.test(m[2] ?? ''), vars: [] }; res.sections.push(cur); return }
    if (/^END_VAR/i.test(line)) { cur = null; return }
    if (!cur) return
    for (const stmt of line.split(';').map(s => s.trim()).filter(Boolean)) {
      const v = stmt.match(/^([\w,\s]+?)\s*(?:AT\s+(%[\w.]+))?\s*:\s*(.+?)(?:\s*:=\s*(.+))?$/i)
      if (!v) { res.errors.push(`Satır ${i + 1}: ${stmt}`); continue }
      for (const name of v[1].split(',').map(s => s.trim()).filter(Boolean)) {
        cur.vars.push({ name, address: v[2], type: v[3].trim(), init: v[4]?.trim(), comment })
      }
    }
  })
  return res
}

const ELEMENTARY = new Set(['BOOL', 'BYTE', 'WORD', 'DWORD', 'LWORD', 'SINT', 'USINT', 'INT', 'UINT', 'DINT', 'UDINT', 'LINT', 'ULINT', 'REAL', 'LREAL', 'TIME', 'DATE', 'TIME_OF_DAY', 'TOD', 'DATE_AND_TIME', 'DT', 'STRING', 'WSTRING', 'LTIME'])

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function typeXml(t: string): string {
  const T = t.trim()
  let m = T.match(/^ARRAY\s*\[(.+)\]\s*OF\s+(.+)$/i)
  if (m) {
    const dims = m[1].split(',').map(d => { const [lo, hi] = d.split('..').map(s => s.trim()); return `<dimension lower="${x(lo)}" upper="${x(hi)}" />` }).join('')
    return `<array>${dims}<baseType>${typeXml(m[2])}</baseType></array>`
  }
  m = T.match(/^(W?STRING)\s*[([]\s*(\d+)\s*[)\]]$/i)
  if (m) return m[1].toUpperCase() === 'STRING' ? `<string length="${m[2]}" />` : `<wstring length="${m[2]}" />`
  m = T.match(/^POINTER\s+TO\s+(.+)$/i)
  if (m) return `<pointer><baseType>${typeXml(m[1])}</baseType></pointer>`
  const U = T.toUpperCase()
  if (U === 'STRING') return '<string />'
  if (U === 'WSTRING') return '<wstring />'
  if (U === 'TOD') return '<TOD />'
  if (U === 'DT') return '<DT />'
  if (ELEMENTARY.has(U)) return `<${U} />`
  return `<derived name="${x(T)}" />`
}

function varXml(v: DeclVar, ind: string): string {
  let s = `${ind}<variable name="${x(v.name)}"${v.address ? ` address="${x(v.address)}"` : ''}>\n${ind}  <type>${typeXml(v.type)}</type>\n`
  if (v.init) s += `${ind}  <initialValue><simpleValue value="${x(v.init)}" /></initialValue>\n`
  if (v.comment) s += `${ind}  <documentation><xhtml xmlns="http://www.w3.org/1999/xhtml">${x(v.comment)}</xhtml></documentation>\n`
  return s + `${ind}</variable>\n`
}

const SECTION_TAG: Record<string, string> = {
  VAR: 'localVars', VAR_STAT: 'localVars', VAR_INPUT: 'inputVars', VAR_OUTPUT: 'outputVars', VAR_IN_OUT: 'inOutVars',
  VAR_TEMP: 'tempVars', VAR_EXTERNAL: 'externalVars', VAR_GLOBAL: 'globalVars',
}

function pouXml(p: Pou): string {
  const d = parseDeclaration(p.declaration)
  const kind = d.pouKind ?? p.kind
  const pouType = kind === 'PROGRAM' ? 'program' : kind === 'FUNCTION_BLOCK' ? 'functionBlock' : 'function'
  let s = `      <pou name="${x(p.name)}" pouType="${pouType}">\n        <interface>\n`
  if (kind === 'FUNCTION') s += `          <returnType>${typeXml(d.returnType ?? p.returnType ?? 'BOOL')}</returnType>\n`
  for (const sec of d.sections) {
    const tag = SECTION_TAG[sec.kind] ?? 'localVars'
    s += `          <${tag}${sec.constant ? ' constant="true"' : ''}>\n`
    sec.vars.forEach(v => { s += varXml(v, '            ') })
    s += `          </${tag}>\n`
  }
  s += `        </interface>\n        <body>\n          <ST>\n            <xhtml xmlns="http://www.w3.org/1999/xhtml">${x(p.body)}</xhtml>\n          </ST>\n        </body>\n`
  s += `        <addData />\n`
  if (p.comment) s += `        <documentation><xhtml xmlns="http://www.w3.org/1999/xhtml">${x(p.comment)}</xhtml></documentation>\n`
  return s + `      </pou>\n`
}

/** Taglerden GVL değişkenleri (AT adresli) */
export function tagsToGvl(tags: Tag[]): DeclVar[] {
  return tags.filter(t => t.name).map(t => ({ name: t.name, type: t.dataType, address: t.address || undefined, init: t.initial || undefined, comment: t.comment || undefined }))
}

export function gvlText(tags: Tag[], name = 'GVL'): string {
  const lines = tagsToGvl(tags).map(v => `\t${v.name}${v.address ? ` AT ${v.address}` : ''} : ${v.type}${v.init ? ` := ${v.init}` : ''};${v.comment ? ` // ${v.comment}` : ''}`)
  return `{attribute 'qualified_only' := 'FALSE'}\n// ${name}\nVAR_GLOBAL\n${lines.join('\n')}\nEND_VAR`
}

export function exportPlcOpen(plc: PlcProject, projectName: string): string {
  const now = new Date().toISOString().replace(/\.\d+Z$/, '')
  let s = `<?xml version="1.0" encoding="utf-8"?>\n<project xmlns="http://www.plcopen.org/xml/tc6_0200">\n`
  s += `  <fileHeader companyName="AiPro Studio" productName="CODESYS" productVersion="CODESYS V3.5" creationDateTime="${now}" />\n`
  s += `  <contentHeader name="${x(projectName)}" modificationDateTime="${now}">\n    <coordinateInfo>\n      <fbd><scaling x="1" y="1" /></fbd>\n      <ld><scaling x="1" y="1" /></ld>\n      <sfc><scaling x="1" y="1" /></sfc>\n    </coordinateInfo>\n`
  s += `    <addData>\n      <data name="http://www.3s-software.com/plcopenxml/projectinformation" handleUnknown="implementation">\n        <ProjectInformation />\n      </data>\n    </addData>\n  </contentHeader>\n`
  s += `  <types>\n    <dataTypes />\n    <pous>\n`
  plc.pous.forEach(p => { s += pouXml(p) })
  s += `    </pous>\n  </types>\n  <instances>\n    <configurations />\n  </instances>\n`
  s += `  <addData>\n    <data name="http://www.3s-software.com/plcopenxml/globalvars" handleUnknown="implementation">\n      <globalVars name="GVL">\n`
  tagsToGvl(plc.tags).forEach(v => { s += varXml(v, '        ') })
  s += `        <addData>\n          <data name="http://www.3s-software.com/plcopenxml/attributes" handleUnknown="implementation">\n            <Attributes>\n              <Attribute Name="qualified_only" Value="FALSE" />\n            </Attributes>\n          </data>\n        </addData>\n`
  s += `      </globalVars>\n    </data>\n`
  s += `    <data name="http://www.3s-software.com/plcopenxml/projectstructure" handleUnknown="discard">\n      <ProjectStructure>\n        <Object Name="GVL" />\n`
  plc.pous.forEach(p => { s += `        <Object Name="${x(p.name)}" />\n` })
  s += `      </ProjectStructure>\n    </data>\n  </addData>\n</project>\n`
  return s
}

/** POU'yu tek başına .st metni olarak (kopyala/yapıştır için) */
export function pouStText(p: Pou): string {
  const decl = p.declaration.trim().endsWith('END_VAR') || /^(PROGRAM|FUNCTION)/i.test(p.declaration.trim()) ? p.declaration : `PROGRAM ${p.name}\n${p.declaration}`
  return `${decl}\n\n(* ---- Gövde ---- *)\n${p.body}\n`
}

// ---------------- İçe aktarma ----------------
const kids = (el: Element, name: string) => Array.from(el.children).filter(c => c.localName === name)
const kid = (el: Element | undefined | null, name: string) => el ? Array.from(el.children).find(c => c.localName === name) : undefined

function readType(t: Element | undefined): string {
  const e = t?.firstElementChild
  if (!e) return 'BOOL'
  if (e.localName === 'derived') return e.getAttribute('name') ?? 'BOOL'
  if (e.localName === 'string') return e.getAttribute('length') ? `STRING(${e.getAttribute('length')})` : 'STRING'
  if (e.localName === 'wstring') return e.getAttribute('length') ? `WSTRING(${e.getAttribute('length')})` : 'WSTRING'
  if (e.localName === 'array') {
    const dims = kids(e, 'dimension').map(d => `${d.getAttribute('lower')}..${d.getAttribute('upper')}`).join(', ')
    return `ARRAY [${dims}] OF ${readType(kid(e, 'baseType'))}`
  }
  if (e.localName === 'pointer') return `POINTER TO ${readType(kid(e, 'baseType'))}`
  return e.localName
}

function readVars(el: Element): DeclVar[] {
  return kids(el, 'variable').map(v => ({
    name: v.getAttribute('name') ?? '',
    address: v.getAttribute('address') ?? undefined,
    type: readType(kid(v, 'type')),
    init: kid(kid(v, 'initialValue'), 'simpleValue')?.getAttribute('value') ?? undefined,
    comment: kid(v, 'documentation')?.textContent?.trim() || undefined,
  }))
}

const declLine = (v: DeclVar) => `\t${v.name}${v.address ? ` AT ${v.address}` : ''} : ${v.type}${v.init ? ` := ${v.init}` : ''};${v.comment ? ` // ${v.comment}` : ''}`

export interface PlcOpenImport {
  pous: Pou[]
  tags: Tag[]
  warnings: string[]
}

const DT_OK = new Set<DataType>(['BOOL', 'INT', 'UINT', 'WORD', 'DINT', 'UDINT', 'DWORD', 'REAL'])

export function importPlcOpen(xml: string): PlcOpenImport {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('XML okunamadı')
  const warnings: string[] = []
  const pous: Pou[] = []
  for (const pe of Array.from(doc.getElementsByTagNameNS('*', 'pou'))) {
    const name = pe.getAttribute('name') ?? 'POU'
    const pt = pe.getAttribute('pouType')
    const kind: PouKind = pt === 'functionBlock' ? 'FUNCTION_BLOCK' : pt === 'function' ? 'FUNCTION' : 'PROGRAM'
    const iface = kid(pe, 'interface')
    const rt = iface ? readType(kid(iface, 'returnType')) : undefined
    let decl = `${kind} ${name}${kind === 'FUNCTION' ? ` : ${rt}` : ''}\n`
    const map: Record<string, string> = { localVars: 'VAR', inputVars: 'VAR_INPUT', outputVars: 'VAR_OUTPUT', inOutVars: 'VAR_IN_OUT', tempVars: 'VAR_TEMP', externalVars: 'VAR_EXTERNAL' }
    if (iface) for (const sec of Array.from(iface.children)) {
      const k = map[sec.localName]
      if (!k) continue
      decl += `${k}${sec.getAttribute('constant') === 'true' ? ' CONSTANT' : ''}\n${readVars(sec).map(declLine).join('\n')}\nEND_VAR\n`
    }
    if (!iface || !Array.from(iface.children).some(c => map[c.localName])) decl += 'VAR\nEND_VAR\n'
    const body = kid(pe, 'body')
    const st = kid(body, 'ST')
    let code = ''
    if (st) code = (kid(st, 'xhtml') ?? st).textContent ?? ''
    else {
      const lang = body?.firstElementChild?.localName ?? '?'
      warnings.push(`${name}: ${lang} dili içe aktarılamıyor, gövde boş bırakıldı`)
      code = `(* Orijinal gövde ${lang} dilindeydi; Machine Expert'te kontrol edin *)`
    }
    pous.push({ id: uid('p'), name, kind, comment: kid(pe, 'documentation')?.textContent?.trim() ?? '', rungs: [], declaration: decl.trim(), body: code.replace(/^\n+|\s+$/g, ''), returnType: rt })
  }
  const tags: Tag[] = []
  for (const gv of Array.from(doc.getElementsByTagNameNS('*', 'globalVars'))) {
    for (const v of readVars(gv)) {
      const t = v.type.toUpperCase() as DataType
      if (!DT_OK.has(t)) { warnings.push(`GVL ${v.name}: ${v.type} tipi tag listesine alınmadı`); continue }
      tags.push(newTag(v.name, t, v.address ?? '', v.comment ?? '', { initial: v.init, hmi: !!v.address && /^%M/i.test(v.address), scada: !!v.address && /^%M/i.test(v.address) }))
    }
  }
  return { pous, tags, warnings }
}
