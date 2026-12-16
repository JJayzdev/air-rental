'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Search } from '@/components/ui/Icons'

interface MobileNavLink {
  href: string
  label: string
  active?: boolean
}

interface MobileNavDrawerProps {
  links: MobileNavLink[]
  signedIn: boolean
  role: string | null
}

/**
 * Điều khiển tìm kiếm và menu điều hướng gọn trên màn hình nhỏ (<= 900px):
 * giúp header giữ 1 hàng 58px thay vì chiếm ~150px chiều cao.
 */
export function MobileNavDrawer({ links, signedIn, role }: MobileNavDrawerProps) {
  const pathname = usePathname()
  const [menuOpenPath, setMenuOpenPath] = useState<string | null>(null)
  const [searchOpenPath, setSearchOpenPath] = useState<string | null>(null)
  const menuOpen = menuOpenPath === pathname
  const searchOpen = searchOpenPath === pathname
  const wrapRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus()
    }
  }, [searchOpen])

  useEffect(() => {
    if (!menuOpen && !searchOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setMenuOpenPath(null)
        setSearchOpenPath(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpenPath(null)
        setSearchOpenPath(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen, searchOpen])

  const isAdmin = role === 'admin' || role === 'staff'

  return (
    <div className="mobile-header-controls" ref={wrapRef}>
      <button
        type="button"
        className="icon-button mobile-only-btn"
        aria-label={searchOpen ? 'Đóng tìm kiếm' : 'Tìm thiết bị'}
        aria-expanded={searchOpen}
        onClick={() => {
          setSearchOpenPath((prev) => (prev === pathname ? null : pathname))
          setMenuOpenPath(null)
        }}
      >
        <Search />
      </button>
      <button
        type="button"
        className="icon-button mobile-only-btn"
        aria-label={menuOpen ? 'Đóng menu' : 'Mở menu điều hướng'}
        aria-expanded={menuOpen}
        onClick={() => {
          setMenuOpenPath((prev) => (prev === pathname ? null : pathname))
          setSearchOpenPath(null)
        }}
      >
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          {menuOpen ? (
            <>
              <path d="M6 6l12 12" />
              <path d="M18 6l-12 12" />
            </>
          ) : (
            <>
              <path d="M4 7h16" />
              <path d="M4 12h16" />
              <path d="M4 17h16" />
            </>
          )}
        </svg>
      </button>

      {searchOpen && (
        <div className="mobile-search-popover">
          <form action="/san-pham" method="get" role="search" className="header-search-form">
            <label className="header-search">
              <Search />
              <input
                ref={searchInputRef}
                type="search"
                name="q"
                placeholder="Bạn muốn thuê thiết bị nào?"
                aria-label="Tìm thiết bị"
                maxLength={80}
              />
            </label>
          </form>
        </div>
      )}

      {menuOpen && (
        <nav className="mobile-nav-drawer" aria-label="Menu di động">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={link.active ? 'page' : undefined}
              onClick={() => setMenuOpenPath(null)}
            >
              {link.label}
            </Link>
          ))}
          {isAdmin && (
            <Link href="/admin" onClick={() => setMenuOpenPath(null)}>
              Quản trị
            </Link>
          )}
          {!signedIn && (
            <Link
              className="mobile-nav-login"
              href="/dang-nhap"
              onClick={() => setMenuOpenPath(null)}
            >
              Đăng nhập
            </Link>
          )}
        </nav>
      )}
    </div>
  )
}
