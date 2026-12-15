// Vijeo Designer / Vijeo Designer Basic proje dosyası (.vdz)
// .vdz = ZIP { Project.SwxCF (OLE bileşik belge), DataFilesBackup\... }
// SwxCF içindeki akışların çoğu ikili MFC serileştirmesidir. Güvenle değiştirilebilen kısım:
//   Targets/Target N/Component 2/DriverX/EquipmentY/ProtocolConfig
//   = int32 sürüm, int32 bayt uzunluğu, UTF-16 metin "[4]T:0:<IP>:<port>:<unitId>:...\0", kalan baytlar
import JSZip from 'jszip'
import { OleFile } from './olepatch'

export interface VdzEquipment {
  path: string
  driver: string
  equipment: string
  ip: string
  port: number
  unitId: number
  raw: string
}

export interface VdzInfo {
  model?: string
  targetType?: string
  equipments: VdzEquipment[]
  variablesHint: number
}

const SWX = /\.SwxCF$/i

async function openVdz(data: ArrayBuffer | Uint8Array) {
  const zip = await JSZip.loadAsync(data)
  const name = Object.keys(zip.files).find(n => SWX.test(n))
  if (!name) throw new Error('.vdz içinde Project.SwxCF bulunamadı')
  const ole = new OleFile(await zip.file(name)!.async('uint8array'))
  return { zip, name, ole }
}

const u16 = (b: Uint8Array, off: number, nbytes: number) => {
  let s = ''
  for (let i = off; i + 1 < off + nbytes; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8))
  return s
}

function parseProtocol(content: Uint8Array) {
  const dv = new DataView(content.buffer, content.byteOffset, content.byteLength)
  const version = dv.getInt32(0, true)
  const n = dv.getInt32(4, true)
  if (n <= 0 || 8 + n > content.length) return null
  const text = u16(content, 8, n).replace(/\0+$/, '')
  return { version, n, text, rest: content.slice(8 + n) }
}

function buildProtocol(version: number, text: string, rest: Uint8Array) {
  const str = text + '\0'
  const out = new Uint8Array(8 + str.length * 2 + rest.length)
  const dv = new DataView(out.buffer)
  dv.setInt32(0, version, true)
  dv.setInt32(4, str.length * 2, true)
  for (let i = 0; i < str.length; i++) dv.setUint16(8 + i * 2, str.charCodeAt(i), true)
  out.set(rest, 8 + str.length * 2)
  return out
}

/** Sadece "Model_HMIET6400" gibi okunabilir alanları bulmak için */
function findUtf16(b: Uint8Array, re: RegExp): string | undefined {
  const s = u16(b, 0, b.length - (b.length % 2))
  const s2 = b.length > 1 ? u16(b, 1, b.length - 1 - ((b.length - 1) % 2)) : ''
  return (s.match(re) ?? s2.match(re))?.[1]
}

export async function readVdz(data: ArrayBuffer | Uint8Array): Promise<VdzInfo> {
  const { ole } = await openVdz(data)
  const equipments: VdzEquipment[] = []
  let model: string | undefined, targetType: string | undefined, variablesHint = 0
  for (const p of ole.streams.keys()) {
    if (/\/ProtocolConfig$/.test(p)) {
      const pr = parseProtocol(ole.read(p))
      const f = pr?.text.split(':')
      if (pr && f && f.length >= 5 && /^\d+\.\d+\.\d+\.\d+$/.test(f[2])) {
        const m = p.match(/\/(Driver\d+)\/(Equipment\d+)\//)
        equipments.push({ path: p, driver: m?.[1] ?? '', equipment: m?.[2] ?? '', ip: f[2], port: +f[3], unitId: +f[4], raw: pr.text })
      }
    }
    if (/PrimaryTarget\/Document$/.test(p)) {
      const c = ole.read(p)
      model = findUtf16(c, /Model_(HMI[A-Z0-9]+)/)
      targetType = findUtf16(c, /Target_(HMI[A-Z0-9]+)/)
    }
    if (p === 'Services/TagDatabase') variablesHint = ole.streams.get(p)!.size
  }
  return { model, targetType, equipments, variablesHint }
}

export interface VdzPatch {
  ip: string
  port: number
  unitId: number
}

/** Şablon .vdz'deki Modbus ekipmanlarının IP / port / Unit ID'sini değiştirir. OLE dosyası yerinde yamalanır. */
export async function patchVdz(data: ArrayBuffer | Uint8Array, patch: VdzPatch): Promise<{ data: Uint8Array; changed: number }> {
  const { zip, name, ole } = await openVdz(data)
  let changed = 0
  for (const p of [...ole.streams.keys()].filter(p => /\/ProtocolConfig$/.test(p))) {
    const pr = parseProtocol(ole.read(p))
    if (!pr) continue
    const f = pr.text.split(':')
    if (f.length < 5 || !/^\d+\.\d+\.\d+\.\d+$/.test(f[2])) continue
    f[2] = patch.ip; f[3] = String(patch.port); f[4] = String(patch.unitId)
    ole.write(p, buildProtocol(pr.version, f.join(':'), pr.rest))
    changed++
  }
  // ZIP'i aynı giriş adları ve sırasıyla yeniden kur (ters bölü yolları korunur)
  const nz = new JSZip()
  for (const [n, f] of Object.entries(zip.files)) {
    nz.file(n, n === name ? ole.b : await f.async('uint8array'), { date: f.date, dir: f.dir, binary: true })
  }
  const zdata = await nz.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return { data: zdata, changed }
}

export const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
