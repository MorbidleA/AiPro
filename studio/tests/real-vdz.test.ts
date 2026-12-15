// @vitest-environment jsdom
// Gerçek Vijeo Designer Basic projesi (HMIET6400, Modbus TCP ekipmanı 192.168.35.101)
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { patchVdz, readVdz } from '../src/hmi/vdz'
import { OleFile } from '../src/hmi/olepatch'

const vdz = readFileSync(resolve(__dirname, 'fixtures/HMIET6400_bos.vdz'))

describe('gerçek .vdz', () => {
  it('okuma: model ve Modbus ekipmanı', async () => {
    const info = await readVdz(vdz)
    expect(info.model).toBe('HMIET6400')
    expect(info.equipments).toHaveLength(1)
    expect(info.equipments[0]).toMatchObject({ ip: '192.168.35.101', port: 502, unitId: 255, driver: 'Driver1', equipment: 'Equipment1' })
  })

  it('yamalama: sadece ProtocolConfig değişir', async () => {
    const r = await patchVdz(vdz, { ip: '10.0.100.250', port: 503, unitId: 1 })
    expect(r.changed).toBe(1)
    const info = await readVdz(r.data)
    expect(info.equipments[0]).toMatchObject({ ip: '10.0.100.250', port: 503, unitId: 1 })
    expect(info.equipments[0].raw).toBe('[4]T:0:10.0.100.250:503:1:0:0.0.0.0:120:1:6:3:1')
    // OLE düzeyinde: diğer tüm akışlar ve dosya boyutu aynı
    const load = async (b: Uint8Array | Buffer) => new OleFile(await (await JSZip.loadAsync(b)).file('Project.SwxCF')!.async('uint8array'))
    const a = await load(vdz), b = await load(r.data)
    expect(b.b.length).toBe(a.b.length)
    expect([...b.streams.keys()].sort()).toEqual([...a.streams.keys()].sort())
    const changed = [...a.streams.keys()].filter(p => Buffer.compare(Buffer.from(a.read(p)), Buffer.from(b.read(p))) !== 0)
    expect(changed).toEqual(['Targets/Target 1/Component 2/Driver1/Equipment1/ProtocolConfig'])
    // ZIP girişleri aynı
    expect(Object.keys((await JSZip.loadAsync(r.data)).files)).toEqual(Object.keys((await JSZip.loadAsync(vdz)).files))
  })
})

describe('.vdz şablonu ile dışa aktarma', () => {
  it('ZIP içinde PLC IP\'si ile yamalı .vdz ve VDB sütunlu CSV', async () => {
    const { demoProject } = await import('../src/model/defaults')
    const { buildZip, hmiVariablesCsv } = await import('../src/io/exports')
    const { toBase64 } = await import('../src/hmi/vdz')
    const p = demoProject('TM221', 'VDB')
    p.name = 'Test'
    p.plc.ethernet.ip = '192.168.35.150'
    p.plc.ethernet.modbusUnitId = 1
    p.hmi.vdzTemplate = toBase64(new Uint8Array(vdz))
    p.hmi.vdzTemplateName = 'HMIET6400_bos.vdz'
    const csv = hmiVariablesCsv(p)
    expect(csv.split('\r\n')[0].replace('﻿', '')).toBe('Name,Data Type,Data Source,Scan Group,Device Address,Alarm Group,Logging Group,Alias Name')
    expect(csv).toMatch(/,External,ModbusEquipment01,%M\d+,Disabled,None,/)
    const { blob, warnings } = await buildZip(p, { plc: false, hmi: true, scada: false })
    expect(warnings.filter(w => w.startsWith('HMI'))).toEqual([])
    const z = await JSZip.loadAsync(await blob.arrayBuffer())
    const f = z.file('Test/HMI/Test.vdz')!
    expect(Object.keys((await JSZip.loadAsync(await f.async('uint8array'))).files)[0]).toBe('Test.SwxCF')
    const info = await readVdz(await f.async('uint8array'))
    expect(info.equipments[0]).toMatchObject({ ip: '192.168.35.150', port: 502, unitId: 1 })
  })
})

describe('.vdz değişken yazma', () => {
  const vdz5 = readFileSync(resolve(__dirname, 'fixtures/HMIET6400_5degisken.vdz'))
  const load = async (b: Uint8Array | Buffer) => new OleFile(await (await JSZip.loadAsync(b)).file('Project.SwxCF')!.async('uint8array'))

  it('yeniden kurma: değişiklik yoksa tüm akışlar aynı kalır', async () => {
    const a = await load(vdz)
    const b = new OleFile(a.rebuild(new Map()))
    expect([...b.streams.keys()].sort()).toEqual([...a.streams.keys()].sort())
    for (const p of a.streams.keys()) expect(Buffer.from(b.read(p)).equals(Buffer.from(a.read(p))), p).toBe(true)
  })

  it('proje adı: <ad>.SwxCF', async () => {
    const { vdzProjectName } = await import('../src/hmi/vdz')
    expect(vdzProjectName('Ön Yıkama Hattı-2')).toBe('On_Yikama_Hatti_2')
    expect(vdzProjectName('2024 proje')).toBe('P_2024_proje')
    const r = await patchVdz(vdz, { ip: '1.2.3.4', port: 502, unitId: 1, projectName: 'Pompa İstasyonu' })
    const names = Object.keys((await JSZip.loadAsync(r.data)).files)
    expect(names[0]).toBe('Pompa_Istasyonu.SwxCF')
    expect(names.slice(1)).toEqual(Object.keys((await JSZip.loadAsync(vdz)).files).slice(1))
    expect((await readVdz(r.data)).equipments[0].ip).toBe('1.2.3.4')
  })

  it('aynı 4 değişken eklenince NameServer, LangManager ve kayıt listesi Vijeo ile aynı', async () => {
    const r = await patchVdz(vdz, { ip: '192.168.35.101', port: 502, unitId: 255, variables: [
      { name: 'INT01', type: 'INT', address: '%MW0' }, { name: 'Integer01', type: 'Integer', address: '%MW1' },
      { name: 'REAL01', type: 'REAL', address: '%MF2' }, { name: 'DINT01', type: 'DINT', address: '%MD10' }] })
    const mine = await load(r.data), user = await load(vdz5)
    const nm = Buffer.from(mine.read('Services/NameServer')), nu = Buffer.from(user.read('Services/NameServer'))
    expect(nm.subarray(0, -4).equals(nu.subarray(0, -4))).toBe(true)
    expect(nm.readInt32LE(nm.length - 4)).toBe(0x47) // son kullanılan (Vijeo'da 0x48: silinmiş bir değişken)
    const lm = Buffer.from(mine.read('Targets/Target 1/Component 1/LangManager/LangManagerData')), lu = Buffer.from(user.read('Targets/Target 1/Component 1/LangManager/LangManagerData'))
    expect(lm.subarray(24).equals(lu.subarray(24))).toBe(true) // ofset 20: Vijeo'da silinmiş bir değişken yüzünden +1
    const tm = Buffer.from(mine.read('Services/TagDatabase')), tu = Buffer.from(user.read('Services/TagDatabase'))
    // tip sözlüğü (152–958) Vijeo'da farklı karma sırasında; kayıt listesi bölgesi aynı (sıradaki kayıt no hariç)
    const s = 958, e = tu.indexOf(Buffer.from('da50ed1cda50ed1c22000000', 'hex'))
    expect(tm.subarray(s, e).equals(tu.subarray(s, e))).toBe(true)
  })

  it('kullanıcının elle eklediği değişkenler okunur', async () => {
    const { listVdzVariables } = await import('../src/hmi/vdz')
    expect(await listVdzVariables(vdz5)).toEqual([
      { name: 'BOOL01', address: '%M0' }, { name: 'INT01', address: '%MW0' }, { name: 'Integer01', address: '%MW1' },
      { name: 'REAL01', address: '%MF2' }, { name: 'DINT01', address: '%MD10' },
    ])
  })

  it('boş şablona eklenen değişkenler Vijeo\'nun yazdığıyla aynı kayıtları üretir', async () => {
    const { listVdzVariables } = await import('../src/hmi/vdz')
    const r = await patchVdz(vdz, {
      ip: '192.168.35.101', port: 502, unitId: 255,
      variables: [
        { name: 'INT01', type: 'INT', address: '%MW0' }, { name: 'REAL01', type: 'REAL', address: '%MF2' },
        { name: 'DINT01', type: 'DINT', address: '%MD10' }, { name: 'BOOL01', type: 'BOOL', address: '%M1' },
        { name: 'X', type: 'BOOL', address: '%I0.0' },
      ],
    })
    expect(r.added).toEqual(['INT01', 'REAL01', 'DINT01'])
    expect(r.warnings).toHaveLength(2)
    expect(await listVdzVariables(r.data)).toEqual([
      { name: 'BOOL01', address: '%M0' }, { name: 'INT01', address: '%MW0' }, { name: 'REAL01', address: '%MF2' }, { name: 'DINT01', address: '%MD10' },
    ])
    const mine = await load(r.data), user = await load(vdz5), orig = await load(vdz)
    // değişmeyen akışlar
    const changed = [...orig.streams.keys()].filter(p => !Buffer.from(orig.read(p)).equals(Buffer.from(mine.read(p)))).sort()
    expect(changed).toEqual(['Services/NameServer', 'Services/TagDatabase', 'Targets/Target 1/Component 1/LangManager/LangManagerData'])
    // kayıtlar: kimlikler (kayıt no, ad no, metin no) hariç Vijeo çıktısıyla bayt bayt aynı
    const recs = (b: Uint8Array) => {
      const s = Buffer.from(b).toString('hex')
      return s.split('da50ed1c').filter(x => x.slice(8, 24) === 'a50f0000efefefef' && x.includes('2b00000004000000')).map(x => x.slice(8)
        .replace(/0400000010000000(.{8})/, '0400000010000000ID').replace(/6400000006000000(.{8})/, '6400000006000000ID'))
    }
    const u = recs(user.read('Services/TagDatabase')), m = recs(mine.read('Services/TagDatabase'))
    expect(m[1]).toBe(u[1]) // INT
    expect(m[2]).toBe(u[3]) // REAL
    expect(m[3]).toBe(u[4]) // DINT
    // metin tablosu: 3 yeni boş kayıt, sayaç ve sıradaki no
    const lu = user.read('Targets/Target 1/Component 1/LangManager/LangManagerData')
    const lm = mine.read('Targets/Target 1/Component 1/LangManager/LangManagerData')
    const lo = orig.read('Targets/Target 1/Component 1/LangManager/LangManagerData')
    expect(lm.length).toBe(lo.length + 3 * 70)
    expect(lu.length).toBe(lo.length + 4 * 70)
    // Vijeo'nun 0x31 (REAL01) için yazdığı kayıt, bizim 0x31 kaydımızla aynı
    const blk = (b: Uint8Array, key: number) => { const h = Buffer.from(b).toString('hex'); const i = h.indexOf(Buffer.from([key, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 1, 4]).toString('hex')); return h.slice(i, i + 140) }
    expect(blk(lm, 0x31)).toBe(blk(lu, 0x31))
    expect(blk(lm, 0x31)).toHaveLength(140)
    const keys = (b: Uint8Array) => { const h = Buffer.from(b); const out: number[] = []; const sig = Buffer.from('020000000000000001040000', 'hex'); for (let i = 4; i + 12 <= h.length; i++) if (h.subarray(i, i + 12).equals(sig)) out.push(h.readInt32LE(i - 4)); return out }
    expect(keys(lu)).toHaveLength(36)
    expect(keys(lm)).toEqual(keys(lu).filter(k => k !== 0x33))
    const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset)
    expect(dv(lm).getInt32(20, true)).toBe(0x33)
    expect(dv(lm).getInt32(135, true)).toBe(dv(lo).getInt32(135, true) + 3)
    // NameServer: Vijeo gibi MFC karma sırası (37 kova): (16807·no mod 37, no) artan
    const ids = (b: Uint8Array) => { const d = dv(b); const c = d.getUint16(162, true); const out: number[] = []; let o = 164; for (let i = 0; i < c; i++) { out.push(d.getInt32(o, true)); o += 8 + d.getInt32(o + 4, true) } return out }
    const nids = ids(mine.read('Services/NameServer'))
    expect(nids).toHaveLength(28 + 3)
    const k = (id: number) => ((16807 * id) % 2147483647 % 37) * 1000 + id
    expect(nids.map(k)).toEqual([...nids.map(k)].sort((x, y) => x - y))
    // kayıt sayısı (ilk kaydın önü, ofset 2421): 28 + 3
    expect(dv(mine.read('Services/TagDatabase')).getInt32(2421, true)).toBe(28 + 3)
    expect(dv(user.read('Services/TagDatabase')).getInt32(2421, true)).toBe(28 + 4)
    // TagDatabase başlık uzunluğu
    const t = mine.read('Services/TagDatabase')
    expect(dv(t).getInt32(4, true)).toBe(t.length - 9)
  })
})

describe('.vdz ekran nesneleri', () => {
  const load = async (b: Uint8Array | Buffer) => new OleFile(await (await JSZip.loadAsync(b)).file(/\.SwxCF$/)[0].async('uint8array'))
  it('şablondaki Text01 kopyalanır: yeni ad, konum, metin kaydı, en büyük nesne no', async () => {
    const { listVdzObjects } = await import('../src/hmi/vdz')
    const { parseLang, walkObjects } = await import('../src/hmi/vdzobj')
    expect(await listVdzObjects(vdz)).toEqual([{ panel: 'Panel0', name: 'Text01', type: 'Text', rect: [40, 80, 319, 179], bind: null }])
    const r = await patchVdz(vdz, { ip: '192.168.35.101', port: 502, unitId: 255, objects: [
      { proto: 'Text01', x: 40, y: 220, w: 300, h: 60, text: 'AiPro metin 1' },
      { proto: 'Text01', name: 'Baslik', x: 400, y: 220, w: 200, h: 40, text: 'Uzun bir başlık metni denemesi' }] })
    expect(r.objects).toEqual(['Text02', 'Baslik'])
    expect(r.warnings).toEqual([])
    const objs = await listVdzObjects(r.data)
    expect(objs.map(o => [o.name, o.rect])).toEqual([['Text01', [40, 80, 319, 179]], ['Text02', [40, 220, 339, 279]], ['Baslik', [400, 220, 599, 259]]])
    const o = await load(r.data), orig = await load(vdz)
    const P = 'Targets/Target 1/Component 1/'
    const lang = o.read(P + 'LangManager/LangManagerData'), lo = orig.read(P + 'LangManager/LangManagerData')
    const pl = parseLang(lang), po = parseLang(lo)
    expect(pl.count).toBe(po.count + 2)
    expect(pl.entries.slice(-2).map(e => [e.id, e.text])).toEqual([[0x30, 'AiPro metin 1'], [0x31, 'Uzun bir başlık metni denemesi']])
    expect(new DataView(lang.buffer, lang.byteOffset).getInt32(0x14, true)).toBe(0x32)
    expect(Buffer.from(lang.subarray(pl.end)).equals(Buffer.from(lo.subarray(po.end)))).toBe(true)
    const g = o.read(P + 'WindowList/BasePanelsList/Panel0/GraphicalObject')
    const w = walkObjects(g)
    expect(w.objs.map(x => x.idx)).toEqual([1, 2, 3])
    expect(Buffer.from(g.subarray(w.end)).equals(Buffer.from(orig.read(P + 'WindowList/BasePanelsList/Panel0/GraphicalObject').subarray(-(g.length - w.end))))).toBe(true)
    expect(o.read(P + 'WindowList/BasePanelsList/Panel0/WindowObject')[98]).toBe(3)
    // yeni nesneler, metin numarası dışında örnekle aynı baytlar (ad/konum/no hariç)
    const changed = [...orig.streams.keys()].filter(p => !Buffer.from(orig.read(p)).equals(Buffer.from(o.read(p)))).sort()
    expect(changed).toEqual([P + 'LangManager/LangManagerData', P + 'WindowList/BasePanelsList/Panel0/GraphicalObject', P + 'WindowList/BasePanelsList/Panel0/WindowObject'].sort())
  })
})
