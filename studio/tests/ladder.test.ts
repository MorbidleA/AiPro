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
  it('desteklenmeyenler null (MPS, kenar %Q)', () => {
    expect(ilToLadder(['LD    1', 'MPS', 'AND   %M20', 'S     %M21', 'MPP', 'AND   %M22', 'R     %M23'])).toBeNull()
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

describe('zamanlayıcı', () => {
  it('ME Basic örneğindeki %TM0 basamağı birebir', () => {
    const r = rungs[8]
    const il = Array.from(r.getElementsByTagName('InstructionLine')).map(e => e.textContent!)
    const want = Array.from(r.getElementsByTagName('LadderEntity')).map(e => sig(t(e, 'ElementType'), t(e, 'Row'), t(e, 'Column'), t(e, 'ChosenConnection'), t(e, 'Descriptor'))).sort()
    const got = ilToLadder(il)!.map(c => sig(c.type, c.row, c.col, connText(c.conn), c.descriptor ?? '')).sort()
    expect(got).toEqual(want)
  })
  it('paralel koşul ve birden çok çıkış', () => {
    const c = ilToLadder(['BLK   %TM3', 'LD    %I0.0', 'OR    %M1', 'IN', 'OUT_BLK', 'LD    Q', 'ST    %Q0.0', 'S     %M2', 'END_BLK'])!
    expect(c.find(x => x.type === 'Timer')).toMatchObject({ col: 2, descriptor: '%TM3' })
    expect(c.filter(x => x.col === 14).map(x => x.type)).toEqual(['Coil', 'SetCoil'])
  })
})

describe('Timers bölümü', () => {
  it('kullanılan %TM şablona TimerTM olarak yazılır, içe aktarmada geri okunur', async () => {
    const { exportSmbp, importSmbp } = await import('../src/plc/smbp')
    const tpl = readFileSync(resolve(__dirname, 'fixtures/TM221CE40T_bos.smbp'), 'utf8')
    const imp = importSmbp(tpl)
    const plc = { ...imp.plc, tags: [], timers: [{ address: '%TM2', type: 'TON' as const, base: '1s' as const, preset: 7 }] } as never as import('../src/model/types').PlcProject
    plc.pous = [{ id: 'p', name: 'Ana', kind: 'PROGRAM', comment: '', declaration: '', body: '', rungs: [
      { id: 'r1', name: 'T', comment: '', il: 'BLK   %TM2\nLD    %I0.0\nIN\nOUT_BLK\nLD    Q\nST    %Q0.0\nEND_BLK' },
      { id: 'r2', name: 'T0', comment: '', il: 'BLK   %TM0\nLD    %I0.1\nIN\nOUT_BLK\nLD    Q\nST    %Q0.1\nEND_BLK' }] }]
    const r = exportSmbp(plc, 'x')
    expect(r.xml).toContain('<TimerTM>\r\n        <Address>%TM0</Address>\r\n        <Index>0</Index>\r\n        <Preset>0</Preset>\r\n        <Base>OneSecond</Base>\r\n      </TimerTM>\r\n      <TimerTM>\r\n        <Address>%TM2</Address>')
    expect(r.xml).toContain('<ElementType>Timer</ElementType>')
    expect(r.warnings.some(w => w.includes('%TM0') && w.includes('Preset'))).toBe(true)
    const back = importSmbp(r.xml)
    expect(back.plc.timers).toEqual([{ address: '%TM0', type: 'TON', base: '1s', preset: 0 }, { address: '%TM2', type: 'TON', base: '1s', preset: 7 }])
  })
})

describe('zaman tabanları (ME Basic Z7 örneği)', () => {
  it('içe aktarma tabanları okur, dışa aktarma aynı Timers bölümünü ve aynı LD basamaklarını üretir', async () => {
    const { exportSmbp, importSmbp } = await import('../src/plc/smbp')
    const src = readFileSync(resolve(__dirname, 'fixtures/TM221_zamanlayici_tabanlar.smbp'), 'utf8')
    const imp = importSmbp(src)
    expect(imp.plc.timers).toEqual([
      { address: '%TM0', type: 'TON', base: '1ms', preset: 5 },
      { address: '%TM1', type: 'TON', base: '10ms', preset: 10 },
      { address: '%TM2', type: 'TON', base: '100ms', preset: 100 },
    ])
    const plc = imp.plc as import('../src/model/types').PlcProject
    // IL'i değiştirip LD'nin yeniden üretilmesini zorla (native ladder kullanılmasın)
    for (const r of plc.pous[0].rungs) r.native = undefined
    const out = exportSmbp(plc, 'x')
    const pick = (x: string) => x.replace(/^﻿/, '').replace(/\r\n/g, '\n').match(/<Timers>[\s\S]*?<\/Timers>/)![0]
    expect(pick(out.xml)).toBe(pick(src))
    const lad = (x: string) => {
      const d = new DOMParser().parseFromString(x.replace(/^﻿/, ''), 'application/xml')
      return Array.from(d.getElementsByTagName('RungEntity')).map(r => Array.from(r.getElementsByTagName('LadderEntity')).map(e =>
        ['ElementType', 'Descriptor', 'Row', 'Column', 'ChosenConnection'].map(n => e.getElementsByTagName(n)[0]?.textContent ?? '').join('|')).sort())
    }
    // Rung 0 ve 1 birebir; rung 2'de kullanıcı bloğu 4. sütuna koymuş (yerleşim serbest), öğe türleri aynı
    const a = lad(out.xml), b = lad(src)
    expect(a.slice(0, 2)).toEqual(b.slice(0, 2))
    const types = (r: string[]) => r.map(x => x.split('|').slice(0, 2).join('|')).sort()
    expect(types(a[2])).toEqual(types(b[2]))
  })
})

describe('sayaç (%C)', () => {
  const src = readFileSync(resolve(__dirname, 'fixtures/TM221_sayac.smbp'), 'utf8')
  const d = new DOMParser().parseFromString(src.replace(/^\uFEFF/, ''), 'application/xml')
  const r0 = d.getElementsByTagName('RungEntity')[0]
  it('ME Basic örneğindeki R/S/CU/CD + D basamağı birebir', () => {
    const il = Array.from(r0.getElementsByTagName('InstructionLine')).map(e => e.textContent!)
    const want = Array.from(r0.getElementsByTagName('LadderEntity')).map(e => sig(t(e, 'ElementType'), t(e, 'Row'), t(e, 'Column'), t(e, 'ChosenConnection'), t(e, 'Descriptor'))).sort()
    const got = ilToLadder(il)!.map(c => sig(c.type, c.row, c.col, connText(c.conn), c.descriptor ?? '')).sort()
    expect(got).toEqual(want)
  })
  it('sadece CU + birden çok pin çıkışı', () => {
    const c = ilToLadder(['BLK   %C1', 'LD    %I0.0', 'CU', 'OUT_BLK', 'LD    D', 'ST    %Q0.0', 'LD    F', 'S     %M9', 'END_BLK'])!
    expect(c.find(x => x.type === 'Counter')).toMatchObject({ row: 1, col: 3 })
    expect(c.find(x => x.descriptor === '%I0.0')).toMatchObject({ row: 3, col: 0 })
    expect(c.find(x => x.descriptor === '%Q0.0')).toMatchObject({ row: 2, col: 14 })
    expect(c.find(x => x.descriptor === '%M9')).toMatchObject({ row: 3, col: 14, type: 'SetCoil' })
  })
  it('içe aktarma Counters ön ayarını okur, dışa aktarma aynısını yazar', async () => {
    const { exportSmbp, importSmbp } = await import('../src/plc/smbp')
    const imp = importSmbp(src)
    expect(imp.plc.counters).toEqual([{ address: '%C0', preset: 10 }])
    const plc = imp.plc as import('../src/model/types').PlcProject
    for (const p of plc.pous) for (const r of p.rungs) r.native = undefined
    const out = exportSmbp(plc, 'x')
    const pick = (x: string) => x.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').match(/<Counters>[\s\S]*?<\/Counters>/)![0]
    expect(pick(out.xml)).toBe(pick(src))
  })
})
