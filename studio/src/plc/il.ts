// TM221 IL (Instruction List) motoru:
//  - IL basamağını seri/paralel ağaca çözer
//  - Ağacı merdiven (Ladder) SVG olarak çizer
//  - IL -> ST dönüşümü (TM221 -> TM241 taşıma)

export type LNode =
  | { t: 'c'; operand: string; neg: boolean; edge?: 'R' | 'F'; cmp?: boolean }
  | { t: 's'; items: LNode[] }
  | { t: 'p'; items: LNode[] }

export interface LOutput {
  kind: 'ST' | 'STN' | 'S' | 'R' | 'OP'
  operand: string
}

export interface ParsedRung {
  ok: boolean
  error?: string
  expr?: LNode
  outputs: LOutput[]
  /** BLK ... END_BLK fonksiyon bloğu (zamanlayıcı %TM, sayaç %C). Zamanlayıcıda expr = IN, outputs = Q çıkışları. */
  block?: BlockInfo
}

const stripComment = (l: string) => l.replace(/\(\*.*?\*\)/g, '').replace(/\/\/.*$/, '').trim()

const series = (a: LNode, b: LNode): LNode =>
  a.t === 's' ? { t: 's', items: [...a.items, b] } : { t: 's', items: [a, b] }
const parallel = (a: LNode, b: LNode): LNode =>
  a.t === 'p' ? { t: 'p', items: [...a.items, b] } : { t: 'p', items: [a, b] }

function contact(op: string, operand: string): LNode {
  const cmp = operand.startsWith('[')
  const neg = /N$/.test(op) || /N\($/.test(op)
  const base = op.replace('(', '')
  const edge = /R$/.test(base) && !/^OR$/.test(base) ? 'R' : /F$/.test(base) ? 'F' : undefined
  return { t: 'c', operand: cmp ? operand.replace(/^\[\s*|\s*\]$/g, '') : operand, neg: neg && !edge, edge, cmp }
}

export type BlockKind = 'TM' | 'C'
export interface BlockInfo {
  operand: string
  kind: BlockKind
  inputs: { pin: string; expr: LNode }[]
  outGroups: { pin: string; outputs: LOutput[] }[]
}
/** ME Basic blok pinleri (sıra = IL ve LD'deki satır sırası) */
export const BLOCK_PINS: Record<BlockKind, { in: string[]; out: string[] }> = {
  TM: { in: ['IN'], out: ['Q'] },
  C: { in: ['R', 'S', 'CU', 'CD'], out: ['E', 'D', 'F'] },
}

/** BLK %TMi|%Ci / (koşul / PIN)* / OUT_BLK / (LD PIN / çıkışlar)* / END_BLK */
function parseBlock(lines: string[]): ParsedRung {
  const fail = (error: string): ParsedRung => ({ ok: false, error, outputs: [] })
  const U = lines.map(l => l.replace(/\s+/g, ' ').trim().toUpperCase())
  const m = U[0].match(/^BLK (%TM\d+|%C\d+)$/)
  if (!m) return fail('Sadece %TM (zamanlayıcı) ve %C (sayaç) blokları destekleniyor')
  const kind: BlockKind = m[1].startsWith('%TM') ? 'TM' : 'C'
  const pins = BLOCK_PINS[kind]
  const iOut = U.indexOf('OUT_BLK')
  if (iOut < 0 || U[U.length - 1] !== 'END_BLK') return fail('OUT_BLK / END_BLK eksik')
  const inputs: BlockInfo['inputs'] = []
  let buf: string[] = []
  let last = -1
  for (let i = 1; i < iOut; i++) {
    const k = pins.in.indexOf(U[i])
    if (k < 0) { buf.push(lines[i]); continue }
    if (k <= last) return fail(`${U[i]} girişi sırası hatalı (${pins.in.join(', ')})`)
    const c = parseIl(buf.join('\n'))
    if (!c.ok || c.outputs.length || !c.expr) return fail(c.error ?? `${U[i]} girişinin koşulu çözülemedi`)
    inputs.push({ pin: U[i], expr: c.expr }); buf = []; last = k
  }
  if (buf.length || !inputs.length) return fail('Blok girişi yok veya pin adı eksik')
  const outGroups: BlockInfo['outGroups'] = []
  let i = iOut + 1
  last = -1
  while (i < U.length - 1) {
    const mm = U[i].match(/^LD (\w+)$/)
    const k = mm ? pins.out.indexOf(mm[1]) : -1
    if (k <= last) return fail(`Blok çıkışı "LD ${pins.out.join('|')}" ile başlamalı`)
    let j = i + 1
    while (j < U.length - 1 && !(/^LD (\w+)$/.test(U[j]) && pins.out.includes(U[j].slice(3)))) j++
    const o = parseIl(['LD    X', ...lines.slice(i + 1, j)].join('\n'))
    if (!o.ok || !o.outputs.length || o.expr?.t !== 'c') return fail(o.error ?? `${pins.out[k]} çıkışı çözülemedi (sadece ST/S/R)`)
    outGroups.push({ pin: pins.out[k], outputs: o.outputs }); last = k; i = j
  }
  if (!outGroups.length) return fail('Blok çıkışı yok')
  return { ok: true, expr: inputs[0].expr, outputs: outGroups.flatMap(g => g.outputs), block: { operand: m[1], kind, inputs, outGroups } }
}

export function parseIl(il: string): ParsedRung {
  const lines = il.split('\n').map(stripComment).filter(Boolean)
  if (!lines.length) return { ok: true, outputs: [] }
  if (/^BLK\s/i.test(lines[0])) return parseBlock(lines)
  let acc: LNode | null = null
  const stack: { prev: LNode; op: 'AND' | 'OR' }[] = []
  const outputs: LOutput[] = []
  for (const line of lines) {
    if (line === ')') {
      const s = stack.pop()
      if (!s || !acc) return { ok: false, error: 'Fazla ")"', outputs }
      acc = s.op === 'AND' ? series(s.prev, acc) : parallel(s.prev, acc)
      continue
    }
    let m = line.match(/^\[(.*)\]$/)
    if (m) { outputs.push({ kind: 'OP', operand: m[1].trim() }); continue }
    m = line.match(/^([A-Z_]+\(?)\s*(.*)$/i)
    if (!m) return { ok: false, error: `Anlaşılamayan satır: ${line}`, outputs }
    const op = m[1].toUpperCase()
    const arg = m[2].trim()
    if (outputs.length && !/^(ST|STN|S|R)$/.test(op)) return { ok: false, error: 'Çıkıştan sonra mantık (MPS/MPP dalları) çizilemiyor', outputs }
    switch (op) {
      case 'LD': case 'LDN': case 'LDR': case 'LDF':
        if (acc) return { ok: false, error: 'Basamak içinde ikinci LD (blok/MPS) desteklenmiyor', outputs }
        acc = contact(op, arg); break
      case 'AND': case 'ANDN': case 'ANDR': case 'ANDF':
        if (!acc) return { ok: false, error: 'LD olmadan AND', outputs }
        acc = series(acc, contact(op, arg)); break
      case 'OR': case 'ORN': case 'ORR': case 'ORF':
        if (!acc) return { ok: false, error: 'LD olmadan OR', outputs }
        acc = parallel(acc, contact(op, arg)); break
      case 'AND(': case 'OR(':
        if (!acc) return { ok: false, error: 'LD olmadan parantez', outputs }
        stack.push({ prev: acc, op: op.startsWith('AND') ? 'AND' : 'OR' })
        acc = contact('LD', arg); break
      case 'ST': case 'STN': case 'S': case 'R':
        if (!acc) return { ok: false, error: 'Koşulsuz çıkış', outputs }
        outputs.push({ kind: op, operand: arg }); break
      default:
        return { ok: false, error: `${op} komutu merdivende çizilmiyor (IL olarak korunur)`, outputs }
    }
  }
  if (stack.length) return { ok: false, error: 'Kapanmamış parantez', outputs }
  return { ok: true, expr: acc ?? undefined, outputs }
}

// ---------------- Merdiven çizimi ----------------
const CW = 110, CH = 64, RAIL = 14

const w = (n: LNode): number => n.t === 'c' ? 1 : n.t === 's' ? n.items.reduce((a, b) => a + w(b), 0) : Math.max(...n.items.map(w))
const h = (n: LNode): number => n.t === 'c' ? 1 : n.t === 's' ? Math.max(...n.items.map(h)) : n.items.reduce((a, b) => a + h(b), 0)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const clip = (s: string, n = 14) => s.length > n ? s.slice(0, n - 1) + '…' : s

export type Resolver = (operand: string) => { name?: string; address?: string }

function drawContact(n: Extract<LNode, { t: 'c' }>, x: number, y: number, res: Resolver): string {
  const cy = y + CH / 2 + 6
  const mid = x + CW / 2
  let s = ''
  if (n.cmp) {
    s += `<line x1="${x}" y1="${cy}" x2="${x + 6}" y2="${cy}" class="w"/><line x1="${x + CW - 6}" y1="${cy}" x2="${x + CW}" y2="${cy}" class="w"/>`
    s += `<rect x="${x + 6}" y="${cy - 13}" width="${CW - 12}" height="26" class="box"/>`
    s += `<text x="${mid}" y="${cy + 4}" class="t cmp">${esc(clip(n.operand, 16))}</text>`
    return s
  }
  s += `<line x1="${x}" y1="${cy}" x2="${mid - 9}" y2="${cy}" class="w"/><line x1="${mid + 9}" y1="${cy}" x2="${x + CW}" y2="${cy}" class="w"/>`
  s += `<line x1="${mid - 9}" y1="${cy - 13}" x2="${mid - 9}" y2="${cy + 13}" class="w"/><line x1="${mid + 9}" y1="${cy - 13}" x2="${mid + 9}" y2="${cy + 13}" class="w"/>`
  if (n.neg) s += `<line x1="${mid - 7}" y1="${cy + 11}" x2="${mid + 7}" y2="${cy - 11}" class="w"/>`
  if (n.edge) s += `<text x="${mid}" y="${cy + 4}" class="t e">${n.edge === 'R' ? 'P' : 'N'}</text>`
  const r = res(n.operand)
  s += `<text x="${mid}" y="${cy - 18}" class="t n">${esc(clip(r.name ?? n.operand))}</text>`
  if (r.name && r.address) s += `<text x="${mid}" y="${cy + 26}" class="t a">${esc(r.address)}</text>`
  return s
}

function drawNode(n: LNode, x: number, y: number, res: Resolver): string {
  if (n.t === 'c') return drawContact(n, x, y, res)
  let s = ''
  if (n.t === 's') {
    let cx = x
    for (const it of n.items) { s += drawNode(it, cx, y, res); cx += w(it) * CW }
    return s
  }
  const W = w(n)
  let cy = y
  const first = y + CH / 2 + 6
  let last = first
  for (const it of n.items) {
    s += drawNode(it, x, cy, res)
    const iw = w(it)
    const wy = cy + CH / 2 + 6
    if (iw < W) s += `<line x1="${x + iw * CW}" y1="${wy}" x2="${x + W * CW}" y2="${wy}" class="w"/>`
    last = wy
    cy += h(it) * CH
  }
  s += `<line x1="${x}" y1="${first}" x2="${x}" y2="${last}" class="w"/><line x1="${x + W * CW}" y1="${first}" x2="${x + W * CW}" y2="${last}" class="w"/>`
  return s
}

function drawOutput(o: LOutput, x: number, y: number, width: number, res: Resolver): string {
  const cy = y + CH / 2 + 6
  if (o.kind === 'OP') {
    return `<line x1="${x}" y1="${cy}" x2="${x + 8}" y2="${cy}" class="w"/>` +
      `<rect x="${x + 8}" y="${cy - 14}" width="${width - 8}" height="28" class="box"/>` +
      `<text x="${x + 8 + (width - 8) / 2}" y="${cy + 4}" class="t cmp">${esc(clip(o.operand, Math.floor(width / 7)))}</text>`
  }
  const mid = x + width - 70
  const r = res(o.operand)
  let s = `<line x1="${x}" y1="${cy}" x2="${mid - 12}" y2="${cy}" class="w"/>`
  s += `<path d="M${mid - 6},${cy - 13} A16,16 0 0,0 ${mid - 6},${cy + 13}" class="w f"/><path d="M${mid + 6},${cy - 13} A16,16 0 0,1 ${mid + 6},${cy + 13}" class="w f"/>`
  if (o.kind === 'S' || o.kind === 'R') s += `<text x="${mid}" y="${cy + 5}" class="t e">${o.kind}</text>`
  if (o.kind === 'STN') s += `<line x1="${mid - 7}" y1="${cy + 11}" x2="${mid + 7}" y2="${cy - 11}" class="w"/>`
  s += `<line x1="${mid + 12}" y1="${cy}" x2="${x + width}" y2="${cy}" class="w"/>`
  s += `<text x="${mid}" y="${cy - 18}" class="t n">${esc(clip(r.name ?? o.operand, 17))}</text>`
  if (r.name && r.address) s += `<text x="${mid}" y="${cy + 26}" class="t a">${esc(r.address)}</text>`
  return s
}

const STYLE = `<style>.w{stroke:#1d3557;stroke-width:2;fill:none}.f{fill:none}.rail{stroke:#1d3557;stroke-width:4}
.box{fill:#fff7e0;stroke:#b7791f;stroke-width:1.5}.t{font:12px Segoe UI,Arial,sans-serif;text-anchor:middle;fill:#1d3557}
.n{font-weight:600}.a{fill:#7b8794;font-size:11px}.e{font-weight:700;font-size:13px}.cmp{font-family:Consolas,monospace;font-size:11px}</style>`

/** Zamanlayıcı / sayaç bloğu: girişler pin satırlarında, kutu, çıkışlar pin satırlarında */
function blockSvg(b: BlockInfo, res: Resolver, minCols: number): string {
  const pins = BLOCK_PINS[b.kind]
  const rows = Math.max(pins.in.length, pins.out.length)
  const iw = Math.max(1, ...b.inputs.map(i => w(i.expr)))
  const cols = Math.max(iw + 2, minCols)
  const outW = 2 * CW
  // her pin satırı, o pindeki ifadenin yüksekliği kadar yer kaplar
  const rowH = pins.in.map(pn => { const i = b.inputs.find(x => x.pin === pn); return i ? h(i.expr) : 1 })
  const outRows = pins.out.map(pn => b.outGroups.find(g => g.pin === pn)?.outputs.length ?? 1)
  const yIn: number[] = []; let acc = 0
  for (let k = 0; k < rows; k++) { yIn.push(acc); acc += Math.max(rowH[k] ?? 1, outRows[k] ?? 1) }
  const H = acc * CH + 10
  const W = RAIL * 2 + cols * CW + outW
  const x0 = RAIL, bx = x0 + iw * CW + 20, bw = CW - 10
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${STYLE}`
  s += `<line x1="${RAIL / 2}" y1="4" x2="${RAIL / 2}" y2="${H - 4}" class="rail"/><line x1="${W - RAIL / 2}" y1="4" x2="${W - RAIL / 2}" y2="${H - 4}" class="rail"/>`
  const r = res(b.operand)
  s += `<rect x="${bx}" y="10" width="${bw}" height="${H - 20}" class="box"/>`
  s += `<text x="${bx + bw / 2}" y="${H / 2}" class="t n">${esc(clip(r.name ?? b.operand))}</text>`
  if (r.name) s += `<text x="${bx + bw / 2}" y="${H / 2 + 15}" class="t a">${esc(b.operand)}</text>`
  pins.in.forEach((pn, k) => {
    const y = yIn[k] * CH, cy = y + CH / 2 + 6
    s += `<text x="${bx + 4}" y="${cy + 4}" class="t a" style="text-anchor:start">${pn}</text>`
    const inp = b.inputs.find(x => x.pin === pn)
    if (!inp) return
    s += drawNode(inp.expr, x0, y, res)
    s += `<line x1="${x0 + w(inp.expr) * CW}" y1="${cy}" x2="${bx}" y2="${cy}" class="w"/>`
  })
  const ox = x0 + cols * CW
  pins.out.forEach((pn, k) => {
    const y = yIn[k] * CH, cy = y + CH / 2 + 6
    s += `<text x="${bx + bw - 4}" y="${cy + 4}" class="t a" style="text-anchor:end">${pn}</text>`
    const g = b.outGroups.find(x => x.pin === pn)
    if (!g) return
    s += `<line x1="${bx + bw}" y1="${cy}" x2="${ox}" y2="${cy}" class="w"/>`
    g.outputs.forEach((o, i) => { s += drawOutput(o, ox, y + i * CH, outW, res) })
    if (g.outputs.length > 1) s += `<line x1="${ox}" y1="${cy}" x2="${ox}" y2="${cy + (g.outputs.length - 1) * CH}" class="w"/>`
  })
  return s + '</svg>'
}

/** IL basamağını merdiven SVG'sine çevirir. Çizilemiyorsa null döner. */
export function rungToSvg(il: string, res: Resolver, minCols = 6): { svg: string | null; error?: string } {
  const p = parseIl(il)
  if (!p.ok) return { svg: null, error: p.error }
  if (!p.expr && !p.outputs.length) return { svg: null, error: 'Boş basamak' }
  if (p.block) return { svg: blockSvg(p.block, res, minCols) }
  const ew = p.expr ? w(p.expr) : 0
  const eh = p.expr ? h(p.expr) : 1
  const outW = 2 * CW
  const cols = Math.max(ew + 1, minCols)
  const outs = p.outputs.length ? p.outputs : [{ kind: 'OP', operand: '' } as LOutput]
  const H = Math.max(eh, outs.length) * CH + 10
  const W = RAIL * 2 + cols * CW + outW
  const x0 = RAIL
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${STYLE}`
  s += `<line x1="${RAIL / 2}" y1="4" x2="${RAIL / 2}" y2="${H - 4}" class="rail"/><line x1="${W - RAIL / 2}" y1="4" x2="${W - RAIL / 2}" y2="${H - 4}" class="rail"/>`
  if (p.expr) s += drawNode(p.expr, x0, 0, res)
  const ex = x0 + ew * CW
  const ox = x0 + cols * CW
  const cy0 = CH / 2 + 6
  s += `<line x1="${ex}" y1="${cy0}" x2="${ox}" y2="${cy0}" class="w"/>`
  outs.forEach((o, i) => {
    s += drawOutput(o, ox, i * CH, outW, res)
  })
  if (outs.length > 1) s += `<line x1="${ox}" y1="${cy0}" x2="${ox}" y2="${(outs.length - 1) * CH + cy0}" class="w"/>`
  s += '</svg>'
  return { svg: s }
}

// ---------------- IL -> ST ----------------
export interface StConvert {
  code: string
  edgeInstances: string[]
  warnings: string[]
}

/** IL basamağını ST'ye çevirir. nameOf: adres/sembolü ST tanımlayıcısına çevirir. */
export function rungToSt(il: string, nameOf: (op: string) => string, edgeCounter: { n: number }): StConvert {
  const p = parseIl(il)
  const warnings: string[] = []
  const edgeInstances: string[] = []
  if (!p.ok) {
    warnings.push(p.error ?? 'Çevrilemedi')
    return { code: `(* ÇEVRİLEMEDİ - orijinal IL:\n${il}\n*)`, edgeInstances, warnings }
  }
  const pre: string[] = []
  const cmpExpr = (e: string) => e.replace(/%[A-Z]+\d+(?:\.\d+)?(?::X\d+)?/gi, a => nameOf(a)).replace(/<>/g, '<>')
  const ex = (n: LNode, top = true): string => {
    if (n.t === 'c') {
      if (n.cmp) return `(${cmpExpr(n.operand)})`
      const id = /^(1|TRUE)$/i.test(n.operand) ? 'TRUE' : nameOf(n.operand)
      if (n.edge) {
        const inst = `${n.edge === 'R' ? 'rt' : 'ft'}_${++edgeCounter.n}`
        edgeInstances.push(`${inst} : ${n.edge === 'R' ? 'R_TRIG' : 'F_TRIG'};`)
        pre.push(`${inst}(CLK := ${id});`)
        return `${inst}.Q`
      }
      return n.neg ? `NOT ${id}` : id
    }
    const parts = n.items.map(i => ex(i, false))
    if (n.t === 's') return parts.join(' AND ')
    const j = parts.join(' OR ')
    return top ? j : `(${j})`
  }
  let cond = p.block?.kind === 'C' ? 'TRUE' : p.expr ? ex(p.expr) : 'TRUE'
  const out: string[] = [...pre]
  if (p.block?.kind === 'TM') {
    // TM221 %TMi -> TON örneği; süre (PT) ME Expert'te ayarlanmalı
    const inst = nameOf(p.block.operand).replace(/[^\w]/g, '_')
    edgeInstances.push(`${inst} : TON;`)
    warnings.push(`${p.block.operand}: TON örneği ${inst} oluşturuldu, PT süresini ayarlayın`)
    out.push(`${inst}(IN := ${cond}, PT := T#0S);`)
    cond = `${inst}.Q`
  } else if (p.block?.kind === 'C') {
    // TM221 %Ci -> CTUD: R->RESET, S->LOAD, CU, CD; D (ön ayara ulaştı) ~ CV = PV
    const inst = nameOf(p.block.operand).replace(/[^\w]/g, '_')
    edgeInstances.push(`${inst} : CTUD;`)
    warnings.push(`${p.block.operand}: CTUD örneği ${inst}; PV ön ayarını girin. E/F taşma çıkışlarının karşılığı yok.`)
    const pin = (n: string) => { const i = p.block!.inputs.find(x => x.pin === n); return i ? ex(i.expr) : 'FALSE' }
    out.push(`${inst}(CU := ${pin('CU')}, CD := ${pin('CD')}, RESET := ${pin('R')}, LOAD := ${pin('S')}, PV := 0);`)
    for (const g of p.block.outGroups) {
      const c = g.pin === 'D' ? `(${inst}.CV = ${inst}.PV)` : g.pin === 'E' ? 'FALSE (* E: alt taşma *)' : 'FALSE (* F: üst taşma *)'
      for (const o of g.outputs) {
        const t = nameOf(o.operand)
        if (o.kind === 'ST') out.push(`${t} := ${c};`)
        else if (o.kind === 'STN') out.push(`${t} := NOT ${c};`)
        else if (o.kind === 'S') out.push(`IF ${c} THEN ${t} := TRUE; END_IF`)
        else if (o.kind === 'R') out.push(`IF ${c} THEN ${t} := FALSE; END_IF`)
      }
    }
    return { code: out.join('\n'), edgeInstances, warnings }
  }
  for (const o of p.outputs) {
    const t = o.kind === 'OP' ? '' : nameOf(o.operand)
    if (o.kind === 'ST') out.push(`${t} := ${cond};`)
    else if (o.kind === 'STN') out.push(`${t} := NOT (${cond});`)
    else if (o.kind === 'S') out.push(cond === 'TRUE' ? `${t} := TRUE;` : `IF ${cond} THEN ${t} := TRUE; END_IF`)
    else if (o.kind === 'R') out.push(cond === 'TRUE' ? `${t} := FALSE;` : `IF ${cond} THEN ${t} := FALSE; END_IF`)
    else {
      const stmt = cmpExpr(o.operand).replace(/;?$/, ';')
      out.push(cond === 'TRUE' ? stmt : `IF ${cond} THEN ${stmt} END_IF`)
    }
  }
  return { code: out.join('\n'), edgeInstances, warnings }
}

/** IL içinde geçen adres/sembol operandlarını toplar */
export function ilOperands(il: string): string[] {
  const set = new Set<string>()
  for (const raw of il.split('\n')) {
    const l = stripComment(raw)
    const m = l.match(/^(?:LD|LDN|LDR|LDF|AND|ANDN|ANDR|ANDF|OR|ORN|ORR|ORF|ST|STN|S|R|AND\(|OR\(|ANDN\(|ORN\()\s+([^\s[]+)$/i)
    if (m) set.add(m[1])
    for (const a of l.match(/%[A-Z]+\d+(?:\.\d+)?(?::X\d+)?/gi) ?? []) set.add(a)
  }
  return [...set]
}
