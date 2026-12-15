// Basit proje deposu: tek kaynak, geri al / yinele, localStorage otomatik kayıt
import { useSyncExternalStore } from 'react'
import { demoProject } from './defaults'
import type { Project } from './types'

const KEY = 'aipro.project.v1'
const MAX_UNDO = 100

function load(): Project {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const p = JSON.parse(raw) as Project
      if (p.format === 'aipro') return p
    }
  } catch { /* bozuk kayıt: varsayılan proje */ }
  return demoProject()
}

let state: Project = load()
let past: Project[] = []
let future: Project[] = []
const listeners = new Set<() => void>()
let saveTimer: number | undefined

function emit() {
  listeners.forEach(l => l())
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* kota dolu olabilir */ }
  }, 300)
}

/** Taslak üzerinde değişiklik yap. coalesce anahtarı aynı olan ardışık değişiklikler tek geri-al adımıdır. */
let lastKey = ''
let lastTime = 0
export function update(fn: (draft: Project) => void, coalesce = '') {
  const draft = structuredClone(state)
  fn(draft)
  const now = Date.now()
  if (!(coalesce && coalesce === lastKey && now - lastTime < 1500)) {
    past.push(state)
    if (past.length > MAX_UNDO) past.shift()
  }
  lastKey = coalesce
  lastTime = now
  future = []
  state = draft
  emit()
}

export function replace(p: Project) {
  past.push(state)
  future = []
  state = p
  emit()
}

export function undo() {
  const p = past.pop()
  if (!p) return
  future.push(state)
  state = p
  lastKey = ''
  emit()
}

export function redo() {
  const f = future.pop()
  if (!f) return
  past.push(state)
  state = f
  lastKey = ''
  emit()
}

export const getProject = () => state

export function useProject(): Project {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => listeners.delete(l) },
    () => state,
  )
}
