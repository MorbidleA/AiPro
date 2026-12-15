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
  /** BLK %TMi ... END_BLK: giriş koşulu expr, Q çıkışına bağlı çıkışlar outputs */
  block?: { operand: string }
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

/** ME Basic zamanlayıcı bloğu: BLK %TMi / <koşul> / IN / OUT_BLK / LD Q / <çıkışlar> / END_BLK */
function parseBlock(lines: string[]): ParsedRung {
  const U = lines.map(l => l.replace(/\s+/g, ' ').toUpperCase())
  const m = U[0].match(/^BLK (%TM\d+)$/)
  const iIn = U.indexOf('IN'), iOut = U.indexOf('OUT_BLK'), iEnd = U.indexOf('END_BLK')
  if (!m || iIn < 2 || iOut !== iIn + 1 || U[iOut + 1] !== 'LD Q' || iEnd !== U.length - 1 || iEnd <= iOut + 2)
    return { ok: false, error: 'Blok biçimi desteklenmiyor (BLK %TMi / koşul / IN / OUT_BLK / LD Q / çıkışlar / END_BLK)', outputs: [] }
  const cond = parseIl(lines.slice(1, iIn).join('\n'))
  if (!cond.ok || cond.outputs.length || !cond.expr) return { ok: false, error: cond.error ?? 'Zamanlayıcı giriş koşulu çözülemedi', outputs: [] }
  const out = parseIl(['LD    Q', ...lines.slice(iOut + 2, iEnd)].join('\n'))
  if (!out.ok || !out.outputs.length || out.expr?.t !== 'c') return { ok: false, error: out.error ?? 'Zamanlayıcı çıkışı çözülemedi (LD Q sonrası sadece ST/S/R)', outputs: [] }
  return { ok: true, expr: cond.expr, outputs: out.outputs, block: { operand: m[1] } }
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

/** IL basamağını merdiven SVG'sine çevirir. Çizilemiyorsa null döner. */
export function rungToSvg(il: string, res: Resolver, minCols = 6): { svg: string | null; error?: string } {
  const p = parseIl(il)
  if (!p.ok) return { svg: null, error: p.error }
  if (!p.expr && !p.outputs.length) return { svg: null, error: 'Boş basamak' }
  const ew0 = p.expr ? w(p.expr) : 0
  const ew = ew0 + (p.block ? 1 : 0)
  const eh = Math.max(p.expr ? h(p.expr) : 1, p.block ? 2 : 1)
  const outW = 2 * CW
  const cols = Math.max(ew + 1, minCols)
  const outs = p.outputs.length ? p.outputs : [{ kind: 'OP', operand: '' } as LOutput]
  const H = Math.max(eh, outs.length) * CH + 10
  const W = RAIL * 2 + cols * CW + outW
  const x0 = RAIL
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${STYLE}`
  s += `<line x1="${RAIL / 2}" y1="4" x2="${RAIL / 2}" y2="${H - 4}" class="rail"/><line x1="${W - RAIL / 2}" y1="4" x2="${W - RAIL / 2}" y2="${H - 4}" class="rail"/>`
  if (p.expr) s += drawNode(p.expr, x0, 0, res)
  if (p.block) {
    const bx = x0 + ew0 * CW, cy = CH / 2 + 6, r = res(p.block.operand)
    s += `<line x1="${bx}" y1="${cy}" x2="${bx + 14}" y2="${cy}" class="w"/><rect x="${bx + 14}" y="${cy - 18}" width="${CW - 28}" height="${CH + 20}" class="box"/>`
    s += `<line x1="${bx + CW - 14}" y1="${cy}" x2="${bx + CW}" y2="${cy}" class="w"/>`
    s += `<text x="${bx + CW / 2}" y="${cy - 22}" class="t n">${esc(clip(r.name ?? p.block.operand))}</text>`
    s += `<text x="${bx + 22}" y="${cy + 4}" class="t a" style="text-anchor:start">IN</text><text x="${bx + CW - 22}" y="${cy + 4}" class="t a" style="text-anchor:end">Q</text>`
    s += `<text x="${bx + CW / 2}" y="${cy + 30}" class="t">${esc(p.block.operand)}</text>`
  }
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
  let cond = p.expr ? ex(p.expr) : 'TRUE'
  const out: string[] = [...pre]
  if (p.block) {
    // TM221 %TMi -> TON örneği; süre (PT) ME Expert'te ayarlanmalı
    const inst = nameOf(p.block.operand).replace(/[^\w]/g, '_')
    edgeInstances.push(`${inst} : TON;`)
    warnings.push(`${p.block.operand}: TON örneği ${inst} oluşturuldu, PT süresini ayarlayın`)
    out.push(`${inst}(IN := ${cond}, PT := T#0S);`)
    cond = `${inst}.Q`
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
