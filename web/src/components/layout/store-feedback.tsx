'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

export function StoreFeedback() {
  const path = usePathname()
  const favorite = useSearchParams().get('favorite')
  const [message, setMessage] = useState('')
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* Normal online navigation is still available. */
      })
    }
    let timer: number | undefined
    function show(event: Event) {
      const value = (event as CustomEvent).detail
      if (typeof value !== 'string') return
      setMessage(value)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setMessage(''), 3000)
    }
    function connection() {
      setOffline(!navigator.onLine)
    }
    connection()
    window.addEventListener('offline', connection)
    window.addEventListener('online', connection)
    window.addEventListener('air-notice', show)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('air-notice', show)
      window.removeEventListener('offline', connection)
      window.removeEventListener('online', connection)
    }
  }, [])
  useEffect(() => {
    if (path !== '/' || !favorite) return
    const detail =
      favorite === 'saved'
        ? 'Đã lưu vào yêu thích.'
        : favorite === 'removed'
          ? 'Đã bỏ khỏi yêu thích.'
          : 'Chưa cập nhật được yêu thích.'
    window.dispatchEvent(new CustomEvent('air-notice', { detail }))
  }, [path, favorite])
  if (/^\/(admin|partner|quan-ly-|demo)/.test(path)) return null
  return (
    <div role="status" aria-live="polite" className="store-notice">
      {offline ? 'Bạn đang ngoại tuyến. Kiểm tra kết nối để tiếp tục.' : message}
    </div>
  )
}
