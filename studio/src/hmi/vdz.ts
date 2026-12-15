// Vijeo Designer / Vijeo Designer Basic proje dosyası (.vdz)
// .vdz = ZIP { Project.SwxCF (OLE bileşik belge), DataFilesBackup\... }
// SwxCF içindeki akışların çoğu ikili MFC serileştirmesidir. Güvenle değiştirilebilen kısım:
//   Targets/Target N/Component 2/DriverX/EquipmentY/ProtocolConfig
//   = int32 sürüm, int32 bayt uzunluğu, UTF-16 metin "[4]T:0:<IP>:<port>:<unitId>:...\0", kalan baytlar
import JSZip from 'jszip'
import { OleFile } from './olepatch'
import { addObjects, objectRef, OBJ_TYPES, walkObjects, type ObjSpec } from './vdzobj'

export interface VdzEquipment {
  path: string
  driver: string
  equipment: string
  ip: string
  port: number
  unitId: number
  raw: string
}

export interface VdzInfo {
  model?: string
  targetType?: string
  equipments: VdzEquipment[]
  variablesHint: number
}

const SWX = /\.SwxCF$/i

async function openVdz(data: ArrayBuffer | Uint8Array) {
  const zip = await JSZip.loadAsync(data)
  const name = Object.keys(zip.files).find(n => SWX.test(n))
  if (!name) throw new Error('.vdz içinde Project.SwxCF bulunamadı')
  const ole = new OleFile(await zip.file(name)!.async('uint8array'))
  return { zip, name, ole }
}

const u16 = (b: Uint8Array, off: number, nbytes: number) => {
  let s = ''
  for (let i = off; i + 1 < off + nbytes; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8))
  return s
}

function parseProtocol(content: Uint8Array) {
  const dv = new DataView(content.buffer, content.byteOffset, content.byteLength)
  const version = dv.getInt32(0, true)
  const n = dv.getInt32(4, true)
  if (n <= 0 || 8 + n > content.length) return null
  const text = u16(content, 8, n).replace(/\0+$/, '')
  return { version, n, text, rest: content.slice(8 + n) }
}

function buildProtocol(version: number, text: string, rest: Uint8Array) {
  const str = text + '\0'
  const out = new Uint8Array(8 + str.length * 2 + rest.length)
  const dv = new DataView(out.buffer)
  dv.setInt32(0, version, true)
  dv.setInt32(4, str.length * 2, true)
  for (let i = 0; i < str.length; i++) dv.setUint16(8 + i * 2, str.charCodeAt(i), true)
  out.set(rest, 8 + str.length * 2)
  return out
}

/** Sadece "Model_HMIET6400" gibi okunabilir alanları bulmak için */
function findUtf16(b: Uint8Array, re: RegExp): string | undefined {
  const s = u16(b, 0, b.length - (b.length % 2))
  const s2 = b.length > 1 ? u16(b, 1, b.length - 1 - ((b.length - 1) % 2)) : ''
  return (s.match(re) ?? s2.match(re))?.[1]
}

export async function readVdz(data: ArrayBuffer | Uint8Array): Promise<VdzInfo> {
  const { ole } = await openVdz(data)
  const equipments: VdzEquipment[] = []
  let model: string | undefined, targetType: string | undefined, variablesHint = 0
  for (const p of ole.streams.keys()) {
    if (/\/ProtocolConfig$/.test(p)) {
      const pr = parseProtocol(ole.read(p))
      const f = pr?.text.split(':')
      if (pr && f && f.length >= 5 && /^\d+\.\d+\.\d+\.\d+$/.test(f[2])) {
        const m = p.match(/\/(Driver\d+)\/(Equipment\d+)\//)
        equipments.push({ path: p, driver: m?.[1] ?? '', equipment: m?.[2] ?? '', ip: f[2], port: +f[3], unitId: +f[4], raw: pr.text })
      }
    }
    if (/PrimaryTarget\/Document$/.test(p)) {
      const c = ole.read(p)
      model = findUtf16(c, /Model_(HMI[A-Z0-9]+)/)
      targetType = findUtf16(c, /Target_(HMI[A-Z0-9]+)/)
    }
    if (p === 'Services/TagDatabase') variablesHint = ole.streams.get(p)!.size
  }
  return { model, targetType, equipments, variablesHint }
}

export type VdzVarType = 'BOOL' | 'INT' | 'DINT' | 'REAL' | 'Integer'

export interface VdzVariable {
  name: string
  type: VdzVarType
  /** Modbus ekipman adresi: %M0, %MW10, %MD20, %MF30 */
  address: string
}

export interface VdzPatch {
  ip: string
  port: number
  unitId: number
  /** Eklenecek dış (External) değişkenler; şablondaki ilk Modbus ekipmanına bağlanır */
  variables?: VdzVariable[]
  /** Panel1'e eklenecek ekran nesneleri (şablondaki örnek nesnelerden kopyalanır) */
  objects?: VdzObject[]
  /** Vijeo'da görünen proje adı = ZIP içindeki <ad>.SwxCF dosya adı */
  projectName?: string
}

/** Vijeo proje adı: harf/rakam/alt çizgi, Türkçe harfler ASCII'ye çevrilir */
export function vdzProjectName(s: string): string {
  const tr: Record<string, string> = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' }
  let n = s.replace(/[çÇğĞıİöÖşŞüÜ]/g, c => tr[c]).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32)
  if (!n) n = 'Project'
  if (!/^[A-Za-z]/.test(n)) n = 'P_' + n
  return n
}

export interface VdzPatchResult {
  data: Uint8Array
  changed: number
  added: string[]
  objects: string[]
  warnings: string[]
}

// ---------- ikili yardımcılar ----------
const i32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getInt32(o, true)
const setI32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).setInt32(o, v, true)
const hex = (h: string) => Uint8Array.from(h.replace(/\s+/g, '').match(/../g)!.map(x => parseInt(x, 16)))
function indexOf(b: Uint8Array, pat: Uint8Array, from = 0): number {
  outer: for (let i = from; i <= b.length - pat.length; i++) {
    for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat[j]) continue outer
    return i
  }
  return -1
}
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
class W {
  private parts: number[] = []
  i32(v: number) { this.parts.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff); return this }
  f64(v: number) { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); this.parts.push(...b); return this }
  u16s(s: string) { for (const c of s) { const k = c.charCodeAt(0); this.parts.push(k & 0xff, k >> 8) } return this }
  bytes(b: Uint8Array) { this.parts.push(...b); return this }
  get out() { return Uint8Array.from(this.parts) }
}

// MFC CMap<int,...> karma fonksiyonu (HashKey<int>): kayıtlar kova sırasıyla (0..P-1), kova içinde eskiden yeniye serileştirilir
const mfcHash = (k: number) => {
  const q = Math.floor(k / 127773), r = k % 127773
  let h = 16807 * r - 2836 * q
  if (h < 0) h += 2147483647
  return h
}
/** Var olan sıradan karma tablosu boyunu (kova sayısı) bulur; bulunamazsa 0 */
function detectBuckets(ids: number[]): number {
  for (let P = 5; P < 2000; P++) {
    let ok = true
    for (let i = 1; i < ids.length && ok; i++) {
      const a = mfcHash(ids[i - 1]) % P, b = mfcHash(ids[i]) % P
      ok = a < b || (a === b && ids[i - 1] < ids[i])
    }
    if (ok) return P
  }
  return 0
}

// ---------- Services/NameServer: isim -> kimlik tablosu ----------
// Değişkenlerin kapsamı: u16 adet + { int32 kimlik, int32 bayt uzunluğu, UTF-16 ad + \0 }. Akışın son int32'si = sıradaki kimlik.
function nameScope(ns: Uint8Array) {
  for (let p = 0; p + 2 < ns.length; p++) {
    const c = ns[p] | (ns[p + 1] << 8)
    if (c < 1 || c > 5000) continue
    let o = p + 2, ok = true
    const names: string[] = []
    for (let k = 0; k < c; k++) {
      if (o + 8 > ns.length) { ok = false; break }
      const len = i32(ns, o + 4)
      if (len < 4 || len > 512 || len % 2 || o + 8 + len > ns.length || ns[o + 8 + len - 2] || ns[o + 8 + len - 1]) { ok = false; break }
      names.push(u16(ns, o + 8, len - 2))
      o += 8 + len
    }
    if (ok && names.includes('_CurPanelID')) {
      let q = p + 2, maxId = 0
      const entries: { id: number; at: number }[] = []
      for (let k = 0; k < c; k++) { const id = i32(ns, q); entries.push({ id, at: q }); maxId = Math.max(maxId, id); q += 8 + i32(ns, q + 4) }
      return { countAt: p, end: o, names, maxId, entries, buckets: detectBuckets(entries.map(e => e.id)) }
    }
  }
  return null
}

// ---------- LangManagerData: metin kayıtları (her değişkenin boş açıklama metni) ----------
const LANG_ENTRY_TAIL = hex('02000000 00000000 01 04000000 00000000 00000000 edffffff 90010000 0c000000 41007200690061006c000000 0d000000 08000000 0a000000 00 edffffff 04000000')
const LANG_SIG = hex('02000000 00000000 01 04000000')
const langRank = (k: number) => ((k % 43) * 12) % 43 // kayıt sırası (MFC karma tablosu, 43 kova) — gözlenen düzen

// ---------- Services/TagDatabase ----------
const REC = hex('da50ed1c')
const REC_END = hex('da50ed1c da50ed1c')
const CLS_VAR = hex('a50f0000 efefefef')

function varRecord(rid: number, v: VdzVariable, nameId: number, langId: number, link: number[]): Uint8Array {
  const props: [number, number, (w: W) => void][] = []
  const int = (id: number, t: number, val: number) => props.push([id, t, w => w.i32(val)])
  const dbl = (id: number, val: number) => props.push([id, 5, w => w.f64(val)])
  const code = { BOOL: 1, INT: 8, DINT: 10, REAL: 2, Integer: 7 }[v.type]
  if (v.type !== 'BOOL') int(0x01, 1, code)
  int(0x02, 1, v.type === 'BOOL' ? 8 : code)
  int(0x04, 0x10, nameId)
  if (v.type === 'REAL') {
    dbl(0x08, 0)
    for (const id of [0x15, 0x16, 0x18, 0x1a, 0x1c, 0x1e, 0x20, 0x21, 0x23, 0x25]) dbl(id, 0)
  } else if (v.type !== 'BOOL') int(0x08, 3, 0)
  props.push([0x2b, 4, w => w.i32(v.address.length).u16s(v.address)])
  if (v.type === 'BOOL' || v.type === 'INT' || v.type === 'DINT') int(0x2f, 0x0e, 0)
  if (v.type === 'DINT') int(0x30, 0x0f, 1)
  if (v.type === 'REAL') { dbl(0x37, 0); dbl(0x38, 100); dbl(0x39, 0); dbl(0x3a, 100) }
  props.push([0x4f, 0x14, w => { w.i32(link.length); link.forEach(x => w.i32(x)) }])
  int(0x64, 6, langId)
  const w = new W().bytes(REC).i32(rid).bytes(CLS_VAR).i32(props.length + 1)
  for (const [id, t, f] of props) { w.i32(id).i32(t); f(w) }
  return w.i32(0).i32(0).out
}

function findRecEnd(tag: Uint8Array): number {
  for (let o = indexOf(tag, REC_END); o >= 0; o = indexOf(tag, REC_END, o + 1)) if (indexOf(tag.subarray(o + 12, o + 20), REC_END) === 0) return o
  return -1
}

/** Dış (adresli) değişken kayıtları: DA50ED1C <kayıt no> A50F0000 EFEFEFEF ... ve 0x2B adres özelliği */
function varRecords(tag: Uint8Array): { rid: number; rec: Uint8Array; address: string; nameId: number }[] {
  const end = findRecEnd(tag)
  const out: { rid: number; rec: Uint8Array; address: string; nameId: number }[] = []
  for (let o = indexOf(tag, REC); o >= 0 && o < end; o = indexOf(tag, REC, o + 4)) {
    if (indexOf(tag.subarray(o + 8, o + 16), CLS_VAR) !== 0) continue
    const next = indexOf(tag, REC, o + 4)
    const rec = tag.subarray(o, next < 0 ? end : Math.min(next, end))
    const a = indexOf(rec, hex('2b000000 04000000')), n = indexOf(rec, hex('04000000 10000000'))
    if (a < 0 || n < 0) continue
    out.push({ rid: i32(rec, 4), rec, address: u16(rec, a + 12, i32(rec, a + 8) * 2), nameId: i32(rec, n + 8) })
  }
  return out
}

/** Var olan değişken kayıtlarından 0x4F (ekipman/tarama grubu bağı) değerini okur */
function readLink(rec: Uint8Array): number[] | null {
  const o = indexOf(rec, hex('4f000000 14000000'))
  if (o < 0) return null
  const n = i32(rec, o + 8)
  if (n < 1 || n > 16) return null
  return Array.from({ length: n }, (_, k) => i32(rec, o + 12 + k * 4))
}

const ADDR_RE: Record<VdzVarType, RegExp> = { BOOL: /^%M\d+$/, INT: /^%MW\d+$/, DINT: /^%MD\d+$/, REAL: /^%MF\d+$/, Integer: /^%MW\d+$/ }

function addVariables(ole: OleFile, vars: VdzVariable[], updates: Map<string, Uint8Array>, warnings: string[]): string[] {
  const P_NS = 'Services/NameServer', P_TAG = 'Services/TagDatabase'
  const P_LANG = [...ole.streams.keys()].find(p => /\/LangManager\/LangManagerData$/.test(p))
  if (!ole.streams.has(P_NS) || !ole.streams.has(P_TAG) || !P_LANG) { warnings.push('HMI: .vdz içinde değişken tabloları bulunamadı'); return [] }
  const get = (p: string) => updates.get(p) ?? ole.read(p)
  let ns = get(P_NS), tag = get(P_TAG), lang = get(P_LANG)

  const scope = nameScope(ns)
  // Kayıt listesi: [sistem değişkeni grupları] ... son grup sonunda "DA DA <sıradaki kayıt no> DA DA" (ardından sonraki bölüm)
  const recEnd = findRecEnd(tag)
  if (!scope || recEnd < 0) {
    warnings.push('HMI: .vdz değişken tablosu çözülemedi; değişkenleri CSV ile içe aktarın')
    return []
  }
  // kayıt sayısı alanı: ilk değişken kaydının 8 bayt önü; liste sonuna kadarki kayıt adediyle tutarlı olmalı
  // kayıt sayısı alanı: FFFFFFFF <adet> 01000000 A50F0000 EFEFEFEF (listenin ilk kaydı, no 1, işaretsiz)
  const head = indexOf(tag, hex('01000000 a50f0000 efefefef'), 0)
  let countAt = -1
  for (let o = head; o >= 0 && o < recEnd; o = indexOf(tag, hex('01000000 a50f0000 efefefef'), o + 1)) if (i32(tag, o - 8) === -1) { countAt = o - 4; break }
  const recCount = countAt >= 0 ? i32(tag, countAt) : -1
  if (recCount < 1 || recCount >= i32(tag, recEnd + 8)) {
    warnings.push('HMI: .vdz değişken sayısı alanı bulunamadı; değişkenleri CSV ile içe aktarın')
    return []
  }
  const link = varRecords(tag).map(r => readLink(r.rec)).filter(Boolean).pop() ?? [86, 7, 1]
  // metin kayıtları
  const langStarts: { key: number; at: number }[] = []
  for (let o = indexOf(lang, LANG_SIG); o >= 0; o = indexOf(lang, LANG_SIG, o + 1)) langStarts.push({ key: i32(lang, o - 4), at: o - 4 })
  const nameLen = i32(lang, 105)
  const cntAt = 109 + nameLen + 6
  if (!langStarts.length || nameLen < 2 || nameLen > 200 || cntAt + 4 > lang.length || i32(lang, 20) <= i32(lang, cntAt)) {
    warnings.push('HMI: .vdz metin tablosu çözülemedi; değişkenleri CSV ile içe aktarın')
    return []
  }

  const existing = new Set(scope.names.map(n => n.toLowerCase()))
  const ok: VdzVariable[] = []
  for (const v of vars) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v.name)) warnings.push(`HMI: "${v.name}" Vijeo değişken adı olarak geçersiz, atlandı`)
    else if (existing.has(v.name.toLowerCase())) warnings.push(`HMI: "${v.name}" şablonda zaten var, atlandı`)
    else if (!ADDR_RE[v.type].test(v.address)) warnings.push(`HMI: "${v.name}" (${v.type}) adresi ${v.address} Modbus ekipmanında desteklenmiyor, atlandı`)
    else { ok.push(v); existing.add(v.name.toLowerCase()) }
  }
  if (!ok.length) return []

  // akış sonundaki sayaç = son kullanılan ad no
  let nameId = Math.max(i32(ns, ns.length - 4), scope.maxId) + 1
  let rid = i32(tag, recEnd + 8)
  let langId = i32(lang, 20)
  const nsAdd: Uint8Array[] = [], recs: Uint8Array[] = [], langAdd: { key: number; b: Uint8Array }[] = []
  for (const v of ok) {
    const nm = v.name + '\0'
    nsAdd.push(new W().i32(nameId).i32(nm.length * 2).u16s(nm).out)
    recs.push(varRecord(rid, v, nameId, langId, link))
    const lb = new Uint8Array(4 + LANG_ENTRY_TAIL.length); setI32(lb, 0, langId); lb.set(LANG_ENTRY_TAIL, 4)
    langAdd.push({ key: langId, b: lb })
    nameId++; rid++; langId++
  }
  // NameServer
  const nc = ns[scope.countAt] | (ns[scope.countAt + 1] << 8)
  {
    // Vijeo'nun yazdığı gibi karma sırasına göre araya ekle (tablo boyu çözülemezse sona)
    const P = scope.buckets
    const key = (id: number) => P ? (mfcHash(id) % P) * 1e7 + id : id
    const pieces: Uint8Array[] = []
    let last = scope.countAt + 2
    pieces.push(ns.slice(0, last))
    const adds = nsAdd.map(b => ({ id: i32(b, 0), b })).sort((x, y) => key(x.id) - key(y.id))
    for (const e of adds) {
      const before = P ? scope.entries.find(x => key(x.id) > key(e.id)) : undefined
      const at = before ? before.at : scope.end
      if (at > last) { pieces.push(ns.slice(last, at)); last = at }
      pieces.push(e.b)
    }
    pieces.push(ns.slice(last))
    ns = concat(pieces)
  }
  ns[scope.countAt] = (nc + ok.length) & 0xff; ns[scope.countAt + 1] = (nc + ok.length) >> 8
  setI32(ns, ns.length - 4, nameId - 1)
  // TagDatabase
  tag = concat([tag.slice(0, recEnd), ...recs, tag.slice(recEnd)])
  const endAt = recEnd + recs.reduce((a, r) => a + r.length, 0)
  setI32(tag, endAt + 8, rid)
  setI32(tag, 4, tag.length - 9)
  // listenin başındaki toplam kayıt sayısı: <adet> <kayıt no 1> A50F0000 EFEFEFEF (ilk kayıtta DA50ED1C yok)
  setI32(tag, countAt, recCount + ok.length)
  // LangManagerData: karma sırasına göre araya ekle
  const rank = (k: number) => langRank(k) * 1e6 + k
  const pieces: Uint8Array[] = []
  let last = 0
  const sorted = [...langAdd].sort((a, b) => rank(a.key) - rank(b.key))
  for (const e of sorted) {
    const before = langStarts.find(s => rank(s.key) > rank(e.key)) ?? langStarts[langStarts.length - 1]
    if (before.at > last) { pieces.push(lang.slice(last, before.at)); last = before.at }
    pieces.push(e.b)
  }
  pieces.push(lang.slice(last))
  lang = concat(pieces)
  setI32(lang, 20, langId)
  setI32(lang, cntAt, i32(lang, cntAt) + ok.length)

  updates.set(P_NS, ns); updates.set(P_TAG, tag); updates.set(P_LANG, lang)
  return ok.map(v => v.name)
}

/**
 * Şablon .vdz'yi yamalar: Modbus ekipmanlarının IP / port / Unit ID'si ve (istenirse) yeni değişkenler.
 * Değişken eklenmezse OLE dosyası yerinde yamalanır; eklenirse akışlar büyüdüğü için yeniden kurulur.
 */
export async function patchVdz(data: ArrayBuffer | Uint8Array, patch: VdzPatch): Promise<VdzPatchResult> {
  const { zip, name, ole } = await openVdz(data)
  let changed = 0
  const warnings: string[] = []
  const updates = new Map<string, Uint8Array>()
  for (const p of [...ole.streams.keys()].filter(p => /\/ProtocolConfig$/.test(p))) {
    const pr = parseProtocol(ole.read(p))
    if (!pr) continue
    const f = pr.text.split(':')
    if (f.length < 5 || !/^\d+\.\d+\.\d+\.\d+$/.test(f[2])) continue
    f[2] = patch.ip; f[3] = String(patch.port); f[4] = String(patch.unitId)
    updates.set(p, buildProtocol(pr.version, f.join(':'), pr.rest))
    changed++
  }
  const added = patch.variables?.length ? addVariables(ole, patch.variables, updates, warnings) : []
  const objects = patch.objects?.length ? addScreenObjects(ole, patch.objects, updates, warnings) : []
  let swx: Uint8Array
  if (added.length || objects.length) swx = ole.rebuild(updates)
  else {
    for (const [p, b] of updates) ole.write(p, b)
    swx = ole.b
  }
  // ZIP'i aynı giriş adları ve sırasıyla yeniden kur (ters bölü yolları korunur)
  const nz = new JSZip()
  for (const [n, f] of Object.entries(zip.files)) {
    const outName = n === name && patch.projectName ? n.replace(/[^\\/]*\.SwxCF$/i, vdzProjectName(patch.projectName) + '.SwxCF') : n
    nz.file(outName, n === name ? swx : await f.async('uint8array'), { date: f.date, dir: f.dir, binary: true })
  }
  const zdata = await nz.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return { data: zdata, changed, added, objects, warnings }
}

function varTable(ns: Uint8Array, tag: Uint8Array) {
  const ids = new Map<number, string>()
  const sc = nameScope(ns)
  if (sc) {
    let o = sc.countAt + 2
    for (const n of sc.names) { ids.set(i32(ns, o), n); o += 8 + i32(ns, o + 4) }
  }
  return varRecords(tag).map(r => ({ name: ids.get(r.nameId) ?? '?', address: r.address, key: r.rid }))
}

/** .vdz'deki dış değişkenleri listeler (ad, adres) */
export async function listVdzVariables(data: ArrayBuffer | Uint8Array): Promise<{ name: string; address: string }[]> {
  const { ole } = await openVdz(data)
  return varTable(ole.read('Services/NameServer'), ole.read('Services/TagDatabase')).map(({ name, address }) => ({ name, address }))
}

/** .vdz'deki ekran nesneleri (panel, ad, tip, konum, bağlı değişken) */
export async function listVdzObjects(data: ArrayBuffer | Uint8Array) {
  const { ole } = await openVdz(data)
  const out: { panel: string; name: string; type: string; rect: [number, number, number, number]; bind: string | null }[] = []
  for (const p of ole.streams.keys()) {
    const m = p.match(/BasePanelsList\/(Panel\d+)\/GraphicalObject$/)
    if (!m) continue
    const g = ole.read(p)
    for (const o of walkObjects(g).objs) out.push({ panel: m[1], name: o.name, type: OBJ_TYPES[o.guid.slice(0, 8)] ?? o.guid.slice(0, 8), rect: o.rect, bind: objectRef(g.subarray(o.off, o.off + o.size))?.path ?? null })
  }
  return out
}

/** Ekrana eklenecek nesne: şablondaki örnek nesneden kopyalanır */
export interface VdzObject {
  proto: string
  name?: string
  x: number
  y: number
  w: number
  h: number
  /** bağlanacak değişken adı (şablonda var olan ya da bu dışa aktarmada eklenen) */
  variable?: string
  text?: string
}

function addScreenObjects(ole: OleFile, objects: VdzObject[], updates: Map<string, Uint8Array>, warnings: string[]): string[] {
  const get = (p: string) => updates.get(p) ?? ole.read(p)
  const panels = [...ole.streams.keys()].filter(p => /BasePanelsList\/Panel\d+\/GraphicalObject$/.test(p)).sort()
  const P_LANG = [...ole.streams.keys()].find(p => /\/LangManager\/LangManagerData$/.test(p))
  if (!panels.length || !P_LANG) { warnings.push('HMI: .vdz içinde ekran bulunamadı'); return [] }
  const topGuids = new Set<string>(), protos = new Map<string, Uint8Array>()
  for (const p of panels) {
    const g = ole.read(p)
    for (const o of walkObjects(g).objs) {
      topGuids.add(o.guid)
      if (!protos.has(o.name)) protos.set(o.name, g.slice(o.off, o.off + o.size))
    }
  }
  const vars = new Map(varTable(get('Services/NameServer'), get('Services/TagDatabase')).map(v => [v.name.toLowerCase(), v]))
  const specs: ObjSpec[] = []
  for (const o of objects) {
    const v = o.variable ? vars.get(o.variable.toLowerCase()) : undefined
    if (o.variable && !v) { warnings.push(`HMI: nesne değişkeni "${o.variable}" .vdz'de yok, nesne bağsız eklendi`) }
    specs.push({ proto: o.proto, name: o.name, x: o.x, y: o.y, w: o.w, h: o.h, text: o.text, bind: v ? { name: v.name, key: v.key } : undefined })
  }
  const P_G = panels[0], P_WO = P_G.replace(/GraphicalObject$/, 'WindowObject')
  const r = addObjects({ g: get(P_G), wo: get(P_WO), lang: get(P_LANG), topGuids, protos }, specs)
  warnings.push(...r.warnings)
  if (r.added.length) { updates.set(P_G, r.g); updates.set(P_WO, r.wo); updates.set(P_LANG, r.lang) }
  return r.added
}

export const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
