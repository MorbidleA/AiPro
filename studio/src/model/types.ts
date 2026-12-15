// AiPro Studio - ortak proje modeli
// PLC, HMI ve Web SCADA aynı değişken (tag) listesini paylaşır. Bağlantı noktası tag adıdır.

export type PlcFamily = 'TM221' | 'TM241'
export type HmiFamily = 'VDB' | 'VD' // VDB = Vijeo Designer Basic, VD = Vijeo Designer

export type DataType = 'BOOL' | 'INT' | 'UINT' | 'WORD' | 'DINT' | 'UDINT' | 'DWORD' | 'REAL'
export const DATA_TYPES: DataType[] = ['BOOL', 'INT', 'UINT', 'WORD', 'DINT', 'UDINT', 'DWORD', 'REAL']

export interface Tag {
  id: string
  name: string
  dataType: DataType
  /** PLC adresi: %I0.0, %Q0.1, %M10, %MW100, %MD20, %MF30 (TM221) / %IX0.0, %QX0.0, %MX10.3, %MW100, %MD50 (TM241). Boş = adressiz (sadece TM241 iç değişkeni). */
  address: string
  comment: string
  initial?: string
  /** HMI'ya aktarılsın mı */
  hmi: boolean
  /** Web SCADA'ya aktarılsın mı */
  scada: boolean
  /** Okuma/yazma yetkisi (HMI + SCADA) */
  access: 'R' | 'RW'
}

export interface ModuleInstance {
  id: string
  ref: string
}

/** TM221 (Machine Expert Basic) basamağı - IL metni ile tutulur, merdiven olarak çizilir */
export interface Rung {
  id: string
  name: string
  comment: string
  il: string
  /** .smbp'den gelen orijinal merdiven XML'i; IL değişmediyse dışa aktarımda aynen geri yazılır */
  native?: { il: string; ladder: string; ladderSelected: boolean }
}

export type PouKind = 'PROGRAM' | 'FUNCTION_BLOCK' | 'FUNCTION'

export interface Pou {
  id: string
  name: string
  kind: PouKind
  comment: string
  /** TM221: basamak listesi */
  rungs: Rung[]
  /** TM241: IEC bildirimi (VAR ... END_VAR) */
  declaration: string
  /** TM241: ST gövdesi */
  body: string
  /** FUNCTION için dönüş tipi */
  returnType?: string
}

export interface EthernetSettings {
  ip: string
  mask: string
  gateway: string
  modbusServer: boolean
  modbusUnitId: number
}

export type TimerType = 'TON' | 'TOF' | 'TP'
export type TimerBase = '1ms' | '10ms' | '100ms' | '1s' | '1min'
/** TM221 %TMi yapılandırması (ME Basic: SoftwareConfiguration/Timers/TimerTM) */
export interface TimerCfg {
  address: string
  type: TimerType
  base: TimerBase
  preset: number
}

/** TM221 %Ci yapılandırması (ME Basic: SoftwareConfiguration/Counters/Counter) */
export interface CounterCfg {
  address: string
  preset: number
}

export interface PlcProject {
  family: PlcFamily
  controller: string
  modules: ModuleInstance[]
  ethernet: EthernetSettings
  tags: Tag[]
  pous: Pou[]
  /** TM221 zamanlayıcıları (%TM). Programda kullanılıp burada olmayanlar TON / 1 s / 0 kabul edilir. */
  timers?: TimerCfg[]
  /** TM221 sayaçları (%C), ön ayar 0..65535 */
  counters?: CounterCfg[]
  /** İçe aktarılan / kullanıcının verdiği boş .smbp şablonu (ham XML). Export bunu yamalar. */
  smbpTemplate?: string
  smbpTemplateName?: string
}

export type WidgetType =
  | 'label' | 'rect' | 'lamp' | 'button' | 'toggle' | 'value' | 'input'
  | 'bar' | 'gauge' | 'tank' | 'motor' | 'valve' | 'pump' | 'nav' | 'trend' | 'alarm'

export type ButtonMode = 'momentary' | 'toggle' | 'set' | 'reset'

export interface Widget {
  id: string
  type: WidgetType
  x: number
  y: number
  w: number
  h: number
  /** bağlı tag adı */
  tag?: string
  text?: string
  /** görünüm ve davranış ayarları */
  props: WidgetProps
}

export interface WidgetProps {
  color?: string
  onColor?: string
  offColor?: string
  bg?: string
  fontSize?: number
  min?: number
  max?: number
  decimals?: number
  unit?: string
  mode?: ButtonMode
  target?: string // nav: hedef ekran id
  onText?: string
  offText?: string
  align?: 'left' | 'center' | 'right'
  /** trend: ek tagler (virgülle) */
  tags2?: string
  /** alarm: limitler */
  alarmHigh?: number
  alarmLow?: number
}

export interface Screen {
  id: string
  name: string
  number: number
  bg: string
  widgets: Widget[]
}

export interface HmiProject {
  family: HmiFamily
  model: string
  screens: Screen[]
  /** Kullanıcının boş Vijeo Designer Basic projesi (.vdz, base64). Dışa aktarmada IP/port/Unit ID yamalanır. */
  vdzTemplate?: string
  vdzTemplateName?: string
}

export interface ScadaProject {
  title: string
  httpPort: number
  pollMs: number
  /** 32 bit değerlerde kelime sırası: 'LowFirst' = Schneider M221/M241 varsayılanı */
  wordOrder: 'LowFirst' | 'HighFirst'
  plcHost: string
  plcPort: number
  unitId: number
  width: number
  height: number
  pages: Screen[]
  simulate: boolean
}

export interface ProjectParts {
  plc: boolean
  hmi: boolean
  scada: boolean
}

export interface Project {
  format: 'aipro'
  version: 1
  name: string
  author: string
  description: string
  parts: ProjectParts
  plc: PlcProject
  hmi: HmiProject
  scada: ScadaProject
}
