// IL basamağı -> Machine Expert Basic merdiven ızgarası (LadderElements)
// Gerçek ME Basic dosyasından öğrenilen kurallar (docs/bilgi/formatlar.md):
//  - Izgara 15 sütun (0..14), bobinler 14. sütunda, işlem bloğu 13-14, karşılaştırma bloğu 2 hücre.
//  - ChosenConnection bayrakları "Up, Down, Left, Right" sırasıyla yazılır.
//    Dikey bağlantı hücrenin SAĞ kenarındadır: üst hücrede Down, alttakinde Up.
//  - Boş hücre üzerinden geçen dikey: VerticalLine; yatay dolgu: Line.
// Desteklenmeyen yapılar (kenar F, STN, MPS/MPP, blok komutları) için null döner -> basamak IL kalır.
import { parseIl, type LNode, type LOutput } from './il'

export type Conn = 'Up' | 'Down' | 'Left' | 'Right'
export interface LadderCell {
  type: string
  row: number
  col: number
  conn: Set<Conn>
  descriptor?: string
  comparison?: string
  operation?: string
}

const ORDER: Conn[] = ['Up', 'Down', 'Left', 'Right']
export const connText = (c: Set<Conn>) => ORDER.filter(x => c.has(x)).join(', ')

const LAST = 14
const width = (n: LNode): number =>
  n.t === 'c' ? (n.cmp ? 2 : 1) : n.t === 's' ? n.items.reduce((a, b) => a + width(b), 0) : Math.max(...n.items.map(width))
const height = (n: LNode): number =>
  n.t === 'c' ? 1 : n.t === 's' ? Math.max(...n.items.map(height)) : n.items.reduce((a, b) => a + height(b), 0)

class Grid {
  cells = new Map<string, LadderCell>()
  busy = new Set<string>()
  k = (r: number, c: number) => `${r},${c}`
  put(cell: LadderCell, span = 1) {
    for (let i = 0; i < span; i++) {
      if (this.busy.has(this.k(cell.row, cell.col + i))) throw new Error('çakışma')
      this.busy.add(this.k(cell.row, cell.col + i))
    }
    this.cells.set(this.k(cell.row, cell.col), cell)
  }
  get(r: number, c: number) { return this.cells.get(this.k(r, c)) }
  line(r: number, c: number, conn: Conn[] = ['Left', 'Right']) {
    const e = this.get(r, c)
    if (e) { conn.forEach(x => e.conn.add(x)); return e }
    if (this.busy.has(this.k(r, c))) throw new Error('çakışma')
    const n: LadderCell = { type: 'Line', row: r, col: c, conn: new Set(conn) }
    this.put(n)
    return n
  }
  /** c sütununun sağ kenarında r1..r2 arası dikey bağlantı. `starts` satırlarında sağa yatay çıkış vardır.
   *  merge: dalların birleştiği sağ kenar; alt satırlarda sağa devam yoktur (ME Basic: "Up, Left"). */
  vertical(c: number, r1: number, r2: number, starts: Set<number>, merge = false) {
    for (let r = r1; r <= r2; r++) {
      let e = this.get(r, c)
      if (!e) {
        if (this.busy.has(this.k(r, c))) throw new Error('dikey hat bloğun içinden geçiyor')
        e = { type: r === r1 ? 'Line' : 'VerticalLine', row: r, col: c, conn: new Set() }
        if (r === r1) e.conn.add('Left').add('Right')
        this.put(e)
      }
      if (r > r1) e.conn.add('Up')
      if (r < r2) e.conn.add('Down')
      if (r > r1 && merge) e.conn.delete('Right')
      if (r > r1 && starts.has(r)) e.conn.add('Right')
    }
  }
}

function contactCell(n: Extract<LNode, { t: 'c' }>, r: number, c: number): LadderCell | null {
  const conn = new Set<Conn>(['Left', 'Right'])
  if (n.cmp) return { type: 'Comparison', row: r, col: c, conn, comparison: n.operand }
  if (n.edge === 'F') return null // FallingEdge adı henüz doğrulanmadı
  if (n.edge === 'R') {
    if (!/^%[IM]/i.test(n.operand)) return null // ME Basic: kenar sadece %I / %M
    return { type: 'RisingEdge', row: r, col: c, conn, descriptor: n.operand }
  }
  return { type: n.neg ? 'NegatedContact' : 'NormalContact', row: r, col: c, conn, descriptor: n.operand }
}

/** Düğümü (r,c)'den başlayarak yerleştirir. Genişliğe kadar sağı Line ile doldurur. */
function place(g: Grid, n: LNode, r: number, c: number, W: number): boolean {
  if (n.t === 'c') {
    const cell = contactCell(n, r, c)
    if (!cell) return false
    g.put(cell, n.cmp ? 2 : 1)
    const w = n.cmp ? 2 : 1
    for (let x = c + w; x < c + W; x++) g.line(r, x)
    return true
  }
  if (n.t === 's') {
    let x = c
    for (let i = 0; i < n.items.length; i++) {
      const it = n.items[i]
      const last = i === n.items.length - 1
      const iw = last ? c + W - x : width(it)
      if (!place(g, it, r, x, iw)) return false
      x += width(it)
    }
    return true
  }
  // paralel: dallar alt alta, sol (c>0 ise) ve sağ kenarda dikey bağlantı
  let row = r
  const rows: number[] = []
  for (const it of n.items) {
    if (!place(g, it, row, c, W)) return false
    rows.push(row)
    row += height(it)
  }
  const lastRow = rows[rows.length - 1]
  const starts = new Set(rows)
  if (c > 0) g.vertical(c - 1, r, lastRow, starts)
  g.vertical(c + W - 1, r, lastRow, new Set(), true)
  return true
}

function outputCell(o: LOutput, r: number): LadderCell | null {
  const conn = new Set<Conn>(['Left'])
  switch (o.kind) {
    case 'ST': return { type: 'Coil', row: r, col: LAST, conn, descriptor: o.operand }
    case 'S': return { type: 'SetCoil', row: r, col: LAST, conn, descriptor: o.operand }
    case 'R': return { type: 'ResetCoil', row: r, col: LAST, conn, descriptor: o.operand }
    case 'OP': return { type: 'Operation', row: r, col: LAST - 1, conn, operation: o.operand }
    default: return null // STN (NegatedCoil?) doğrulanmadı
  }
}

/** IL satırlarından (adresler çözülmüş) ME Basic merdiven hücreleri. Çizilemezse null. */
export function ilToLadder(lines: string[]): LadderCell[] | null {
  const pr = parseIl(lines.join('\n'))
  if (!pr.ok || !pr.outputs.length) return null
  let expr = pr.expr
  if (expr && expr.t === 'c' && !expr.cmp && !expr.neg && !expr.edge && expr.operand === '1') expr = undefined // LD 1 = doğrudan ray
  const outs = pr.outputs
  const multi = outs.length > 1
  // ifadenin kullanabileceği son sütun (dahil)
  const exprEnd = multi ? LAST - 3 : outs[0].kind === 'OP' ? LAST - 2 : LAST - 1
  const g = new Grid()
  try {
    let ew = 0
    if (expr) {
      // karşılaştırma bloğu ilk sütuna gelmesin (ME Basic örneğinde önünde Line var)
      const first = expr.t === 's' ? expr.items[0] : expr
      const shift = first.t === 'c' && first.cmp ? 1 : 0
      ew = width(expr) + shift
      if (ew - 1 > exprEnd || height(expr) > 8) return null
      if (shift) g.line(0, 0)
      if (!place(g, expr, 0, shift, width(expr))) return null
    }
    if (pr.block) {
      // ME Basic örneği: kontak (0) - Line (1) - Timer (2-3); blok koşuldan bir hücre sonra
      if (!expr || !/^%TM\d+$/i.test(pr.block.operand)) return null
      const tcol = ew + 1
      if (tcol + 1 > exprEnd) return null
      for (let c = ew; c < tcol; c++) g.line(0, c)
      g.put({ type: 'Timer', row: 0, col: tcol, conn: new Set(['Left', 'Right']), descriptor: pr.block.operand.toUpperCase() }, 2)
      // bloğun gövdesi alt satırlara taşar: koşul dalları bloğun altına girmesin
      ew = tcol + 2
    }
    // ifadeden çıkış dağıtım noktasına kadar dolgu
    const fan = multi ? LAST - 2 : null
    const fillTo = multi ? LAST - 2 : outs[0].kind === 'OP' ? LAST - 2 : LAST - 1
    for (let x = ew; x <= fillTo; x++) g.line(0, x)
    outs.forEach((o, i) => {
      const cell = outputCell(o, i)
      if (!cell) throw new Error('çıkış')
      if (multi && i > 0) g.vertical(fan!, 0, i, new Set([i]))
      if (multi && o.kind !== 'OP') g.line(i, LAST - 1)
      g.put(cell, o.kind === 'OP' ? 2 : 1)
    })
    if (multi) g.vertical(fan!, 0, outs.length - 1, new Set(outs.map((_, i) => i)))
  } catch {
    return null
  }
  return [...g.cells.values()].sort((a, b) => a.row - b.row || a.col - b.col)
}

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** ME Basic'in yazdığı öğe sırasıyla <LadderElements> XML'i */
export function ladderXml(cells: LadderCell[], ind = '            ', nl = '\r\n'): string {
  const i1 = ind + '  ', i2 = ind + '    '
  const body = cells.map(c => {
    const parts = [`${i2}<ElementType>${c.type}</ElementType>`]
    if (c.comparison !== undefined) parts.push(`${i2}<ComparisonExpression>${x(c.comparison)}</ComparisonExpression>`)
    else if (c.operation !== undefined) parts.push(`${i2}<OperationExpression>${x(c.operation)}</OperationExpression>`)
    else if (c.descriptor !== undefined) parts.push(`${i2}<Descriptor>${x(c.descriptor)}</Descriptor>`, `${i2}<Comment />`, `${i2}<Symbol />`)
    parts.push(`${i2}<Row>${c.row}</Row>`, `${i2}<Column>${c.col}</Column>`, `${i2}<ChosenConnection>${connText(c.conn)}</ChosenConnection>`)
    return `${i1}<LadderEntity>${nl}${parts.join(nl)}${nl}${i1}</LadderEntity>`
  }).join(nl)
  return `${ind}<LadderElements>${nl}${body}${nl}${ind}</LadderElements>`
}
