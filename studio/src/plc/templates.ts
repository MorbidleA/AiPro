// Hazır fonksiyon şablonları: her şablon TM221 (IL basamakları) ve TM241 (ST) kodu üretir.
import type { CounterCfg, DataType, PlcFamily, TimerCfg } from '../model/types'

export interface TplParam {
  key: string
  label: string
  dataType: DataType
  /** varsayılan tag adı */
  def: string
  kind?: 'number'
}

export interface TplResult {
  rungs: { name: string; comment: string; il: string }[]
  st: string
  stDecl: string[]
  /** gereken tagler: anahtar -> veri tipi */
  notes: string[]
  /** TM221 zamanlayıcı yapılandırması (ME Basic Timers bölümüne yazılır) */
  timers?: TimerCfg[]
  /** TM221 sayaç yapılandırması */
  counters?: CounterCfg[]
}

export interface Template {
  id: string
  name: string
  desc: string
  params: TplParam[]
  build: (p: Record<string, string>, family: PlcFamily, idx: number) => TplResult
}

const L = (...lines: string[]) => lines.join('\n')

export const TEMPLATES: Template[] = [
  {
    id: 'motor', name: 'Motor Start/Stop (mühürleme)', desc: 'Start, NC stop, termik arıza ve HMI komutları ile motor kontrolü',
    params: [
      { key: 'start', label: 'Start butonu', dataType: 'BOOL', def: 'BTN_START' },
      { key: 'stop', label: 'Stop butonu (NC)', dataType: 'BOOL', def: 'BTN_STOP' },
      { key: 'fault', label: 'Termik arıza (NC)', dataType: 'BOOL', def: 'TERMIK_OK' },
      { key: 'hmiStart', label: 'HMI start', dataType: 'BOOL', def: 'HMI_START' },
      { key: 'hmiStop', label: 'HMI stop', dataType: 'BOOL', def: 'HMI_STOP' },
      { key: 'out', label: 'Motor çıkışı', dataType: 'BOOL', def: 'MOTOR' },
    ],
    build: (p) => ({
      rungs: [{ name: 'Motor', comment: 'Start/Stop mühürleme', il: L(`LD    ${p.start}`, `OR    ${p.hmiStart}`, `OR    ${p.out}`, `AND   ${p.stop}`, `AND   ${p.fault}`, `ANDN  ${p.hmiStop}`, `ST    ${p.out}`) },
        { name: 'HMI Reset', comment: 'HMI butonlarını sıfırla', il: L(`LD    1`, `R     ${p.hmiStart}`, `R     ${p.hmiStop}`) }],
      st: L(`// Motor start/stop`, `${p.out} := (${p.start} OR ${p.hmiStart} OR ${p.out}) AND ${p.stop} AND ${p.fault} AND NOT ${p.hmiStop};`, `${p.hmiStart} := FALSE;`, `${p.hmiStop} := FALSE;`),
      stDecl: [], notes: [],
    }),
  },
  {
    id: 'ton', name: 'Gecikmeli Çekme (TON)', desc: 'Giriş belirli süre aktif kalınca çıkış verir',
    params: [
      { key: 'in', label: 'Giriş', dataType: 'BOOL', def: 'GIRIS' },
      { key: 'out', label: 'Çıkış', dataType: 'BOOL', def: 'CIKIS' },
      { key: 'sec', label: 'Süre (sn)', dataType: 'INT', def: '5', kind: 'number' },
    ],
    build: (p, _f, i) => ({
      rungs: [{ name: `Zamanlayıcı ${i}`, comment: `%TM${i}: TON, ${p.sec} sn`, il: L(`BLK   %TM${i}`, `LD    ${p.in}`, `IN`, `OUT_BLK`, `LD    Q`, `ST    ${p.out}`, `END_BLK`) }],
      timers: [Number.isInteger(+p.sec)
        ? { address: `%TM${i}`, type: 'TON', base: '1s', preset: +p.sec }
        : { address: `%TM${i}`, type: 'TON', base: '100ms', preset: Math.round(+p.sec * 10) }],
      st: L(`tonGecikme${i}(IN := ${p.in}, PT := T#${p.sec}S);`, `${p.out} := tonGecikme${i}.Q;`),
      stDecl: [`tonGecikme${i} : TON;`], notes: Number.isInteger(+p.sec) ? [] : ['Kesirli süre 100 ms taban ile yazılır'],
    }),
  },
  {
    id: 'ctu', name: 'Sayaç (yukarı)', desc: 'Darbeleri sayar, ön ayara ulaşınca çıkış verir',
    params: [
      { key: 'cu', label: 'Sayma girişi', dataType: 'BOOL', def: 'SAYAC_GIRIS' },
      { key: 'rst', label: 'Reset', dataType: 'BOOL', def: 'SAYAC_RESET' },
      { key: 'out', label: 'Ön ayara ulaştı', dataType: 'BOOL', def: 'SAYAC_TAMAM' },
      { key: 'pv', label: 'Ön ayar', dataType: 'INT', def: '10', kind: 'number' },
    ],
    build: (p, _f, i) => ({
      rungs: [{ name: `Sayaç ${i}`, comment: `%C${i}: ${p.pv} adet (CU sayar, R sıfırlar, D = ön ayara ulaştı)`, il: L(`BLK   %C${i}`, `LD    ${p.rst}`, `R`, `LD    ${p.cu}`, `CU`, `OUT_BLK`, `LD    D`, `ST    ${p.out}`, `END_BLK`) }],
      counters: [{ address: `%C${i}`, preset: Math.max(0, Math.min(65535, Math.round(+p.pv) || 0)) }],
      st: L(`sayac${i}(CU := ${p.cu}, RESET := ${p.rst}, PV := ${p.pv});`, `${p.out} := sayac${i}.Q;`),
      stDecl: [`sayac${i} : CTU;`], notes: [],
    }),
  },
  {
    id: 'blink', name: 'Flaşör (yanıp sönme)', desc: 'Etkinken çıkışı periyodik olarak açar/kapatır',
    params: [
      { key: 'en', label: 'Etkin', dataType: 'BOOL', def: 'FLASOR_EN' },
      { key: 'out', label: 'Çıkış', dataType: 'BOOL', def: 'FLASOR' },
    ],
    build: (p) => ({
      rungs: [{ name: 'Flaşör', comment: '%S6 = 1 sn sistem saati', il: L(`LD    ${p.en}`, `AND   %S6`, `ST    ${p.out}`) }],
      st: L(`blinkTmr(IN := ${p.en} AND NOT blinkTmr.Q, PT := T#500MS);`, `IF blinkTmr.Q THEN blinkState := NOT blinkState; END_IF`, `${p.out} := ${p.en} AND blinkState;`),
      stDecl: ['blinkTmr : TON;', 'blinkState : BOOL;'], notes: [],
    }),
  },
  {
    id: 'scale', name: 'Analog Ölçekleme', desc: 'Ham analog değeri mühendislik birimine çevirir (REAL)',
    params: [
      { key: 'raw', label: 'Ham analog giriş', dataType: 'INT', def: 'AI_HAM' },
      { key: 'out', label: 'Ölçekli değer', dataType: 'REAL', def: 'BASINC' },
      { key: 'rmax', label: 'Ham max (ör. 1000/10000/32767)', dataType: 'INT', def: '1000', kind: 'number' },
      { key: 'emax', label: 'Mühendislik max', dataType: 'INT', def: '10', kind: 'number' },
    ],
    build: (p) => ({
      rungs: [{ name: 'Ölçekleme', comment: `${p.raw} 0..${p.rmax} -> ${p.out} 0..${p.emax}`, il: L(`LD    1`, `[ ${p.out} := INT_TO_REAL(${p.raw}) * ${(+p.emax).toFixed(1)} / ${(+p.rmax).toFixed(1)} ]`) }],
      st: `${p.out} := INT_TO_REAL(${p.raw}) * ${(+p.emax).toFixed(1)} / ${(+p.rmax).toFixed(1)};`,
      stDecl: [], notes: [],
    }),
  },
  {
    id: 'alarm', name: 'Alarm (mühürlü + reset)', desc: 'Değer limiti aşınca alarm mühürler, reset ile silinir',
    params: [
      { key: 'val', label: 'İzlenen değer', dataType: 'INT', def: 'SICAKLIK' },
      { key: 'lim', label: 'Limit', dataType: 'INT', def: '80', kind: 'number' },
      { key: 'rst', label: 'Alarm reset', dataType: 'BOOL', def: 'ALARM_RESET' },
      { key: 'alm', label: 'Alarm biti', dataType: 'BOOL', def: 'ALARM_YUKSEK' },
    ],
    build: (p) => ({
      rungs: [{ name: 'Alarm', comment: `${p.val} > ${p.lim}`, il: L(`LD    [ ${p.val} > ${p.lim} ]`, `S     ${p.alm}`) },
        { name: 'Alarm reset', comment: '', il: L(`LD    ${p.rst}`, `AND   [ ${p.val} <= ${p.lim} ]`, `R     ${p.alm}`) },
        { name: 'Reset bitini sil', comment: '', il: L(`LD    1`, `R     ${p.rst}`) }],
      st: L(`IF ${p.val} > ${p.lim} THEN ${p.alm} := TRUE; END_IF`, `IF ${p.rst} AND ${p.val} <= ${p.lim} THEN ${p.alm} := FALSE; END_IF`, `${p.rst} := FALSE;`),
      stDecl: [], notes: [],
    }),
  },
  {
    id: 'hours', name: 'Çalışma Saati Sayacı', desc: 'Motor çalışırken dakika ve saat sayar',
    params: [
      { key: 'run', label: 'Çalışıyor biti', dataType: 'BOOL', def: 'MOTOR' },
      { key: 'min', label: 'Dakika', dataType: 'INT', def: 'CALISMA_DK' },
      { key: 'hr', label: 'Saat', dataType: 'INT', def: 'CALISMA_SAAT' },
      { key: 'prev', label: 'Önceki %S7 (kenar biti)', dataType: 'BOOL', def: 'DK_ONCEKI' },
    ],
    build: (p) => ({
      rungs: [{ name: 'Dakika', comment: '%S7 = 1 dk sistem saati; kenar, önceki değer bitiyle (ME Basic kenarı sadece %I/%M\'de kabul eder)', il: L(`LD    %S7`, `ANDN  ${p.prev}`, `AND   ${p.run}`, `[ ${p.min} := ${p.min} + 1 ]`) },
        { name: 'Önceki %S7', comment: '', il: L(`LD    %S7`, `ST    ${p.prev}`) },
        { name: 'Saat', comment: '', il: L(`LD    [ ${p.min} >= 60 ]`, `[ ${p.hr} := ${p.hr} + 1 ]`) },
        { name: 'Dakika sıfırla', comment: '', il: L(`LD    [ ${p.min} >= 60 ]`, `[ ${p.min} := 0 ]`) }],
      st: L(`hourTmr(IN := ${p.run} AND NOT hourTmr.Q, PT := T#60S);`, `IF hourTmr.Q THEN`, `\t${p.min} := ${p.min} + 1;`, `\tIF ${p.min} >= 60 THEN ${p.min} := 0; ${p.hr} := ${p.hr} + 1; END_IF`, `END_IF`),
      stDecl: ['hourTmr : TON;'], notes: [],
    }),
  },
  {
    id: 'pump2', name: 'İki Pompa Dönüşümlü', desc: 'Her çalıştırmada sıradaki pompayı seçer',
    params: [
      { key: 'req', label: 'Pompa talebi', dataType: 'BOOL', def: 'POMPA_TALEP' },
      { key: 'sel', label: 'Sıra biti', dataType: 'BOOL', def: 'POMPA_SIRA' },
      { key: 'p1', label: 'Pompa 1', dataType: 'BOOL', def: 'POMPA1' },
      { key: 'p2', label: 'Pompa 2', dataType: 'BOOL', def: 'POMPA2' },
      { key: 'pulse', label: 'Değişim darbesi (iç bit)', dataType: 'BOOL', def: 'POMPA_DEGIS' },
    ],
    build: (p) => ({
      rungs: [{ name: 'Pompa 1', comment: '', il: L(`LD    ${p.req}`, `ANDN  ${p.sel}`, `ST    ${p.p1}`) },
        { name: 'Pompa 2', comment: '', il: L(`LD    ${p.req}`, `AND   ${p.sel}`, `ST    ${p.p2}`) },
        { name: 'Darbe', comment: 'Talep bitince bir çevrim darbe', il: L(`LDF   ${p.req}`, `ST    ${p.pulse}`) },
        { name: 'Sıra değiştir', comment: 'sıra := sıra XOR darbe', il: L(`LD    ${p.sel}`, `ANDN  ${p.pulse}`, `OR(   ${p.pulse}`, `ANDN  ${p.sel}`, `)`, `ST    ${p.sel}`) }],
      st: L(`${p.p1} := ${p.req} AND NOT ${p.sel};`, `${p.p2} := ${p.req} AND ${p.sel};`, `ftPompa(CLK := ${p.req});`, `IF ftPompa.Q THEN ${p.sel} := NOT ${p.sel}; END_IF`),
      stDecl: ['ftPompa : F_TRIG;'], notes: [],
    }),
  },
]
