'use client'

import { useEffect, useRef, useState, type Ref } from 'react'
import { usePathname } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { Search } from '@/components/ui/Icons'
import { money } from '@/lib/format'
import type { CatalogProduct } from './catalog-data'

export type Summary = Pick<CatalogProduct, 'slug' | 'name' | 'pricePerDayVnd' | 'isSample'> & {
  image: string
}
export function DeviceLink({ device, onSelect }: { device: Summary; onSelect?: () => void }) {
  return (
    <Link
      className="device-link"
      href={'/san-pham/' + encodeURIComponent(device.slug)}
      onClick={onSelect}
    >
      <Image width={48} height={48} alt="" src={device.image} />
      <span>
        {device.name}
        <small>
          {device.isSample ? 'Tham khảo · ' : ''}
          {money(device.pricePerDayVnd)}/ngày
        </small>
      </span>
    </Link>
  )
}

export function DeviceSearch({
  className = '',
  inputRef,
  onSelect,
}: {
  className?: string
  inputRef?: Ref<HTMLInputElement>
  onSelect?: () => void
}) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ key: string; items: Summary[]; failed?: boolean }>()
  const form = useRef<HTMLFormElement>(null)
  const path = usePathname()
  const q = text.trim()
  const show = open && !!q
  useEffect(() => {
    if (!show) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/devices?q=' + encodeURIComponent(q), {
          signal: controller.signal,
        })
        if (!res.ok) throw Error()
        const items = await res.json()
        if (!controller.signal.aborted) setResult({ key: q, items })
      } catch {
        if (!controller.signal.aborted) setResult({ key: q, items: [], failed: true })
      }
    }, 200)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [q, show])
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!form.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  function close() {
    setOpen(false)
    onSelect?.()
  }
  return (
    <form
      key={path}
      ref={form}
      action="/san-pham"
      method="get"
      role="search"
      className={'device-search ' + className}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <label className="header-search">
        <Search />
        <input
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
          ref={inputRef}
          type="search"
          name="q"
          placeholder="Bạn muốn thuê thiết bị nào?"
          aria-label="Tìm thiết bị"
          autoComplete="off"
          maxLength={80}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
          }}
        />
      </label>
      {show && (
        <div className="device-suggestions">
          {result?.key !== q ? (
            <p role="status">Đang tìm…</p>
          ) : result.failed ? (
            <p role="status">Chưa tải được gợi ý.</p>
          ) : result.items.length ? (
            result.items.map((device) => (
              <DeviceLink device={device} key={device.slug} onSelect={close} />
            ))
          ) : (
            <p role="status">Chưa tìm thấy thiết bị phù hợp.</p>
          )}
          <button type="submit">Tìm “{q}” trong danh mục →</button>
        </div>
      )}
    </form>
  )
}
