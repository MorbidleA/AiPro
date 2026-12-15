// Vijeo Designer Basic ekran nesneleri (Panel/GraphicalObject) — kopyala, yeniden adlandır, taşı, değişkene bağla.
// Biçim ve yöntem, önceki çalışmadaki doğrulanmış Python araçlarından (vdzlib: tok/fix/learn/gobj/lang) taşındı.
//
// GraphicalObject = u8 02 + nesneler + u32 0 + kuyruk
// Nesne = u32 len + 16 B başlık + gövde(len): GUID(16) 03 u32 idx int16 sol,üst,sağ,alt  Z ad ...
// Nesne içindeki metinler: Z = u32 bayt uzunluğu + UTF-16 + \0, N = aynı ama \n ile biter, M = MFC CString (FF FE FF n).
// Metin uzunluğu değişince nesne uzunluğu ve iç alt blok uzunlukları yeniden hesaplanır.

export type Tok = { k: 'B'; v: Uint8Array } | { k: 'Z' | 'N' | 'M'; v: string }

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const i16 = (b: Uint8Array, o: number) => { const v = b[o] | (b[o + 1] << 8); return v & 0x8000 ? v - 0x10000 : v }
const put32 = (b: Uint8Array, o: number, v: number) => { b[o] = v & 0xff; b[o + 1] = (v >>> 8) & 0xff; b[o + 2] = (v >>> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff }
const put16 = (b: Uint8Array, o: number, v: number) => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff }
const hexOf = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!.map(x => parseInt(x, 16)))
const utf16 = (b: Uint8Array, o: number, n: number) => { let s = ''; for (let i = 0; i + 1 < n; i += 2) s += String.fromCharCode(b[o + i] | (b[o + i + 1] << 8)); return s }
const concat = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length } return out }
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

// Python str.isprintable karşılığı (yaklaşık): kontrol/biçim/ayraç karakterleri ve boşluk dışı Zs yok
const BAD = /[\p{C}\p{Zl}\p{Zp}]|[^\S ]/u
function plausible(t: string): boolean {
  const s = t.endsWith('\n') ? t.slice(0, -1) : t
  if (!s || s.includes('\0')) return false
  let ascii = 0
  for (const c of s) {
    if (c !== '\r' && c !== '\n' && c !== '\t' && BAD.test(c)) return false
    if (c.charCodeAt(0) < 128) ascii++
  }
  return ascii >= s.length * 0.7
}

function isStr(b: Uint8Array, q: number): { k: 'Z' | 'N' | 'M'; n: number; t: string } | null {
  if (b[q] === 0xff && b[q + 1] === 0xfe && b[q + 2] === 0xff) {
    let n = b[q + 3], h = 4
    if (n === 0xff) { n = b[q + 4] | (b[q + 5] << 8); h = 6 }
    if (n === 0) return { k: 'M', n: h, t: '' }
    if (q + h + 2 * n > b.length) return null
    const t = utf16(b, q + h, 2 * n)
    return plausible(t) ? { k: 'M', n: h + 2 * n, t } : null
  }
  if (q + 4 > b.length) return null
  const L = u32(b, q)
  if (L < 4 || L % 2 || L > 8000 || q + 4 + L > b.length) return null
  const t = utf16(b, q + 4, L - 2)
  const e0 = b[q + 4 + L - 2], e1 = b[q + 4 + L - 1]
  if (e0 === 0 && e1 === 0 && plausible(t)) return { k: 'Z', n: 4 + L, t }
  if (e0 === 0x0a && e1 === 0 && plausible(t)) return { k: 'N', n: 4 + L, t }
  return null
}

export function tokens(b: Uint8Array): Tok[] {
  const out: Tok[] = []
  let p = 0, q = 0
  while (q < b.length) {
    const r = isStr(b, q)
    if (r) { out.push({ k: 'B', v: b.slice(p, q) }); out.push({ k: r.k, v: r.t }); q += r.n; p = q } else q++
  }
  out.push({ k: 'B', v: b.slice(p) })
  return out
}

function encStr(k: 'Z' | 'N' | 'M', t: string): Uint8Array {
  if (k === 'M') {
    const n = t.length
    const head = n < 0xff ? Uint8Array.of(0xff, 0xfe, 0xff, n) : Uint8Array.of(0xff, 0xfe, 0xff, 0xff, n & 0xff, n >> 8)
    const body = new Uint8Array(2 * n); for (let i = 0; i < n; i++) put16(body, 2 * i, t.charCodeAt(i))
    return concat([head, body])
  }
  const s = t + (k === 'Z' ? '\0' : '\n')
  const out = new Uint8Array(4 + 2 * s.length)
  put32(out, 0, 2 * s.length)
  for (let i = 0; i < s.length; i++) put16(out, 4 + 2 * i, s.charCodeAt(i))
  return out
}
const tokBytes = (t: Tok) => t.k === 'B' ? t.v : encStr(t.k, t.v)
export const detok = (toks: Tok[]) => concat(toks.map(tokBytes))

function positions(toks: Tok[]): [number, number][] {
  const out: [number, number][] = []
  let p = 0
  for (const t of toks) { const n = tokBytes(t).length; out.push([p, p + n]); p += n }
  return out
}

const SUBG = fromHex('5f8f1e52c3a21448a903a78a52a9c720')

/** Nesne içindeki uzunluk alanları: (belirteç no, belirteç içi ofset, ek) — fix.find_lenfields */
function lenFields(toks: Tok[], topGuids: Set<string>): [number, number, number][] {
  const pos = positions(toks), b = detok(toks)
  const fields: [number, number, number][] = [[0, 0, 16]]
  toks.forEach((t, i) => {
    if (t.k !== 'B') return
    const a = pos[i][0]
    for (let o = 0; o < t.v.length - 3; o++) {
      const p = a + o
      if (p === 0) continue
      const L = u32(b, p)
      if (p + 20 <= b.length && eq(b.subarray(p + 4, p + 20), SUBG) && p + 4 + L <= b.length) fields.push([i, o, 0])
      else if (p + 36 <= b.length && topGuids.has(hexOf(b.subarray(p + 20, p + 36))) && L > 20 && L < b.length - p && eq(b.subarray(p + 4, p + 12), b.subarray(4, 12))) fields.push([i, o, 16])
    }
  })
  return fields
}

/** fn(tür, metin) → yeni metin. Uzunluk alanlarını yeniden hesaplar (fix.rewrite_object + learn.apply_lenfields). */
export function rewriteObject(obj: Uint8Array, fn: (k: 'Z' | 'N' | 'M', s: string) => string, topGuids: Set<string>): Uint8Array {
  const old = tokens(obj)
  const neu: Tok[] = old.map(t => t.k === 'B' ? { k: 'B', v: t.v.slice() } : { k: t.k, v: fn(t.k, t.v) })
  const fields = lenFields(old, topGuids)
  const pos = positions(old)
  const delta = old.map((t, i) => t.k === 'B' ? 0 : tokBytes(neu[i]).length - tokBytes(t).length)
  for (const [i, o, c] of fields) {
    const x = u32((old[i] as { v: Uint8Array }).v, o)
    const p = pos[i][0] + o, end = p + 4 + c + x
    let s = 0
    for (let j = 0; j < pos.length; j++) if (pos[j][0] >= p + 4 && pos[j][1] <= end) s += delta[j]
    put32((neu[i] as { v: Uint8Array }).v, o, x + s)
  }
  return detok(neu)
}

export interface GObj { off: number; size: number; guid: string; idx: number; rect: [number, number, number, number]; name: string }

/** GraphicalObject akışındaki üst düzey nesneler; end = sonlandırıcı u32 0'ın konumu */
export function walkObjects(g: Uint8Array): { objs: GObj[]; end: number } {
  const objs: GObj[] = []
  let p = 1
  for (;;) {
    const L = u32(g, p)
    if (L === 0) break
    const body = p + 20
    const nlen = u32(g, body + 29)
    objs.push({
      off: p, size: 20 + L, guid: hexOf(g.subarray(body, body + 16)), idx: u32(g, body + 17),
      rect: [i16(g, body + 21), i16(g, body + 23), i16(g, body + 25), i16(g, body + 27)],
      name: utf16(g, body + 33, nlen - 2),
    })
    p += 20 + L
  }
  return { objs, end: p }
}

/** Nesne tipleri (GUID öneki) */
export const OBJ_TYPES: Record<string, string> = {
  d5ce7c34: 'Switch', e2a5d55f: 'NumericDisplay', '733b9cc2': 'Image', ccb0d4cf: 'Text', '914ae63b': 'Rectangle',
  f0d93463: 'Lamp', '96999623': 'ImageDisplay', '3878213e': 'Group', '6cae3112': 'BarGraph', '2f7fc186': 'EventSummary', '0910a422': 'Ellipse',
}

// ---------------- LangManagerData metinleri (lang.parse_lang) ----------------
// ofset 0x14: sıradaki metin no, 0x87: kayıt sayısı. Kayıt: u32 no, u32 2, u32 bayt uzunluğu, metin, u8 biçim (1 → yazı tipi bloğu)
export interface LangEntry { id: number; text: string; off: number; end: number }
export function parseLang(L: Uint8Array, at = 0x87): { count: number; entries: LangEntry[]; end: number } {
  const count = u32(L, at)
  let p = at + 4
  const entries: LangEntry[] = []
  for (let i = 0; i < count; i++) {
    const s = p
    const id = u32(L, p), bl = u32(L, p + 8)
    p += 12
    const text = utf16(L, p, bl).replace(/\0+$/, '')
    p += bl
    const f = L[p]; p += 1
    if (f === 1) { p += 20; const fl = u32(L, p); p += 4 + fl; p += 12 + 1 + 4 + 4 }
    else if (f !== 0) throw new Error(`LangManagerData kaydı çözülemedi (${i})`)
    entries.push({ id, text, off: s, end: p })
  }
  return { count, entries, end: p }
}

/** Var olan bir metin kaydını yeni numarayla (ve istenirse yeni metinle) kopyalar; listenin sonuna ekler */
export function cloneLangText(L: Uint8Array, srcId: number, text?: string): { data: Uint8Array; id: number } {
  const { count, entries, end } = parseLang(L)
  const e = entries.find(x => x.id === srcId)
  if (!e) throw new Error(`Metin kaydı yok: 0x${srcId.toString(16)}`)
  const raw = L.subarray(e.off, e.end)
  const id = u32(L, 0x14)
  const bl = u32(raw, 8)
  const t = text ?? e.text
  const tb = bl || text ? encStr('Z', t).subarray(4) : new Uint8Array(0)
  const rec = new Uint8Array(12 + tb.length + raw.length - 12 - bl)
  put32(rec, 0, id); rec.set(raw.subarray(4, 8), 4); put32(rec, 8, tb.length); rec.set(tb, 12); rec.set(raw.subarray(12 + bl), 12 + tb.length)
  const out = concat([L.subarray(0, end), rec, L.subarray(end)])
  put32(out, 0x14, id + 1)
  put32(out, 0x87, count + 1)
  return { data: out, id }
}

// ---------------- panel düzenleme ----------------
export interface ObjBinding { from: { key: number; name: string } | null; to: { key: number; name: string } }

/** Değişken referanslarını değiştirir: {T,2:1.k,Ad}[.{T,…}]*, TagDB.Ad[.…], "Ad\n" */
export function bindText(s: string, oldPath: string, oldRef: string, newName: string, newKey: number): string {
  if (!oldPath) return s
  let r = s.split(oldRef).join(`{T,2:1.${newKey},${newName}}`)
  r = r.split(`TagDB.${oldPath}`).join(`TagDB.${newName}`)
  if (r === oldPath) r = newName
  return r
}

/** Nesnedeki ilk değişken referansı: tam metin ve noktalı yol */
export function objectRef(obj: Uint8Array): { ref: string; path: string } | null {
  for (const t of tokens(obj)) {
    if (t.k !== 'Z') continue
    const m = t.v.match(/\{T,2:[^}]*\}(?:\.\{T,\d+:[^}]*\})*/)
    if (m) return { ref: m[0], path: [...m[0].matchAll(/\{T,\d+:[^,}]*,([^}]*)\}/g)].map(x => x[1]).join('.') }
  }
  return null
}

export interface ObjSpec {
  /** şablondaki örnek nesnenin adı (ör. Switch01) */
  proto: string
  /** yeni nesne adı; boşsa tipten üretilir (Switch02 …) */
  name?: string
  x: number
  y: number
  w: number
  h: number
  /** bağlanacak değişken */
  bind?: { name: string; key: number }
  /** nesnenin metni (Text) */
  text?: string
}

export interface PanelEdit {
  g: Uint8Array
  wo: Uint8Array
  lang: Uint8Array
  /** tüm panellerdeki üst düzey nesne GUID'leri (iç içe nesne uzunlukları için) */
  topGuids: Set<string>
  /** örnek nesneler: ad → bayt */
  protos: Map<string, Uint8Array>
}

const WO_MAXIDX = 98

/** Panele nesneler ekler. Dönen: yeni GraphicalObject, WindowObject, LangManagerData ve uyarılar */
export function addObjects(ed: PanelEdit, specs: ObjSpec[]): { g: Uint8Array; wo: Uint8Array; lang: Uint8Array; added: string[]; warnings: string[] } {
  const warnings: string[] = [], added: string[] = []
  const { objs, end } = walkObjects(ed.g)
  const names = new Set(objs.map(o => o.name))
  let maxIdx = Math.max(u32(ed.wo, WO_MAXIDX), ...objs.map(o => o.idx), 0)
  let lang = ed.lang
  const langIds = new Set(parseLang(lang).entries.map(e => e.id))
  const parts: Uint8Array[] = []
  for (const sp of specs) {
    const src = ed.protos.get(sp.proto)
    if (!src) { warnings.push(`HMI: şablonda "${sp.proto}" örnek nesnesi yok`); continue }
    const base = sp.proto.replace(/\d+$/, '')
    let name = sp.name && !names.has(sp.name) ? sp.name : ''
    for (let i = 1; !name; i++) { const n = `${base}${String(i).padStart(2, '0')}`; if (!names.has(n)) name = n }
    names.add(name)
    const srcName = utf16(src, 20 + 33, u32(src, 20 + 29) - 2)
    const ref = objectRef(src)
    if (sp.bind && !ref) warnings.push(`HMI: "${sp.proto}" değişkene bağlı değil; ${name} bağlanamadı`)
    let nb = rewriteObject(src, (_k, s) => {
      if (s === srcName) return name
      if (sp.bind && ref) return bindText(s, ref.path, ref.ref, sp.bind.name, sp.bind.key)
      return s
    }, ed.topGuids)
    nb = nb.slice()
    maxIdx++
    put32(nb, 20 + 17, maxIdx)
    put16(nb, 20 + 21, sp.x); put16(nb, 20 + 23, sp.y); put16(nb, 20 + 25, sp.x + sp.w - 1); put16(nb, 20 + 27, sp.y + sp.h - 1)
    // metin kayıtları: nesnede tek geçen her metin numarası yeni kayda kopyalanır
    for (let o = 20 + 33; o + 4 <= nb.length; o++) {
      const v = u32(nb, o)
      if (v < 0x10 || !langIds.has(v)) continue
      let n = 0
      for (let q = 0; q + 4 <= nb.length; q++) if (u32(nb, q) === v) n++
      if (n !== 1) continue
      const c = cloneLangText(lang, v, sp.text)
      lang = c.data; langIds.add(c.id)
      put32(nb, o, c.id)
      o += 3
    }
    if (u32(nb, 0) !== nb.length - 20) throw new Error(`${name}: nesne uzunluğu tutarsız`)
    parts.push(nb)
    added.push(name)
  }
  const g = concat([ed.g.subarray(0, end), ...parts, ed.g.subarray(end)])
  const wo = ed.wo.slice()
  put32(wo, WO_MAXIDX, maxIdx)
  return { g, wo, lang, added, warnings }
}

export { u32 as readU32 }
