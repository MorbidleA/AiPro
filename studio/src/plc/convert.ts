// TM221 <-> TM241 proje dönüştürme (donanım eşdeğeri, adresler, program)
import { allocateAddress, buildIoList } from '../model/addressing'
import { CONTROLLERS, findController } from '../model/catalog'
import { newRung, newTag } from '../model/defaults'
import type { PlcFamily, PlcProject, Tag } from '../model/types'
import { rungToSt } from './il'

export function equivalentController(ref: string, to: PlcFamily): string {
  const c = findController(ref)
  const cands = CONTROLLERS.filter(x => x.family === to)
  if (!c) return cands[0].ref
  const best = cands.filter(x => x.ethernet === c.ethernet && x.output === c.output)
    .sort((a, b) => Math.abs(a.di - c.di) + Math.abs(a.dq - c.dq) - (Math.abs(b.di - c.di) + Math.abs(b.dq - c.dq)))
  return (best[0] ?? cands[0]).ref
}

export interface ConvertResult {
  plc: PlcProject
  warnings: string[]
}

export function convertPlc(src: PlcProject, to: PlcFamily): ConvertResult {
  if (src.family === to) return { plc: src, warnings: [] }
  const warnings: string[] = []
  const dst: PlcProject = structuredClone(src)
  dst.family = to
  dst.controller = equivalentController(src.controller, to)
  dst.smbpTemplate = undefined
  dst.smbpTemplateName = undefined
  warnings.push(`Denetleyici ${src.controller} -> ${dst.controller}`)

  const ioFrom = buildIoList(src)
  const ioTo = buildIoList(dst)
  const ioMap = new Map<string, string>()
  for (const kind of ['DI', 'DQ', 'AI', 'AQ'] as const) {
    const a = ioFrom.filter(p => p.kind === kind)
    const b = ioTo.filter(p => p.kind === kind)
    a.forEach((p, i) => { if (b[i]) ioMap.set(p.address.toUpperCase(), b[i].address) })
  }

  const newTags: Tag[] = []
  const addrMap = new Map<string, string>()
  const conv = (addr: string, dt: Tag['dataType'], alloc = true): string | undefined => {
    const A = addr.toUpperCase()
    if (!A) return ''
    if (addrMap.has(A)) return addrMap.get(A)!
    let res = ioMap.get(A)
    let m: RegExpMatchArray | null
    if (!res) {
      if (to === 'TM241') {
        if ((m = A.match(/^%MW(\d+)$/))) res = `%MW${m[1]}`
        else if ((m = A.match(/^%M[DF](\d+)$/)) && +m[1] % 2 === 0) res = `%MD${+m[1] / 2}`
      } else {
        if ((m = A.match(/^%MW(\d+)$/))) res = `%MW${m[1]}`
        else if ((m = A.match(/^%MD(\d+)$/))) res = dt === 'REAL' ? `%MF${+m[1] * 2}` : `%MD${+m[1] * 2}`
      }
    }
    if (!res && /^%(IW|QW|I|Q|IX|QX)/.test(A)) { warnings.push(`${addr}: hedef donanımda karşılığı yok`); res = '' }
    if (res === undefined) {
      if (!alloc) return undefined
      res = allocateAddress([...addrMap.values()].map(a => ({ address: a }) as Tag), to, dt)
    }
    addrMap.set(A, res)
    return res
  }
  src.tags.forEach(t => conv(t.address, t.dataType, false)) // önce birebir eşlenenler
  for (const t of src.tags) newTags.push({ ...t, address: conv(t.address, t.dataType) ?? '' })
  dst.tags = newTags
  if (to === 'TM221') dst.tags.filter(t => !t.address).forEach(t => { t.address = allocateAddress(dst.tags, 'TM221', t.dataType) })

  if (to === 'TM241') {
    const byName = new Map(src.tags.map(t => [t.name.toUpperCase(), t]))
    const byAddr = new Map(src.tags.map(t => [t.address.toUpperCase(), t]))
    const extra: Tag[] = []
    const nameOf = (op: string): string => {
      const O = op.toUpperCase()
      if (byName.has(O)) return byName.get(O)!.name
      if (byAddr.has(O)) return byAddr.get(O)!.name
      if (/^%S\d+/.test(O)) { warnings.push(`${op} sistem biti TM241'de yok (ör. %S6 -> PLC saati FB kullanın)`); return `(* ${op} *)FALSE` }
      if (/^%/.test(O)) {
        const name = O.replace(/^%/, '').replace(/[.:]/g, '_')
        const dt = /^%(MW|IW|QW)/.test(O) ? 'INT' : /^%MF/.test(O) ? 'REAL' : /^%MD/.test(O) ? 'DINT' : 'BOOL'
        const t = newTag(name, dt, conv(op, dt) ?? '', `${op} adresinden dönüştürüldü`, { hmi: false, scada: false })
        byAddr.set(O, t); byName.set(name, t); extra.push(t)
        return name
      }
      return op
    }
    const edge = { n: 0 }
    dst.pous = src.pous.map(p => {
      const decl: string[] = []
      const body: string[] = []
      p.rungs.forEach((r, i) => {
        const c = rungToSt(r.il, nameOf, edge)
        decl.push(...c.edgeInstances)
        c.warnings.forEach(w => warnings.push(`${p.name} basamak ${i + 1}: ${w}`))
        body.push(`// ${i + 1}. ${r.name}${r.comment ? ' - ' + r.comment : ''}`, c.code, '')
      })
      return { ...p, rungs: [], declaration: `PROGRAM ${p.name}\nVAR\n${decl.map(d => '\t' + d).join('\n')}\nEND_VAR`, body: body.join('\n').trim() }
    })
    dst.tags.push(...extra)
  } else {
    dst.pous = src.pous.map(p => ({
      ...p, kind: 'PROGRAM' as const, declaration: '', body: '',
      rungs: [newRung('', 'TM241 ST kodu', `Otomatik IL'ye çevrilemez. Orijinal ST:\n${p.body}`)],
    }))
    warnings.push('ST -> IL otomatik çevrilmez: ST kodu basamak açıklamasına kondu, şablonlarla yeniden oluşturun')
  }
  return { plc: dst, warnings }
}
