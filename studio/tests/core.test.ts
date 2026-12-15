// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { parseIl, rungToSvg, rungToSt } from '../src/plc/il'
import { exportSmbp, importSmbp, normalizeIl } from '../src/plc/smbp'
import { exportPlcOpen, importPlcOpen, parseDeclaration } from '../src/plc/plcopen'
import { allocateAddress, buildIoList, modbusOf } from '../src/model/addressing'
import { demoProject } from '../src/model/defaults'
import { convertPlc } from '../src/plc/convert'
import { scadaConfig, printHtml, buildZip } from '../src/io/exports'
import { importTagsCsv } from '../src/io/imports'
import { TEMPLATES } from '../src/plc/templates'

describe('IL', () => {
  it('seri/paralel ve parantez', () => {
    const r = parseIl('LD %I0.0\nOR %M0\nAND( %I0.1\nOR %I0.2\n)\nANDN %M1\nST %Q0.0\nS %M5')
    expect(r.ok).toBe(true)
    expect(r.outputs.map(o => o.kind)).toEqual(['ST', 'S'])
    expect(r.expr?.t).toBe('s')
  })
  it('karşılaştırma ve işlem bloğu', () => {
    const r = parseIl('LD [ %MW0 > 10 ]\n[ %MW1 := %MW1 + 1 ]')
    expect(r.ok).toBe(true)
    expect(r.outputs[0]).toEqual({ kind: 'OP', operand: '%MW1 := %MW1 + 1' })
  })
  it('zamanlayıcı bloğu çizilir, bilinmeyen blok hata verir', () => {
    const r = rungToSvg('BLK %TM0\nLD %I0.0\nIN\nOUT_BLK\nLD Q\nST %Q0.0\nEND_BLK', () => ({}))
    expect(r.svg).toContain('%TM0')
    const bad = rungToSvg('BLK %TM0\nLD %I0.0\nIN\nR\nOUT_BLK\nLD Q\nST %Q0.0\nEND_BLK', () => ({}))
    expect(bad.svg).toBeNull()
    expect(bad.error).toBeTruthy()
  })
  it('SVG üretir', () => {
    expect(rungToSvg('LD %I0.0\nST %Q0.0', () => ({})).svg).toContain('<svg')
  })
  it('ST dönüşümü', () => {
    const c = rungToSt('LD A\nOR B\nANDN C\nST D', x => x, { n: 0 })
    expect(c.code).toBe('D := (A OR B) AND NOT C;')
    const e = rungToSt('LDR A\nS B', x => x, { n: 0 })
    expect(e.code).toContain('rt_1(CLK := A);')
    expect(e.code).toContain('IF rt_1.Q THEN B := TRUE; END_IF')
  })
  it('tüm şablonlar TM221 için çizilebilir veya IL olarak kalır', () => {
    for (const t of TEMPLATES) {
      const vals = Object.fromEntries(t.params.map(p => [p.key, p.def]))
      const r = t.build(vals, 'TM221', 0)
      for (const rung of r.rungs) {
        const p = parseIl(rung.il)
        if (!rung.il.includes('BLK')) expect(p.ok, `${t.id}: ${rung.il} -> ${p.error}`).toBe(true)
      }
    }
  })
})

describe('Adresleme', () => {
  it('Modbus eşleme', () => {
    expect(modbusOf('%M10', 'TM221')).toEqual({ area: 'coil', address: 10, count: 1 })
    expect(modbusOf('%MF20', 'TM221')).toEqual({ area: 'hr', address: 20, count: 2 })
    expect(modbusOf('%MX5.3', 'TM241')).toEqual({ area: 'hr', address: 2, count: 1, bit: 11 })
    expect(modbusOf('%MD10', 'TM241')).toEqual({ area: 'hr', address: 20, count: 2 })
    expect(modbusOf('%I0.0', 'TM221')).toBeNull()
  })
  it('çakışmasız otomatik adres', () => {
    const p = demoProject('TM221')
    expect(allocateAddress(p.plc.tags, 'TM221', 'BOOL')).toBe('%M3')
    expect(allocateAddress(p.plc.tags, 'TM221', 'INT')).toBe('%MW102')
    const q = demoProject('TM241')
    expect(allocateAddress(q.plc.tags, 'TM241', 'BOOL')).toBe('%MX0.3')
  })
  it('G/Ç listesi', () => {
    const p = demoProject('TM221')
    p.plc.modules = [{ id: 'a', ref: 'TM3DI16' }, { id: 'b', ref: 'TM3AI4' }]
    const io = buildIoList(p.plc)
    expect(io.filter(x => x.kind === 'DI').length).toBe(14 + 16)
    expect(io.some(x => x.address === '%IW2.3')).toBe(true)
  })
})

describe('.smbp', () => {
  it('şablonsuz üret -> geri oku', () => {
    const p = demoProject('TM221')
    p.plc.modules = [{ id: 'a', ref: 'TM3DQ8R' }]
    const ex = exportSmbp(p.plc, 'Test')
    expect(ex.templated).toBe(false)
    const im = importSmbp(ex.xml)
    expect(im.plc.controller).toBe('TM221CE24T')
    expect(im.plc.modules?.map(m => m.ref)).toEqual(['TM3DQ8R'])
    expect(im.plc.pous?.[0].rungs.length).toBe(3)
    expect(im.plc.tags?.find(t => t.address === '%M0')?.name).toBe('HMI_START')
    expect(im.plc.tags?.find(t => t.address === '%I0.0')?.name).toBe('BTN_START')
  })
  it('şablon yamalama: donanım korunur, program değişir', () => {
    const tpl = `<?xml version="1.0" encoding="utf-8"?>
<ProjectDescriptor xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <ProjectVersion>3.0.0.0</ProjectVersion><Name>Bos</Name>
  <HardwareConfiguration><Plc><Cpu><Index>0</Index><Reference>TM221CE24T</Reference><CustomField>KORU</CustomField>
    <DigitalInputs><DiscretInput><Address>%I0.0</Address><Index>0</Index><Symbol /><Comment /></DiscretInput></DigitalInputs>
  </Cpu><Extensions /></Plc></HardwareConfiguration>
  <SoftwareConfiguration><Pous><ProgramOrganizationUnits><Name>Pou 1</Name><SectionNumber>0</SectionNumber><Rungs>
    <RungEntity><LadderElements><LadderEntity><ElementType>None</ElementType></LadderEntity></LadderElements><InstructionLines /><Name /><MainComment /><Label /><IsLadderSelected>true</IsLadderSelected></RungEntity>
  </Rungs></ProgramOrganizationUnits></Pous>
  <MemoryBits><MemoryBit><Address>%M100</Address><Index>100</Index><Symbol /><Comment /></MemoryBit></MemoryBits></SoftwareConfiguration>
</ProjectDescriptor>`
    const p = demoProject('TM221')
    p.plc.smbpTemplate = tpl
    const ex = exportSmbp(p.plc, 'Test')
    expect(ex.templated).toBe(true)
    expect(ex.xml).toContain('<CustomField>KORU</CustomField>')
    expect(ex.xml).toContain('<Symbol>BTN_START</Symbol>')
    expect(ex.xml).toContain('<Address>%M0</Address>')
    expect(ex.xml).not.toContain('<ElementType>None</ElementType>')
    const back = importSmbp(ex.xml)
    expect(back.plc.pous?.[0].rungs[0].il).toContain('LD    %I0.0')
  })
  it('sembol -> adres normalize', () => {
    const p = demoProject('TM221')
    expect(normalizeIl('ld BTN_START\nst MOTOR1', p.plc.tags)).toEqual(['LD    %I0.0', 'ST    %Q0.0'])
  })
})

describe('PLCopen', () => {
  it('bildirim ayrıştırma', () => {
    const d = parseDeclaration('FUNCTION_BLOCK FB_X\nVAR_INPUT\n\ta, b : BOOL; // girişler\n\tarr : ARRAY [0..9] OF INT := [10(0)];\nEND_VAR\nVAR\n\tt : TON;\n\tx AT %MW10 : INT;\nEND_VAR')
    expect(d.pouKind).toBe('FUNCTION_BLOCK')
    expect(d.sections[0].vars.map(v => v.name)).toEqual(['a', 'b', 'arr'])
    expect(d.sections[1].vars[1].address).toBe('%MW10')
  })
  it('dışa -> içe gidiş dönüş', () => {
    const p = demoProject('TM241')
    p.plc.pous.push({ id: 'x', name: 'FB_Test', kind: 'FUNCTION_BLOCK', comment: 'test', rungs: [], declaration: 'FUNCTION_BLOCK FB_Test\nVAR_INPUT\n\tIn1 : BOOL;\nEND_VAR\nVAR\n\tt : TON;\n\ts : STRING(20);\nEND_VAR', body: 't(IN := In1, PT := T#2S);' })
    const xml = exportPlcOpen(p.plc, 'Test')
    expect(xml).toContain('<derived name="TON" />')
    expect(xml).toContain('address="%MX0.0"')
    const im = importPlcOpen(xml)
    expect(im.pous.map(x => x.name)).toEqual(['PLC_PRG', 'FB_Test'])
    expect(im.pous[1].declaration).toContain('s : STRING(20);')
    expect(im.pous[1].body).toBe('t(IN := In1, PT := T#2S);')
    expect(im.tags.length).toBe(p.plc.tags.length)
  })
})

describe('Dönüşüm ve paketleme', () => {
  it('TM221 -> TM241', () => {
    const p = demoProject('TM221')
    const r = convertPlc(p.plc, 'TM241')
    expect(r.plc.controller).toBe('TM241CE24T')
    expect(r.plc.tags.find(t => t.name === 'BTN_START')?.address).toBe('%IX0.0')
    expect(r.plc.tags.find(t => t.name === 'SEVIYE')?.address).toBe('%MW100')
    expect(r.plc.pous[0].body).toContain('MOTOR1 := (BTN_START OR HMI_START OR MOTOR1) AND BTN_STOP AND NOT HMI_STOP;')
    const hmi = r.plc.tags.find(t => t.name === 'HMI_START')!.address
    expect(hmi).toMatch(/^%MX\d+\.\d$/)
  })
  it('SCADA config ve rapor', async () => {
    const p = demoProject('TM221')
    const c = scadaConfig(p)
    expect(c.tags.length).toBe(5)
    expect(printHtml(p, { plc: true, hmi: true, scada: true })).toContain('<svg')
    const z = await buildZip(p, { plc: true, hmi: true, scada: true })
    expect(z.blob.size).toBeGreaterThan(1000)
  })
  it('CSV içe aktarma', () => {
    const r = importTagsCsv('Address;Symbol;Comment\n%M5;POMPA;Pompa\n%MW7;HIZ;')
    expect(r.tags.map(t => [t.name, t.dataType])).toEqual([['POMPA', 'BOOL'], ['HIZ', 'INT']])
  })
})
