import { useEffect, useState } from 'react'

export type ToastVariant = 'info' | 'success' | 'error'

interface ToastItem {
  id: number
  message: string
  variant: ToastVariant
  onUndo?: () => void
}

let _nextId = 0
const _listeners: Set<(toasts: ToastItem[]) => void> = new Set()
let _toasts: ToastItem[] = []

function notify() {
  for (const fn of _listeners) fn([..._toasts])
}

export function showToast(message: string, variant: ToastVariant = 'info', onUndo?: () => void) {
  const id = ++_nextId
  _toasts = [..._toasts, { id, message, variant, onUndo }]
  notify()
  setTimeout(() => {
    _toasts = _toasts.filter((t) => t.id !== id)
    notify()
  }, 5000)
}

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  useEffect(() => {
    const handler = (t: ToastItem[]) => setToasts(t)
    _listeners.add(handler)
    return () => { _listeners.delete(handler) }
  }, [])

  if (toasts.length === 0) return null

  return (
    <div className="toast-container" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast-item${t.variant === 'success' ? ' toast-success' : t.variant === 'error' ? ' toast-error' : ''}`}
        >
          <span>{t.message}</span>
          {t.onUndo && (
            <button
              className="btn btn-sm btn-outline toast-undo-btn"
              onClick={t.onUndo}
            >
              Rückgängig
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
