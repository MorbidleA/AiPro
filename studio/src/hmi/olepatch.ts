// OLE bileşik belge (CFB v3/v4) içinde tek bir akışı YERİNDE değiştirir.
// Dosyanın geri kalanı bayt bayt korunur; yeni içerik mevcut sektör zincirine sığmalıdır.

const FREE = 0xffffffff, END = 0xfffffffe

export interface OleStreamRef {
  path: string
  size: number
  start: number
  dirOffset: number // dosyadaki dizin girdisinin bayt konumu
  id: number // dizin girdisi numarası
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
  private dirSectors: number[] = []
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
    const dirSectors = this.dirSectors = this.chain(this.u32(0x30))
    const entryOff = (id: number) => this.off(dirSectors[Math.floor(id * 128 / this.sectorSize)]) + (id * 128) % this.sectorSize
    const entry = (id: number) => {
      const o = entryOff(id)
      const nl = this.u16(o + 0x40)
      let name = ''
      for (let i = 0; i + 2 < nl; i += 2) name += String.fromCharCode(this.u16(o + i))
      return { id, o, name, type: this.b[o + 0x42], left: this.u32(o + 0x44), right: this.u32(o + 0x48), child: this.u32(o + 0x4c), start: this.u32(o + 0x74), size: this.u32(o + 0x78) }
    }
    const root = entry(0)
    this.miniChain = this.chain(root.start)
    const visit = (id: number, prefix: string, depth: number) => {
      if (id === FREE || depth > 64) return
      const e = entry(id)
      visit(e.left, prefix, depth + 1)
      visit(e.right, prefix, depth + 1)
      const path = prefix + e.name
      if (e.type === 2) this.streams.set(path, { path, size: e.size, start: e.start, dirOffset: e.o, id: e.id })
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

  /**
   * Akışları değiştirerek bileşik belgeyi BAŞTAN kurar (akışlar büyüyebilir).
   * Dizin girdileri (adlar, CLSID'ler, ağaç, zaman damgaları) bayt bayt korunur; sadece başlangıç sektörü / boyut güncellenir.
   */
  rebuild(updates: Map<string, Uint8Array>): Uint8Array {
    const ss = this.sectorSize, ms = this.miniSize, per = ss / 4
    for (const p of updates.keys()) if (!this.streams.has(p)) throw new Error(`Akış yok: ${p}`)
    const dir = new Uint8Array(this.dirSectors.length * ss)
    this.dirSectors.forEach((s, i) => dir.set(this.b.subarray(this.off(s), this.off(s) + ss), i * ss))
    const ddv = new DataView(dir.buffer)
    const content = new Map<number, Uint8Array>()
    for (const [p, ref] of this.streams) content.set(ref.id, updates.get(p) ?? this.read(p))
    // mini akış
    const minifat: number[] = []
    const miniParts: Uint8Array[] = []
    let miniCount = 0
    const big: { id: number; data: Uint8Array }[] = []
    for (const [id, data] of [...content].sort((a, b) => a[0] - b[0])) {
      const eo = id * 128
      ddv.setUint32(eo + 0x78, data.length, true)
      ddv.setUint32(eo + 0x7c, 0, true)
      if (data.length === 0) { ddv.setUint32(eo + 0x74, END, true); continue }
      if (data.length < this.cutoff) {
        const n = Math.ceil(data.length / ms)
        ddv.setUint32(eo + 0x74, miniCount, true)
        for (let i = 0; i < n; i++) minifat.push(i === n - 1 ? END : miniCount + i + 1)
        const padded = new Uint8Array(n * ms); padded.set(data)
        miniParts.push(padded)
        miniCount += n
      } else big.push({ id, data })
    }
    const miniStream = new Uint8Array(miniCount * ms)
    { let p = 0; for (const m of miniParts) { miniStream.set(m, p); p += m.length } }
    const nDir = this.dirSectors.length
    const nMiniFat = Math.ceil(minifat.length / per)
    const nMini = Math.ceil(miniStream.length / ss)
    const bigSecs = big.map(x => Math.ceil(x.data.length / ss))
    const nonFat = nDir + nMiniFat + nMini + bigSecs.reduce((a, b) => a + b, 0)
    let nFat = 1
    while (nFat * per < nonFat + nFat) nFat++
    if (nFat > 109) throw new Error('Dosya çok büyük (DIFAT desteklenmiyor)')
    const total = nFat + nonFat
    const fat = new Array<number>(nFat * per).fill(FREE)
    const out = new Uint8Array((total + 1) * ss)
    const odv = new DataView(out.buffer)
    let cur = 0
    const alloc = (n: number, data?: Uint8Array) => {
      const start = cur
      for (let i = 0; i < n; i++) fat[cur + i] = i === n - 1 ? END : cur + i + 1
      if (data) out.set(data.subarray(0, n * ss), (start + 1) * ss)
      cur += n
      return n ? start : END
    }
    for (let i = 0; i < nFat; i++) fat[cur++] = 0xfffffffd
    const dirStart = alloc(nDir)
    const mfBytes = new Uint8Array(nMiniFat * ss).fill(0xff)
    const mdv = new DataView(mfBytes.buffer)
    minifat.forEach((v, i) => mdv.setUint32(i * 4, v, true))
    const miniFatStart = alloc(nMiniFat, mfBytes)
    const miniStart = alloc(nMini, miniStream)
    big.forEach((x, i) => ddv.setUint32(x.id * 128 + 0x74, alloc(bigSecs[i], x.data), true))
    // kök girdi = mini akış kabı
    ddv.setUint32(0x74, miniStream.length ? miniStart : END, true)
    ddv.setUint32(0x78, miniStream.length, true)
    out.set(dir, (dirStart + 1) * ss)
    fat.forEach((v, i) => odv.setUint32(ss + i * 4, v, true))
    // başlık
    out.set(this.b.subarray(0, 0x4c), 0)
    odv.setUint32(0x28, this.u16(0x1a) === 4 ? nDir : 0, true)
    odv.setUint32(0x2c, nFat, true)
    odv.setUint32(0x30, dirStart, true)
    odv.setUint32(0x34, 0, true)
    odv.setUint32(0x3c, nMiniFat ? miniFatStart : END, true)
    odv.setUint32(0x40, nMiniFat, true)
    odv.setUint32(0x44, END, true)
    odv.setUint32(0x48, 0, true)
    for (let i = 0; i < 109; i++) odv.setUint32(0x4c + i * 4, i < nFat ? i : FREE, true)
    return out
  }
}
