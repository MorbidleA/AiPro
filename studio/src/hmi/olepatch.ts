// OLE bileşik belge (CFB v3/v4) içinde tek bir akışı YERİNDE değiştirir.
// Dosyanın geri kalanı bayt bayt korunur; yeni içerik mevcut sektör zincirine sığmalıdır.

const FREE = 0xffffffff, END = 0xfffffffe

export interface OleStreamRef {
  path: string
  size: number
  start: number
  dirOffset: number // dosyadaki dizin girdisinin bayt konumu
}

export class OleFile {
  readonly b: Uint8Array
  private dv: DataView
  readonly sectorSize: number
  readonly miniSize: number
  readonly cutoff: number
  private fat: number[] = []
  private minifat: number[] = []
  private miniChain: number[] = [] // mini akışı taşıyan normal sektörler
  readonly streams = new Map<string, OleStreamRef>()

  constructor(bytes: Uint8Array) {
    this.b = new Uint8Array(bytes) // kopya
    this.dv = new DataView(this.b.buffer)
    const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
    if (!sig.every((v, i) => this.b[i] === v)) throw new Error('OLE imzası yok')
    this.sectorSize = 1 << this.u16(0x1e)
    this.miniSize = 1 << this.u16(0x20)
    this.cutoff = this.u32(0x38)
    // DIFAT -> FAT
    const difat: number[] = []
    for (let i = 0; i < 109; i++) difat.push(this.u32(0x4c + i * 4))
    let ds = this.u32(0x44)
    for (let n = this.u32(0x48); n > 0 && ds !== END && ds !== FREE; n--) {
      const per = this.sectorSize / 4 - 1
      for (let i = 0; i < per; i++) difat.push(this.u32(this.off(ds) + i * 4))
      ds = this.u32(this.off(ds) + per * 4)
    }
    for (const s of difat) {
      if (s === FREE || s === END) continue
      for (let i = 0; i < this.sectorSize / 4; i++) this.fat.push(this.u32(this.off(s) + i * 4))
    }
    for (const s of this.chain(this.u32(0x3c))) for (let i = 0; i < this.sectorSize / 4; i++) this.minifat.push(this.u32(this.off(s) + i * 4))
    // dizin
    const dirSectors = this.chain(this.u32(0x30))
    const entryOff = (id: number) => this.off(dirSectors[Math.floor(id * 128 / this.sectorSize)]) + (id * 128) % this.sectorSize
    const entry = (id: number) => {
      const o = entryOff(id)
      const nl = this.u16(o + 0x40)
      let name = ''
      for (let i = 0; i + 2 < nl; i += 2) name += String.fromCharCode(this.u16(o + i))
      return { o, name, type: this.b[o + 0x42], left: this.u32(o + 0x44), right: this.u32(o + 0x48), child: this.u32(o + 0x4c), start: this.u32(o + 0x74), size: this.u32(o + 0x78) }
    }
    const root = entry(0)
    this.miniChain = this.chain(root.start)
    const visit = (id: number, prefix: string, depth: number) => {
      if (id === FREE || depth > 64) return
      const e = entry(id)
      visit(e.left, prefix, depth + 1)
      visit(e.right, prefix, depth + 1)
      const path = prefix + e.name
      if (e.type === 2) this.streams.set(path, { path, size: e.size, start: e.start, dirOffset: e.o })
      else if (e.type === 1) visit(e.child, path + '/', depth + 1)
    }
    visit(root.child, '', 0)
  }

  private u16(o: number) { return this.dv.getUint16(o, true) }
  private u32(o: number) { return this.dv.getUint32(o, true) }
  private off(sector: number) { return (sector + 1) * this.sectorSize }
  private chain(start: number, table = this.fat): number[] {
    const out: number[] = []
    for (let s = start; s !== END && s !== FREE && s < table.length && out.length < 1e6; s = table[s]) out.push(s)
    return out
  }
  /** akışın dosyadaki bayt aralıkları (sektör / mini sektör başına) */
  private spans(ref: OleStreamRef): { off: number; len: number }[] {
    if (ref.size < this.cutoff) {
      return this.chain(ref.start, this.minifat).map(ms => {
        const pos = ms * this.miniSize
        const sec = this.miniChain[Math.floor(pos / this.sectorSize)]
        return { off: this.off(sec) + (pos % this.sectorSize), len: this.miniSize }
      })
    }
    return this.chain(ref.start).map(s => ({ off: this.off(s), len: this.sectorSize }))
  }

  read(path: string): Uint8Array {
    const ref = this.streams.get(path)
    if (!ref) throw new Error(`Akış yok: ${path}`)
    const out = new Uint8Array(ref.size)
    let p = 0
    for (const sp of this.spans(ref)) {
      const n = Math.min(sp.len, ref.size - p)
      if (n <= 0) break
      out.set(this.b.subarray(sp.off, sp.off + n), p)
      p += n
    }
    return out
  }

  /** Akışı değiştirir; mevcut zincire sığmıyorsa veya mini/normal sınırı aşılıyorsa hata verir */
  write(path: string, data: Uint8Array) {
    const ref = this.streams.get(path)
    if (!ref) throw new Error(`Akış yok: ${path}`)
    if ((ref.size < this.cutoff) !== (data.length < this.cutoff)) throw new Error('Akış boyutu mini akış sınırını geçiyor')
    const spans = this.spans(ref)
    const cap = spans.reduce((a, s) => a + s.len, 0)
    if (data.length > cap) throw new Error(`Yeni içerik (${data.length} B) ayrılmış alana (${cap} B) sığmıyor`)
    let p = 0
    for (const sp of spans) {
      const chunk = new Uint8Array(sp.len)
      chunk.set(data.subarray(p, p + sp.len))
      this.b.set(chunk, sp.off)
      p += sp.len
    }
    this.dv.setUint32(ref.dirOffset + 0x78, data.length, true)
    ref.size = data.length
  }
}
