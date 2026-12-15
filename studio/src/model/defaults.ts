import { findHmi } from './catalog'
import type { DataType, HmiFamily, PlcFamily, Pou, Project, Rung, Screen, Tag, Widget, WidgetType } from './types'

let counter = 0
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const newTag = (name: string, dataType: DataType, address: string, comment = '', extra: Partial<Tag> = {}): Tag => ({
  id: uid('t'), name, dataType, address, comment, hmi: true, scada: true, access: 'RW', ...extra,
})

export const newRung = (il = '', name = '', comment = ''): Rung => ({ id: uid('r'), il, name, comment })

export const newPou = (family: PlcFamily, name: string): Pou => ({
  id: uid('p'), name, kind: 'PROGRAM', comment: '',
  rungs: family === 'TM221' ? [newRung('')] : [],
  declaration: `PROGRAM ${name}\nVAR\n\t\nEND_VAR`,
  body: '',
})

export const newScreen = (name: string, number: number, bg = '#d9dee4'): Screen => ({ id: uid('s'), name, number, bg, widgets: [] })

export const WIDGET_DEFAULTS: Record<WidgetType, Omit<Widget, 'id' | 'x' | 'y'>> = {
  label: { type: 'label', w: 160, h: 32, text: 'Metin', props: { color: '#1f2933', fontSize: 18, align: 'left' } },
  rect: { type: 'rect', w: 200, h: 120, props: { bg: '#ffffff', color: '#7b8794' } },
  lamp: { type: 'lamp', w: 60, h: 60, text: '', props: { onColor: '#2ecc40', offColor: '#56606b' } },
  button: { type: 'button', w: 140, h: 56, text: 'START', props: { mode: 'momentary', bg: '#2d6cdf', color: '#ffffff', fontSize: 18 } },
  toggle: { type: 'toggle', w: 110, h: 48, props: { onText: 'AÇIK', offText: 'KAPALI', onColor: '#2ecc40', offColor: '#9aa5b1' } },
  value: { type: 'value', w: 140, h: 44, props: { decimals: 1, unit: '', fontSize: 22, bg: '#0b1d2a', color: '#5cf2a0' } },
  input: { type: 'input', w: 140, h: 44, props: { decimals: 0, unit: '', min: 0, max: 32767, fontSize: 22, bg: '#ffffff', color: '#1f2933' } },
  bar: { type: 'bar', w: 50, h: 200, props: { min: 0, max: 100, color: '#2d6cdf', bg: '#e4e7eb' } },
  gauge: { type: 'gauge', w: 180, h: 140, props: { min: 0, max: 100, decimals: 0, unit: '', color: '#2d6cdf' } },
  tank: { type: 'tank', w: 120, h: 180, props: { min: 0, max: 100, color: '#3fa7f5', decimals: 0, unit: '%' } },
  motor: { type: 'motor', w: 90, h: 90, props: { onColor: '#2ecc40', offColor: '#9aa5b1' } },
  valve: { type: 'valve', w: 80, h: 70, props: { onColor: '#2ecc40', offColor: '#9aa5b1' } },
  pump: { type: 'pump', w: 90, h: 90, props: { onColor: '#2ecc40', offColor: '#9aa5b1' } },
  nav: { type: 'nav', w: 140, h: 48, text: 'Ana Ekran', props: { bg: '#3e4c59', color: '#ffffff', fontSize: 16 } },
  trend: { type: 'trend', w: 420, h: 220, props: { min: 0, max: 100, color: '#2d6cdf' } },
  alarm: { type: 'alarm', w: 420, h: 160, props: { fontSize: 14 } },
}

export const WIDGET_LABELS: Record<WidgetType, string> = {
  label: 'Metin', rect: 'Çerçeve', lamp: 'Lamba', button: 'Buton', toggle: 'Anahtar', value: 'Değer Göster',
  input: 'Değer Gir', bar: 'Bar', gauge: 'Gösterge', tank: 'Tank', motor: 'Motor', valve: 'Vana', pump: 'Pompa',
  nav: 'Ekran Geçiş', trend: 'Trend', alarm: 'Alarm Listesi',
}

export const newWidget = (type: WidgetType, x: number, y: number): Widget => {
  const d = WIDGET_DEFAULTS[type]
  return { ...structuredClone(d), id: uid('w'), x, y }
}

export function demoProject(plcFamily: PlcFamily = 'TM221', hmiFamily: HmiFamily = 'VDB'): Project {
  const tm221 = plcFamily === 'TM221'
  const tags: Tag[] = tm221 ? [
    newTag('BTN_START', 'BOOL', '%I0.0', 'Start butonu', { hmi: false, scada: false }),
    newTag('BTN_STOP', 'BOOL', '%I0.1', 'Stop butonu (NC)', { hmi: false, scada: false }),
    newTag('MOTOR1', 'BOOL', '%Q0.0', 'Motor kontaktörü', { hmi: false, scada: false }),
    newTag('HMI_START', 'BOOL', '%M0', 'HMI/SCADA start'),
    newTag('HMI_STOP', 'BOOL', '%M1', 'HMI/SCADA stop'),
    newTag('MOTOR1_RUN', 'BOOL', '%M2', 'Motor çalışıyor', { access: 'R' }),
    newTag('SEVIYE', 'INT', '%MW100', 'Tank seviyesi %', { access: 'R' }),
    newTag('SET_SEVIYE', 'INT', '%MW101', 'Seviye ayar değeri'),
  ] : [
    newTag('BTN_START', 'BOOL', '%IX0.0', 'Start butonu', { hmi: false, scada: false }),
    newTag('BTN_STOP', 'BOOL', '%IX0.1', 'Stop butonu (NC)', { hmi: false, scada: false }),
    newTag('MOTOR1', 'BOOL', '%QX0.0', 'Motor kontaktörü', { hmi: false, scada: false }),
    newTag('HMI_START', 'BOOL', '%MX0.0', 'HMI/SCADA start'),
    newTag('HMI_STOP', 'BOOL', '%MX0.1', 'HMI/SCADA stop'),
    newTag('MOTOR1_RUN', 'BOOL', '%MX0.2', 'Motor çalışıyor', { access: 'R' }),
    newTag('SEVIYE', 'INT', '%MW100', 'Tank seviyesi %', { access: 'R' }),
    newTag('SET_SEVIYE', 'INT', '%MW101', 'Seviye ayar değeri'),
  ]
  const pou = newPou(plcFamily, tm221 ? 'Ana_Program' : 'PLC_PRG')
  if (tm221) {
    pou.rungs = [
      newRung('LD    %I0.0\nOR    %M0\nOR    %Q0.0\nAND   %I0.1\nANDN  %M1\nST    %Q0.0', 'Motor 1', 'Start/Stop mühürleme devresi'),
      newRung('LD    %Q0.0\nST    %M2', 'Durum', 'Motor durumu HMI/SCADA için'),
      newRung('LD    %M0\nOR    %M1\nR     %M0\nR     %M1', 'Reset', 'HMI butonlarını sıfırla'),
    ]
  } else {
    pou.body = '// Motor 1 start/stop\nMOTOR1 := (BTN_START OR HMI_START OR MOTOR1) AND BTN_STOP AND NOT HMI_STOP;\nMOTOR1_RUN := MOTOR1;\n\n// HMI butonlarını sıfırla\nHMI_START := FALSE;\nHMI_STOP := FALSE;'
    pou.declaration = 'PROGRAM PLC_PRG\nVAR\nEND_VAR'
  }
  const hmiModel = hmiFamily === 'VDB' ? 'HMIGXU3512' : 'HMIST6400'
  const hm = findHmi(hmiModel)!
  const scr = newScreen('Ana Ekran', 1)
  scr.widgets = [
    { ...newWidget('label', 20, 12), text: 'MOTOR 1 KONTROL', props: { ...WIDGET_DEFAULTS.label.props, fontSize: 26 }, w: 360, h: 40 },
    { ...newWidget('motor', 40, 90), tag: 'MOTOR1_RUN' },
    { ...newWidget('button', 170, 90), text: 'START', tag: 'HMI_START', props: { ...WIDGET_DEFAULTS.button.props, bg: '#1f9d55', mode: 'set' } },
    { ...newWidget('button', 170, 160), text: 'STOP', tag: 'HMI_STOP', props: { ...WIDGET_DEFAULTS.button.props, bg: '#d64545', mode: 'set' } },
    { ...newWidget('tank', 400, 80), tag: 'SEVIYE' },
    { ...newWidget('label', 540, 90), text: 'Seviye ayar:' },
    { ...newWidget('input', 540, 130), tag: 'SET_SEVIYE', props: { ...WIDGET_DEFAULTS.input.props, unit: '%', max: 100 } },
  ]
  const scadaPage = structuredClone(scr)
  scadaPage.id = uid('s')
  scadaPage.bg = '#eef1f5'
  scadaPage.widgets.push({ ...newWidget('trend', 40, 300), tag: 'SEVIYE' })
  return {
    format: 'aipro', version: 1, name: 'Yeni Proje', author: '', description: '',
    parts: { plc: true, hmi: true, scada: true },
    plc: {
      family: plcFamily,
      controller: tm221 ? 'TM221CE24T' : 'TM241CE24T',
      modules: [],
      ethernet: { ip: '192.168.1.10', mask: '255.255.255.0', gateway: '0.0.0.0', modbusServer: true, modbusUnitId: 255 },
      tags, pous: [pou],
    },
    hmi: { family: hmiFamily, model: hmiModel, screens: [scr] },
    scada: {
      title: 'Web SCADA', httpPort: 8080, pollMs: 500, wordOrder: 'LowFirst', plcHost: '192.168.1.10', plcPort: 502, unitId: 255,
      width: Math.max(1024, hm.width), height: 640, pages: [scadaPage], simulate: false,
    },
  }
}
