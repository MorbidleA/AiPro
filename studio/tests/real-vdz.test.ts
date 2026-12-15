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
    const info = await readVdz(await f.async('uint8array'))
    expect(info.equipments[0]).toMatchObject({ ip: '192.168.35.150', port: 502, unitId: 1 })
  })
})
