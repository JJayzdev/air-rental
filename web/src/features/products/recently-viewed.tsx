'use client'
import { useEffect, useState } from 'react'
import { DeviceLink, type Summary } from './device-search'
import type { CatalogProduct } from './catalog-data'

const key = 'air-recent-slugs-v1'
function historySlugs(): string[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(data)
      ? data.filter((v) => typeof v === 'string' && v.length <= 180).slice(0, 6)
      : []
  } catch {
    return []
  }
}
export function TrackViewed({ product }: { product: Pick<CatalogProduct, 'slug'> }) {
  const slug = product.slug
  useEffect(() => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify([slug, ...historySlugs().filter((s) => s !== slug)].slice(0, 6)),
      )
    } catch {
      /* Private browsing may block history. */
    }
  }, [slug])
  return null
}
export function RecentlyViewed() {
  const [devices, setDevices] = useState<Summary[]>([])
  useEffect(() => {
    const slugs = historySlugs()
    if (!slugs.length) return
    const ctrl = new AbortController()
    fetch('/api/devices?' + new URLSearchParams(slugs.map((s) => ['slug', s])), {
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (!ctrl.signal.aborted) setDevices(data)
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [])
  if (!devices.length) return null
  return (
    <section className="shell recent-devices">
      <div>
        <h2>Đã xem gần đây</h2>
        <button
          type="button"
          onClick={() => {
            setDevices([])
            try {
              localStorage.removeItem(key)
            } catch {
              /* History may be disabled in private browsing. */
            }
          }}
        >
          Xóa lịch sử
        </button>
      </div>
      <ul>
        {devices.map((device) => (
          <li key={device.slug}>
            <DeviceLink device={device} />
          </li>
        ))}
      </ul>
    </section>
  )
}
