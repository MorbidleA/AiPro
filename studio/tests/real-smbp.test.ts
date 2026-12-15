// @vitest-environment jsdom
// Gerçek Machine Expert Basic şablonu (TM221CE40T + TM3DI16/G + TM3DQ16T/G + TM3AI4/G) ile testler
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { exportSmbp, importSmbp } from '../src/plc/smbp'
import { buildIoList } from '../src/model/addressing'
import { demoProject, newRung, newTag } from '../src/model/defaults'

const tpl = readFileSync(resolve(__dirname, 'fixtures/TM221CE40T_bos.smbp'), 'utf-8')

const parse = (x: string) => new DOMParser().parseFromString(x.replace(/^\uFEFF/, ''), 'application/xml')
const elByAddr = (d: Document, a: string) => Array.from(d.getElementsByTagName('Address')).find(e => e.textContent === a)?.parentElement

describe('gerçek .smbp şablonu', () => {
  it('içe aktarma: donanım, modüller, basamak', () => {
    const r = importSmbp(tpl)
    expect(r.plc.controller).toBe('TM221CE40T')
    expect(r.plc.modules!.map(m => m.ref)).toEqual(['TM3DI16/G', 'TM3DQ16T/G', 'TM3AI4/G'])
    expect(r.warnings).toEqual([])
    const rung = r.plc.pous![0].rungs[0]
    expect(rung.il).toBe('LD    1\nST    %M1')
    expect(rung.native?.ladderSelected).toBe(true)
    // %S / %SW sistem sembolleri değişken listesine alınmaz
    expect(r.plc.tags).toEqual([])
  })

  it('G/Ç listesi şablondaki adreslerle aynı', () => {
    const r = importSmbp(tpl)
    const p = demoProject('TM221')
    p.plc = { ...p.plc, ...r.plc } as typeof p.plc
    const io = buildIoList(p.plc).map(x => x.address)
    const d = parse(tpl)
    const inTpl = new Set(Array.from(d.getElementsByTagName('Address')).map(e => e.textContent!).filter(a => /^%(I|Q|IW|QW)\d/.test(a)))
    expect(new Set(io)).toEqual(inTpl)
  })

  it('dışa aktarma: program, semboller, ethernet yamalanır; donanım korunur', () => {
    const r = importSmbp(tpl)
    const p = demoProject('TM221')
    p.plc = { ...p.plc, ...r.plc, tags: [] } as typeof p.plc
    p.plc.ethernet = { ip: '192.168.35.101', mask: '255.255.255.0', gateway: '0.0.0.0', modbusServer: true, modbusUnitId: 255 }
    p.plc.tags = [
      newTag('START', 'BOOL', '%I0.0', 'Start butonu'),
      newTag('VALF', 'BOOL', '%Q2.3', 'Modül çıkışı'),
      newTag('BASINC_HAM', 'INT', '%IW3.0', 'AI4 kanal 0'),
      newTag('HMI_START', 'BOOL', '%M10', 'HMI'),
      newTag('SEVIYE', 'INT', '%MW100', ''),
      newTag('SICAKLIK', 'REAL', '%MF2100', ''),
    ]
    const keep = p.plc.pous[0].rungs[0]
    p.plc.pous[0].rungs = [keep, newRung('LD    START\nOR    HMI_START\nST    VALF', 'Valf', 'test')]
    const ex = exportSmbp(p.plc, 'Test')
    expect(ex.templated).toBe(true)
    const d = parse(ex.xml)
    // donanım
    expect(d.getElementsByTagName('ModuleExtensionObject').length).toBe(3)
    expect(d.getElementsByTagName('DIFiltering').length).toBe(parse(tpl).getElementsByTagName('DIFiltering').length)
    // semboller: Index'ten hemen sonra
    const i0 = elByAddr(d, '%I0.0')!
    expect(Array.from(i0.children).map(c => c.localName).slice(0, 4)).toEqual(['Address', 'Index', 'Symbol', 'Comment'])
    expect(i0.getElementsByTagName('Symbol')[0].textContent).toBe('START')
    expect(elByAddr(d, '%Q2.3')!.getElementsByTagName('Symbol')[0].textContent).toBe('VALF')
    expect(elByAddr(d, '%IW3.0')!.getElementsByTagName('Symbol')[0].textContent).toBe('BASINC_HAM')
    // bellek nesneleri doğru kapsayıcıda
    const m10 = elByAddr(d, '%M10')!
    expect(m10.localName).toBe('MemoryBit')
    expect(m10.parentElement!.localName).toBe('MemoryBits')
    expect(elByAddr(d, '%MW100')!.parentElement!.localName).toBe('MemoryWords')
    expect(elByAddr(d, '%MF2100')!.parentElement!.localName).toBe('MemoryFloats')
    expect(d.getElementsByTagName('SystemBits')[0].children.length).toBe(57) // sistem bitlerine dokunulmadı
    // %MF2100 -> 2102 kelime gerekir, manuel ayırma 2000 idi
    const wa = d.getElementsByTagName('MemoryWordsMemoryAllocation')[0]
    expect(wa.getElementsByTagName('ForcedCount')[0].textContent).toBe('2102')
    // ethernet
    const eth = d.getElementsByTagName('EthernetConfiguration')[0]
    expect(eth.getElementsByTagName('IpAddress')[0].textContent).toBe('192.168.35.101')
    expect(Array.from(eth.getElementsByTagName('ModbusServerEnabled')).map(e => e.textContent)).toEqual(['false', 'true'])
    expect(eth.getElementsByTagName('ProgrammingProtocolEnabled')[0].textContent).toBe('true')
    expect(eth.getElementsByTagName('UnitId')[0].getAttribute('xsi:nil')).toBe('true')
    // basamaklar: ilki orijinal merdiven, ikincisi IL
    const rungs = d.getElementsByTagName('RungEntity')
    expect(rungs.length).toBe(2)
    expect(rungs[0].getElementsByTagName('LadderEntity').length).toBe(15)
    expect(rungs[0].getElementsByTagName('IsLadderSelected')[0].textContent).toBe('true')
    expect(rungs[1].getElementsByTagName('LadderEntity').length).toBe(16)
    expect(rungs[1].getElementsByTagName('IsLadderSelected')[0].textContent).toBe('true')
    expect(Array.from(rungs[1].getElementsByTagName('InstructionLine')).map(e => e.textContent)).toEqual(['LD    %I0.0', 'OR    %M10', 'ST    %Q2.3'])
    // geri okuma
    const back = importSmbp(ex.xml)
    expect(back.plc.tags!.find(t => t.address === '%MW100')?.name).toBe('SEVIYE')
    expect(back.plc.pous![0].rungs[1].name).toBe('Valf')
  })
})
