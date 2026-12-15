// Donanım kataloğu. Değerler Schneider Electric kataloglarından derlenmiştir;
// yeni bir referans eklemek için listeye bir satır eklemek yeterlidir.
import type { HmiFamily, PlcFamily } from './types'

export interface ControllerDef {
  ref: string
  family: PlcFamily
  di: number
  dq: number
  ai: number
  aq: number
  ethernet: boolean
  output: 'Röle' | 'Transistör (Source)' | 'Transistör (Sink)'
  note?: string
}

export type ModuleKind = 'DI' | 'DQ' | 'DM' | 'AI' | 'AQ' | 'AM' | 'TI' | 'COM'

export interface ModuleDef {
  ref: string
  kind: ModuleKind
  di: number
  dq: number
  ai: number
  aq: number
  desc: string
}

const c = (ref: string, family: PlcFamily, di: number, dq: number, ai: number, ethernet: boolean, output: ControllerDef['output'], note?: string): ControllerDef =>
  ({ ref, family, di, dq, ai, aq: 0, ethernet, output, note })

export const CONTROLLERS: ControllerDef[] = [
  // ---- Modicon M221 (Machine Expert Basic) ----
  c('TM221C16R', 'TM221', 9, 7, 2, false, 'Röle', 'Ethernet yok - Modbus TCP için CE serisi seçin'),
  c('TM221C16T', 'TM221', 9, 7, 2, false, 'Transistör (Source)'),
  c('TM221C24R', 'TM221', 14, 10, 2, false, 'Röle'),
  c('TM221C24T', 'TM221', 14, 10, 2, false, 'Transistör (Source)'),
  c('TM221C40R', 'TM221', 24, 16, 2, false, 'Röle'),
  c('TM221C40T', 'TM221', 24, 16, 2, false, 'Transistör (Source)'),
  c('TM221CE16R', 'TM221', 9, 7, 2, true, 'Röle'),
  c('TM221CE16T', 'TM221', 9, 7, 2, true, 'Transistör (Source)'),
  c('TM221CE16U', 'TM221', 9, 7, 2, true, 'Transistör (Sink)'),
  c('TM221CE24R', 'TM221', 14, 10, 2, true, 'Röle'),
  c('TM221CE24T', 'TM221', 14, 10, 2, true, 'Transistör (Source)'),
  c('TM221CE24U', 'TM221', 14, 10, 2, true, 'Transistör (Sink)'),
  c('TM221CE40R', 'TM221', 24, 16, 2, true, 'Röle'),
  c('TM221CE40T', 'TM221', 24, 16, 2, true, 'Transistör (Source)'),
  c('TM221CE40U', 'TM221', 24, 16, 2, true, 'Transistör (Sink)'),
  c('TM221M16R', 'TM221', 8, 8, 2, false, 'Röle'),
  c('TM221M16T', 'TM221', 8, 8, 2, false, 'Transistör (Source)'),
  c('TM221ME16R', 'TM221', 8, 8, 2, true, 'Röle'),
  c('TM221ME16T', 'TM221', 8, 8, 2, true, 'Transistör (Source)'),
  c('TM221M32TK', 'TM221', 16, 16, 2, false, 'Transistör (Source)'),
  c('TM221ME32TK', 'TM221', 16, 16, 2, true, 'Transistör (Source)'),
  // ---- Modicon M241 (Machine Expert / CODESYS) ----
  c('TM241C24R', 'TM241', 14, 10, 0, false, 'Röle'),
  c('TM241C24T', 'TM241', 14, 10, 0, false, 'Transistör (Source)'),
  c('TM241C24U', 'TM241', 14, 10, 0, false, 'Transistör (Sink)'),
  c('TM241CE24R', 'TM241', 14, 10, 0, true, 'Röle'),
  c('TM241CE24T', 'TM241', 14, 10, 0, true, 'Transistör (Source)'),
  c('TM241CE24U', 'TM241', 14, 10, 0, true, 'Transistör (Sink)'),
  c('TM241CEC24R', 'TM241', 14, 10, 0, true, 'Röle', 'CANopen master'),
  c('TM241CEC24T', 'TM241', 14, 10, 0, true, 'Transistör (Source)', 'CANopen master'),
  c('TM241CEC24U', 'TM241', 14, 10, 0, true, 'Transistör (Sink)', 'CANopen master'),
  c('TM241C40R', 'TM241', 24, 16, 0, false, 'Röle'),
  c('TM241C40T', 'TM241', 24, 16, 0, false, 'Transistör (Source)'),
  c('TM241C40U', 'TM241', 24, 16, 0, false, 'Transistör (Sink)'),
  c('TM241CE40R', 'TM241', 24, 16, 0, true, 'Röle'),
  c('TM241CE40T', 'TM241', 24, 16, 0, true, 'Transistör (Source)'),
  c('TM241CE40U', 'TM241', 24, 16, 0, true, 'Transistör (Sink)'),
]

const m = (ref: string, kind: ModuleKind, di: number, dq: number, ai: number, aq: number, desc: string): ModuleDef =>
  ({ ref, kind, di, dq, ai, aq, desc })

/** TM3 genişleme modülleri - hem M221 hem M241 ile kullanılır */
export const MODULES: ModuleDef[] = [
  m('TM3DI8', 'DI', 8, 0, 0, 0, '8 DI 24VDC, vidalı klemens'),
  m('TM3DI8A', 'DI', 8, 0, 0, 0, '8 DI 120VAC'),
  m('TM3DI16', 'DI', 16, 0, 0, 0, '16 DI 24VDC, vidalı klemens'),
  m('TM3DI16K', 'DI', 16, 0, 0, 0, '16 DI 24VDC, HE10 konnektör'),
  m('TM3DI32K', 'DI', 32, 0, 0, 0, '32 DI 24VDC, HE10 konnektör'),
  m('TM3DQ8R', 'DQ', 0, 8, 0, 0, '8 DQ röle 2A'),
  m('TM3DQ8T', 'DQ', 0, 8, 0, 0, '8 DQ transistör source 0.5A'),
  m('TM3DQ8U', 'DQ', 0, 8, 0, 0, '8 DQ transistör sink 0.5A'),
  m('TM3DQ16R', 'DQ', 0, 16, 0, 0, '16 DQ röle 2A'),
  m('TM3DQ16T', 'DQ', 0, 16, 0, 0, '16 DQ transistör source'),
  m('TM3DQ16TK', 'DQ', 0, 16, 0, 0, '16 DQ transistör source, HE10'),
  m('TM3DQ32TK', 'DQ', 0, 32, 0, 0, '32 DQ transistör source, HE10'),
  m('TM3DM8R', 'DM', 4, 4, 0, 0, '4 DI + 4 DQ röle'),
  m('TM3DM24R', 'DM', 16, 8, 0, 0, '16 DI + 8 DQ röle'),
  m('TM3AI2H', 'AI', 0, 0, 2, 0, '2 AI 16 bit, 0-10V / 4-20mA'),
  m('TM3AI4', 'AI', 0, 0, 4, 0, '4 AI 12 bit, 0-10V / 4-20mA'),
  m('TM3AI8', 'AI', 0, 0, 8, 0, '8 AI 12 bit, 0-10V / 4-20mA'),
  m('TM3AQ2', 'AQ', 0, 0, 0, 2, '2 AQ 12 bit, 0-10V / 4-20mA'),
  m('TM3AQ4', 'AQ', 0, 0, 0, 4, '4 AQ 12 bit, 0-10V / 4-20mA'),
  m('TM3AM6', 'AM', 0, 0, 4, 2, '4 AI + 2 AQ 12 bit'),
  m('TM3TM3', 'AM', 0, 0, 2, 1, '2 sıcaklık/AI + 1 AQ'),
  m('TM3TI4', 'TI', 0, 0, 4, 0, '4 sıcaklık girişi (TC/RTD)'),
  m('TM3TI4D', 'TI', 0, 0, 4, 0, '4 termokupl girişi'),
  m('TM3TI8T', 'TI', 0, 0, 8, 0, '8 sıcaklık girişi (TC/NTC/PTC)'),
]

export const MAX_MODULES = 7 // TM3 veri yolu genişletici olmadan (genişletici ile 14)

export interface HmiModelDef {
  ref: string
  family: HmiFamily
  size: string
  width: number
  height: number
  ethernet: boolean
}

export const HMI_MODELS: HmiModelDef[] = [
  // Vijeo Designer Basic
  { ref: 'HMIGXU3500', family: 'VDB', size: '7"', width: 800, height: 480, ethernet: false },
  { ref: 'HMIGXU3512', family: 'VDB', size: '7"', width: 800, height: 480, ethernet: true },
  { ref: 'HMIGXU5500', family: 'VDB', size: '10.1"', width: 1024, height: 600, ethernet: false },
  { ref: 'HMIGXU5512', family: 'VDB', size: '10.1"', width: 1024, height: 600, ethernet: true },
  { ref: 'HMIGXO3501', family: 'VDB', size: '7"', width: 800, height: 480, ethernet: false },
  { ref: 'HMIGXO3502', family: 'VDB', size: '7"', width: 800, height: 480, ethernet: true },
  { ref: 'HMIGXO5502', family: 'VDB', size: '10.1"', width: 1024, height: 600, ethernet: true },
  { ref: 'HMIET6400', family: 'VDB', size: '7"', width: 800, height: 480, ethernet: true },
  { ref: 'HMIET6500', family: 'VDB', size: '10"', width: 1024, height: 600, ethernet: true },
  { ref: 'HMIET6600', family: 'VDB', size: '12"', width: 1280, height: 800, ethernet: true },
  // Vijeo Designer
  { ref: 'HMISTU655', family: 'VD', size: '3.5"', width: 320, height: 240, ethernet: true },
  { ref: 'HMISTU855', family: 'VD', size: '5.7"', width: 320, height: 240, ethernet: true },
  { ref: 'HMIST6200', family: 'VD', size: '4.3"', width: 480, height: 272, ethernet: true },
  { ref: 'HMIST6400', family: 'VD', size: '7"', width: 800, height: 480, ethernet: true },
  { ref: 'HMIST6500', family: 'VD', size: '10"', width: 1024, height: 600, ethernet: true },
  { ref: 'HMIST6600', family: 'VD', size: '12"', width: 1280, height: 800, ethernet: true },
  { ref: 'HMIGTO2310', family: 'VD', size: '5.7"', width: 320, height: 240, ethernet: true },
  { ref: 'HMIGTO4310', family: 'VD', size: '7.5"', width: 640, height: 480, ethernet: true },
  { ref: 'HMIGTO5310', family: 'VD', size: '10.4"', width: 640, height: 480, ethernet: true },
  { ref: 'HMIGTO6310', family: 'VD', size: '12.1"', width: 800, height: 600, ethernet: true },
  { ref: 'HMIGTO7310', family: 'VD', size: '15"', width: 1024, height: 768, ethernet: true },
]

export const findController = (ref: string) => CONTROLLERS.find(x => x.ref === ref)
/** "/G" son eki yaylı klemens versiyonudur (ör. TM3DI16/G); G/Ç yapısı vidalı ile aynıdır */
export const baseModuleRef = (ref: string) => ref.trim().toUpperCase().replace(/\/G$/, '')
export const findModule = (ref: string) => MODULES.find(x => x.ref === baseModuleRef(ref))
export const findHmi = (ref: string) => HMI_MODELS.find(x => x.ref === ref)
