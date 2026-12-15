// Dışa aktarma: seçilen bölümleri (PLC / HMI / Web SCADA) tek ZIP'te ve yazdırılabilir raporda toplar
import JSZip from 'jszip'
import { buildIoList, is32, modbusOf, modbusText } from '../model/addressing'
import { findController, findHmi } from '../model/catalog'
import type { PlcProject, Project, Screen, Tag } from '../model/types'
import { exportPlcOpen, gvlText, pouStText } from '../plc/plcopen'
import { exportSmbp, symbolCsv } from '../plc/smbp'
import { rungToSvg } from '../plc/il'
import { renderWidget, sampleValue } from '../shared/widgets'
import { fromBase64, patchVdz, type VdzVariable, type VdzVarType } from '../hmi/vdz'

const safe = (s: string) => s.replace(/[^\w\-. ğüşıöçĞÜŞİÖÇ]/g, '_').trim() || 'proje'
const csvCell = (c: unknown) => { const s = String(c ?? ''); return /[;,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
const csv = (rows: unknown[][], sep = ';') => '﻿' + rows.map(r => r.map(csvCell).join(sep)).join('\r\n')
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface ExportSel { plc: boolean; hmi: boolean; scada: boolean }

// ---------------- HMI ----------------
/** Vijeo Designer / Basic değişken adresi (Modbus TCP ekipmanı) */
export function hmiAddress(t: Tag, plc: PlcProject): string {
  if (plc.family === 'TM221') return t.address
  const m = modbusOf(t.address, plc.family, t.dataType)
  if (!m) return t.address
  if (m.area === 'coil') return `%M${m.address}`
  if (m.bit !== undefined) return `%MW${m.address}:X${m.bit}`
  return is32(t.dataType) ? `%MD${m.address}` : `%MW${m.address}`
}

const VD_TYPE: Record<string, string> = { BOOL: 'BOOL', INT: 'INT', UINT: 'UINT', WORD: 'UINT', DINT: 'DINT', UDINT: 'UDINT', DWORD: 'UDINT', REAL: 'REAL' }

export function hmiVariablesCsv(p: Project): string {
  // Vijeo Designer Basic Değişken Düzenleyici sütunları (gerçek projeden)
  const rows: unknown[][] = [['Name', 'Data Type', 'Data Source', 'Scan Group', 'Device Address', 'Alarm Group', 'Logging Group', 'Alias Name']]
  for (const t of p.plc.tags.filter(t => t.hmi && t.address)) rows.push([t.name, VD_TYPE[t.dataType], 'External', 'ModbusEquipment01', hmiAddress(t, p.plc), 'Disabled', 'None', ''])
  return csv(rows, ',')
}

const VDZ_TYPE: Record<string, VdzVarType> = { BOOL: 'BOOL', INT: 'INT', UINT: 'INT', WORD: 'INT', DINT: 'DINT', UDINT: 'DINT', DWORD: 'DINT', REAL: 'REAL' }

/** .vdz içine yazılacak değişkenler (HMI işaretli, adresli etiketler) */
export function vdzVariables(p: Project): VdzVariable[] {
  return p.plc.tags.filter(t => t.hmi && t.address).map(t => ({ name: t.name, type: VDZ_TYPE[t.dataType], address: hmiAddress(t, p.plc) }))
}

export function screenSvg(s: Screen, W: number, H: number): string {
  const body = s.widgets.map(w => {
    const inner = renderWidget(w, w.tag ? sampleValue(w) : undefined, { design: true })
    return `<g transform="translate(${w.x},${w.y})">${inner}</g>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${s.bg}"/>${body}</svg>`
}

function widgetTable(s: Screen, p: Project): string {
  const tagMap = new Map(p.plc.tags.map(t => [t.name, t]))
  const rows = s.widgets.map(w => {
    const t = w.tag ? tagMap.get(w.tag) : undefined
    const target = w.type === 'nav' ? p.hmi.screens.find(x => x.id === w.props.target)?.name ?? '' : ''
    return `<tr><td>${esc(w.type)}</td><td>${esc(w.text ?? '')}</td><td>${esc(w.tag ?? '')}</td><td>${esc(t ? hmiAddress(t, p.plc) : '')}</td><td>${w.x},${w.y} / ${w.w}×${w.h}</td><td>${esc(w.props.mode ?? target)}</td></tr>`
  }).join('')
  return `<table><tr><th>Nesne</th><th>Metin</th><th>Tag</th><th>Adres</th><th>Konum/Boyut</th><th>Davranış</th></tr>${rows}</table>`
}

// ---------------- Web SCADA ----------------
export function scadaConfig(p: Project) {
  const s = p.scada
  const tags = p.plc.tags.filter(t => t.scada).map(t => {
    const m = modbusOf(t.address, p.plc.family, t.dataType)
    return m ? { name: t.name, device: 'plc1', area: m.area, address: m.address, bit: m.bit ?? null, type: t.dataType, access: t.access, comment: t.comment, plcAddress: t.address } : null
  }).filter(Boolean)
  return {
    format: 'aipro-scada', version: 1, title: s.title, httpPort: s.httpPort, pollMs: s.pollMs, simulate: s.simulate,
    width: s.width, height: s.height,
    devices: [{ id: 'plc1', host: s.plcHost, port: s.plcPort, unitId: s.unitId, wordOrder: s.wordOrder, family: p.plc.family }],
    tags, pages: s.pages,
  }
}

// ---------------- PLC ----------------
function ioCsv(plc: PlcProject) {
  const sym = new Map(plc.tags.map(t => [t.address.toUpperCase(), t]))
  return csv([['Adres', 'Tip', 'Slot', 'Kanal', 'Modül', 'Sembol', 'Açıklama'], ...buildIoList(plc).map(io => {
    const t = sym.get(io.address.toUpperCase())
    return [io.address, io.kind, io.slot, io.channel, io.module, t?.name ?? '', t?.comment ?? '']
  })])
}

function tagsCsv(p: Project) {
  return csv([['Ad', 'Tip', 'Adres', 'Modbus', 'HMI', 'SCADA', 'Erişim', 'Açıklama'], ...p.plc.tags.map(t => [t.name, t.dataType, t.address, modbusText(modbusOf(t.address, p.plc.family, t.dataType)), t.hmi ? 'X' : '', t.scada ? 'X' : '', t.access, t.comment])])
}

export async function buildZip(p: Project, sel: ExportSel): Promise<{ blob: Blob; warnings: string[] }> {
  const zip = new JSZip()
  const warnings: string[] = []
  const root = zip.folder(safe(p.name))!
  root.file(`${safe(p.name)}.aipro.json`, JSON.stringify(p, null, 2))
  if (sel.plc) {
    const f = root.folder('PLC')!
    f.file('IO_listesi.csv', ioCsv(p.plc))
    f.file('Degiskenler.csv', tagsCsv(p))
    if (p.plc.family === 'TM221') {
      const r = exportSmbp(p.plc, p.name)
      warnings.push(...r.warnings.map(w => `PLC: ${w}`))
      f.file(`${safe(p.name)}.smbp`, '﻿' + r.xml)
      f.file('Sembol_listesi.csv', '﻿' + symbolCsv(p.plc.tags))
      const il = f.folder('IL')!
      p.plc.pous.forEach(pou => il.file(`${safe(pou.name)}.il.txt`, pou.rungs.map((r, i) => `(* Basamak ${i + 1}: ${r.name} - ${r.comment} *)\n${r.il}\n`).join('\n')))
      f.file('OKUBENI.txt', `Machine Expert Basic (${p.plc.controller})\n\n1) ${safe(p.name)}.smbp dosyasını Machine Expert Basic ile açın.\n   ${r.templated ? 'Dosya sizin şablonunuz üzerine üretildi (donanım şablondan).' : 'Şablonsuz üretildi. Açılmazsa: ME Basic\'te boş proje oluşturup donanımı ayarlayın, kaydedin ve Studio\'da PLC > Donanım > "Şablon .smbp yükle" ile yükleyin.'}\n2) Basamaklar IL olarak gelir. Her basamakta "Ladder" görünümüne geçebilirsiniz.\n3) Program > Derle ile kontrol edin.\n`)
    } else {
      f.file(`${safe(p.name)}_PLCopen.xml`, exportPlcOpen(p.plc, p.name))
      f.file('GVL.txt', gvlText(p.plc.tags))
      const st = f.folder('POU')!
      p.plc.pous.forEach(pou => st.file(`${safe(pou.name)}.st`, pouStText(pou)))
      const c = findController(p.plc.controller)
      f.file('OKUBENI.txt', `Machine Expert (${p.plc.controller})\n\n1) Machine Expert'te yeni proje: denetleyici ${p.plc.controller}.\n2) Donanım: ${[p.plc.controller, ...p.plc.modules.map(m => m.ref)].join(' + ')} (IO_listesi.csv'ye bakın; TM3 modül adreslerini ME atar).\n3) Ethernet: IP ${p.plc.ethernet.ip} / ${p.plc.ethernet.mask}${c?.ethernet ? ', Modbus TCP Server etkin' : ''}.\n4) Proje > PLCopenXML İçe Aktar > ${safe(p.name)}_PLCopen.xml (Application altına).\n5) Görev Yapılandırması > MAST görevine ${p.plc.pous.filter(x => x.kind === 'PROGRAM').map(x => x.name).join(', ')} programlarını ekleyin.\n6) Derle (F11).\n`)
    }
  }
  if (sel.hmi) {
    const f = root.folder('HMI')!
    const m = findHmi(p.hmi.model)
    const W = m?.width ?? 800, H = m?.height ?? 480
    f.file('Degiskenler_VijeoDesigner.csv', hmiVariablesCsv(p))
    if (p.hmi.vdzTemplate) {
      try {
        const r = await patchVdz(fromBase64(p.hmi.vdzTemplate), { ip: p.plc.ethernet.ip, port: 502, unitId: p.plc.ethernet.modbusUnitId, variables: vdzVariables(p), projectName: p.name })
        f.file(`${safe(p.name)}.vdz`, r.data)
        if (!r.changed) warnings.push('HMI: şablon .vdz içinde Modbus TCP ekipmanı bulunamadı, IP yamalanmadı')
        warnings.push(...r.warnings)
      } catch (e) { warnings.push(`HMI: .vdz yamalanamadı: ${(e as Error).message}`) }
    }
    if (p.plc.family === 'TM241') f.file('TM241_MachineExpert_haberlesme.txt', `TM241 + ${p.hmi.family === 'VDB' ? 'Vijeo Designer Basic' : 'Vijeo Designer'}\n\nCSV'deki adresler Modbus TCP içindir (%MW / %MX tablosu). Vijeo Designer ile Machine Expert native haberleşme (SoMachine Network / sembolik) tercih edilirse:\n1) Machine Expert: Application > Symbol Configuration'da şu değişkenleri yayınlayın: ${p.plc.tags.filter(t => t.hmi).map(t => t.name).join(', ')}\n2) Vijeo Designer: IO Manager > SoMachine Network sürücüsü, ekipman IP ${p.plc.ethernet.ip}.\n3) Değişkenleri "Symbol" kaynağından (Application.GVL.<ad>) bağlayın.\n(Doğrulanacak: VD sürüm/ekipman adları kurulumunuza göre değişebilir.)\n`)
    f.file('Ekranlar.json', JSON.stringify({ model: p.hmi.model, family: p.hmi.family, width: W, height: H, screens: p.hmi.screens }, null, 2))
    p.hmi.screens.forEach(s => f.file(`Ekran_${s.number}_${safe(s.name)}.svg`, screenSvg(s, W, H)))
    f.file('Ekran_tasarimi.html', printHtml(p, { plc: false, hmi: true, scada: false }))
    f.file('OKUBENI.txt', `${p.hmi.family === 'VDB' ? 'Vijeo Designer Basic' : 'Vijeo Designer'} - ${p.hmi.model} (${W}x${H})\n\n1) Yeni proje, hedef ${p.hmi.model}. Ekipman: Modbus TCP/IP, IP ${p.plc.ethernet.ip}, Unit ID ${p.plc.ethernet.modbusUnitId}.\n2) Değişkenler > İçe Aktar > Degiskenler_VijeoDesigner.csv\n3) Ekranları Ekran_tasarimi.html'deki koordinat tablosuna göre yerleştirin (SVG'ler birebir ölçektedir).\n\n${p.hmi.vdzTemplate ? `${safe(p.name)}.vdz: sizin şablonunuz, ekipman IP'si ${p.plc.ethernet.ip}:502 Unit ${p.plc.ethernet.modbusUnitId} olarak güncellendi ve HMI işaretli değişkenler (%M / %MW / %MD / %MF) doğrudan eklendi. Eklenemeyenler (ör. %I / %Q) için CSV kullanın.` : 'Not: HMI sekmesinden boş .vdz şablonunuzu yüklerseniz ekipman IP\'si yamalanmış .vdz de üretilir.'}\n`)
  }
  if (sel.scada) {
    const f = root.folder('WebSCADA')!
    f.file('scada-config.json', JSON.stringify(scadaConfig(p), null, 2))
    f.file('OKUBENI.txt', `AiPro Web SCADA hizmeti\n\n1) scada-config.json dosyasını hizmetin kurulu olduğu klasöre (AiPro.Scada.exe yanına) kopyalayın.\n2) Hizmeti yeniden başlatın:  sc stop AiProScada && sc start AiProScada\n3) Tarayıcı: http://<sunucu>:${p.scada.httpPort}\n\nSayfadaki "Düzenle" ile nesneler sürükle-bırak taşınabilir; Kaydet hizmete yazar.\n`)
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  return { blob, warnings }
}

export function download(name: string, data: Blob | string, type = 'application/octet-stream') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// ---------------- Yazdırma / rapor ----------------
export function printHtml(p: Project, sel: ExportSel): string {
  const parts: string[] = []
  const date = new Date().toLocaleString('tr-TR')
  parts.push(`<header><h1>${esc(p.name)}</h1><div>${esc(p.description)}</div><div class="meta">${esc(p.author)} · ${date} · AiPro Studio</div></header>`)
  if (sel.plc) {
    const plc = p.plc
    const res = (op: string) => {
      const t = plc.tags.find(t => t.name.toUpperCase() === op.toUpperCase() || t.address.toUpperCase() === op.toUpperCase())
      return t ? { name: t.name, address: t.address } : {}
    }
    parts.push(`<section><h2>PLC - ${plc.family === 'TM221' ? 'Machine Expert Basic' : 'Machine Expert'}</h2>
      <p><b>Denetleyici:</b> ${plc.controller} &nbsp; <b>Modüller:</b> ${plc.modules.map(m => m.ref).join(', ') || '-'} &nbsp; <b>IP:</b> ${plc.ethernet.ip}</p>
      <h3>Değişkenler</h3><table><tr><th>Ad</th><th>Tip</th><th>Adres</th><th>Modbus</th><th>HMI</th><th>SCADA</th><th>Açıklama</th></tr>
      ${plc.tags.map(t => `<tr><td>${esc(t.name)}</td><td>${t.dataType}</td><td>${esc(t.address)}</td><td>${modbusText(modbusOf(t.address, plc.family, t.dataType))}</td><td>${t.hmi ? '✓' : ''}</td><td>${t.scada ? '✓' : ''}</td><td>${esc(t.comment)}</td></tr>`).join('')}</table>`)
    parts.push(`<h3>G/Ç Listesi</h3><table class="io"><tr><th>Adres</th><th>Tip</th><th>Modül</th><th>Sembol</th></tr>${buildIoList(plc).map(io => { const t = plc.tags.find(t => t.address.toUpperCase() === io.address.toUpperCase()); return `<tr><td>${io.address}</td><td>${io.kind}</td><td>${io.module}</td><td>${esc(t?.name ?? '')}</td></tr>` }).join('')}</table>`)
    for (const pou of plc.pous) {
      parts.push(`<h3>${esc(pou.name)}</h3>${pou.comment ? `<p>${esc(pou.comment)}</p>` : ''}`)
      if (plc.family === 'TM221') {
        pou.rungs.forEach((r, i) => {
          const svg = rungToSvg(r.il, res)
          parts.push(`<div class="rung"><div class="rh"><b>${i + 1}. ${esc(r.name)}</b> ${esc(r.comment)}</div>${svg.svg ?? `<pre>${esc(r.il)}</pre>`}</div>`)
        })
      } else parts.push(`<pre>${esc(pou.declaration)}</pre><pre>${esc(pou.body)}</pre>`)
    }
    parts.push('</section>')
  }
  if (sel.hmi) {
    const m = findHmi(p.hmi.model)
    const W = m?.width ?? 800, H = m?.height ?? 480
    parts.push(`<section><h2>HMI - ${p.hmi.family === 'VDB' ? 'Vijeo Designer Basic' : 'Vijeo Designer'} · ${p.hmi.model} (${W}×${H})</h2>`)
    for (const s of p.hmi.screens) parts.push(`<div class="screen"><h3>Ekran ${s.number}: ${esc(s.name)}</h3><div class="shot">${screenSvg(s, W, H)}</div>${widgetTable(s, p)}</div>`)
    parts.push('</section>')
  }
  if (sel.scada) {
    const cfg = scadaConfig(p)
    parts.push(`<section><h2>Web SCADA - ${esc(p.scada.title)}</h2><p><b>PLC:</b> ${p.scada.plcHost}:${p.scada.plcPort} (Unit ${p.scada.unitId}) &nbsp; <b>Web:</b> http://sunucu:${p.scada.httpPort} &nbsp; <b>Tarama:</b> ${p.scada.pollMs} ms</p>
      <h3>Modbus Tag Listesi</h3><table><tr><th>Ad</th><th>Tip</th><th>PLC Adres</th><th>Modbus</th><th>Erişim</th></tr>${(cfg.tags as { name: string; type: string; plcAddress: string; area: string; address: number; bit: number | null; access: string }[]).map(t => `<tr><td>${esc(t.name)}</td><td>${t.type}</td><td>${t.plcAddress}</td><td>${t.area === 'coil' ? 'Coil' : 'HR'} ${t.address}${t.bit !== null ? '.' + t.bit : ''}</td><td>${t.access}</td></tr>`).join('')}</table>`)
    for (const s of p.scada.pages) parts.push(`<div class="screen"><h3>Sayfa: ${esc(s.name)}</h3><div class="shot">${screenSvg(s, p.scada.width, p.scada.height)}</div></div>`)
    parts.push('</section>')
  }
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(p.name)} - Rapor</title><style>
  body{font:13px Segoe UI,Arial,sans-serif;color:#1f2933;margin:24px}h1{margin:0}h2{border-bottom:3px solid #2d6cdf;padding-bottom:4px;margin-top:28px}
  header .meta{color:#7b8794;font-size:12px}table{border-collapse:collapse;width:100%;margin:8px 0 16px}td,th{border:1px solid #cbd2d9;padding:3px 6px;text-align:left}
  th{background:#eef1f5}.rung{border:1px solid #d9dee4;margin:6px 0;padding:4px;page-break-inside:avoid}.rung svg{max-width:100%;height:auto}.rh{font-size:12px;color:#52606d}
  pre{background:#f5f7fa;padding:8px;border:1px solid #e4e7eb;white-space:pre-wrap}.shot svg{max-width:100%;height:auto;border:1px solid #9aa5b1}.screen{page-break-inside:avoid}
  section{page-break-before:always}section:first-of-type{page-break-before:auto}@media print{body{margin:0}}</style></head><body>${parts.join('\n')}</body></html>`
}

export function openPrint(p: Project, sel: ExportSel) {
  const win = window.open('', '_blank')
  if (!win) { alert('Açılır pencere engellendi'); return }
  win.document.write(printHtml(p, sel))
  win.document.close()
  setTimeout(() => win.print(), 400)
}
