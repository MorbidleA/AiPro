import { useEffect, useState, type ReactNode } from 'react'
import type { Tag } from '../model/types'

let showToast: (m: string) => void = () => {}
export const toast = (m: string) => showToast(m)

export function Toast() {
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let t: number | undefined
    showToast = m => { setMsg(m); clearTimeout(t); t = window.setTimeout(() => setMsg(''), 3200) }
  }, [])
  return msg ? <div className="toast">{msg}</div> : null
}

export function Modal({ title, children, onClose, foot }: { title: string; children: ReactNode; onClose: () => void; foot?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal">
        <h2>{title}</h2>
        {children}
        {foot && <div className="foot">{foot}</div>}
      </div>
    </div>
  )
}

export function TagSelect({ tags, value, onChange, filter }: { tags: Tag[]; value?: string; onChange: (v: string | undefined) => void; filter?: (t: Tag) => boolean }) {
  const list = filter ? tags.filter(filter) : tags
  const missing = value && !tags.some(t => t.name === value)
  return (
    <select value={value ?? ''} onChange={e => onChange(e.target.value || undefined)} style={missing ? { color: 'var(--err)' } : undefined}>
      <option value="">— bağlı değil —</option>
      {missing && <option value={value}>{value} (tanımsız!)</option>}
      {list.map(t => <option key={t.id} value={t.name}>{t.name} · {t.dataType} {t.address}</option>)}
    </select>
  )
}

export function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null
  return <ul className="warnlist">{items.map((w, i) => <li key={i}>{w}</li>)}</ul>
}

export function NumInput({ value, onChange, ...rest }: { value: number | undefined; onChange: (n: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input type="number" value={value ?? ''} onChange={e => onChange(e.target.value === '' ? 0 : +e.target.value)} {...rest} />
}
