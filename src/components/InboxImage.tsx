import React, { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'

/** A captured picture, loaded from the backend as a data URL. */
export const InboxImage: React.FC<{ id: string; alt: string; className?: string }> = ({ id, alt, className }) => {
  const [src, setSrc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    setError(null)
    invoke<string>('get_inbox_image', { id })
      .then(url => live && setSrc(url))
      .catch(e => live && setError(String(e)))
    return () => { live = false }
  }, [id])
  if (error) return <p className="text-xs text-red-500">Picture unavailable: {error}</p>
  if (!src) return <p className="text-xs text-muted">Loading picture…</p>
  return <img src={src} alt={alt} className={className ?? 'max-h-40 rounded border border-border object-contain'} />
}
