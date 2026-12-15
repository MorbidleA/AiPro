// @vitest-environment jsdom
// Kullanıcının ME Basic'te LD ile çizdiği basamaklar: IL'den aynı ızgara üretilmeli
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ilToLadder, connText } from '../src/plc/ladder'

const doc = new DOMParser().parseFromString(readFileSync(resolve(__dirname, 'fixtures/TM221CE40T_ld_ornek.smbp'), 'utf8').replace(/^\uFEFF/, ''), 'application/xml')
const rungs = Array.from(doc.getElementsByTagName('RungEntity'))
const t = (e: Element, n: string) => e.getElementsByTagName(n)[0]?.textContent ?? ''
const sig = (type: string, row: string | number, col: string | number, conn: string, d: string) => `${row}:${col} ${type} ${d} [${conn}]`

describe('IL -> ME Basic merdiveni', () => {
  for (const i of [0, 1, 2, 3, 5, 6, 7]) {
    it(`rung ${i}`, () => {
      const r = rungs[i]
      const il = Array.from(r.getElementsByTagName('InstructionLine')).map(e => e.textContent!)
      const want = Array.from(r.getElementsByTagName('LadderEntity')).map(e =>
        sig(t(e, 'ElementType'), t(e, 'Row'), t(e, 'Column'), t(e, 'ChosenConnection'), t(e, 'Descriptor') || t(e, 'ComparisonExpression') || t(e, 'OperationExpression'))).sort()
      const got = ilToLadder(il)!.map(c => sig(c.type, c.row, c.col, connText(c.conn), c.descriptor ?? c.comparison ?? c.operation ?? '')).sort()
      expect(got).toEqual(want)
    })
  }
  it('desteklenmeyenler null (MPS, BLK, kenar %Q)', () => {
    expect(ilToLadder(['LD    1', 'MPS', 'AND   %M20', 'S     %M21', 'MPP', 'AND   %M22', 'R     %M23'])).toBeNull()
    expect(ilToLadder(['BLK   %TM0', 'LD    %M27', 'IN', 'OUT_BLK', 'LD    Q', 'ST    %M28', 'END_BLK'])).toBeNull()
    expect(ilToLadder(['LDR   %Q0.0', 'ST    %M1'])).toBeNull()
  })
  it('çoklu çıkış ve iç içe paralel çizilir', () => {
    const c = ilToLadder(['LD    %I0.0', 'AND(  %M1', 'OR    %M2', ')', 'ST    %Q0.0', 'S     %M5'])!
    expect(c).not.toBeNull()
    const at = (r: number, col: number) => c.find(x => x.row === r && x.col === col)
    expect(at(0, 0)!.conn.has('Down')).toBe(true)
    expect(at(1, 0)!.type).toBe('VerticalLine')
    expect(connText(at(1, 1)!.conn)).toBe('Up, Left')
    expect(at(1, 14)!.type).toBe('SetCoil')
    expect(at(1, 12)!.type).toBe('VerticalLine')
  })
})
