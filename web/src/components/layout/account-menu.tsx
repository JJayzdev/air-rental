'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { signOut } from '@/features/auth/actions'

interface AccountMenuProps {
  email: string
  name: string
  role: string | null
}

export function AccountMenu({ email, name, role }: AccountMenuProps) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const displayName = name.trim() || email
  const initial = displayName.charAt(0).toUpperCase() || '?'
  const isAdmin = role === 'admin' || role === 'staff'
  const isPartner = role === 'partner'

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="account-menu" ref={menuRef}>
      <button
        aria-expanded={open}
        aria-label="Tài khoản"
        className="account-avatar"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {initial}
      </button>
      {open && (
        <div className="account-dropdown">
          <div className="account-dropdown-head">
            <strong>{displayName}</strong>
            <small>{email}</small>
          </div>
          <Link href="/tai-khoan" onClick={() => setOpen(false)}>
            Tài khoản của tôi
          </Link>
          {isPartner && (
            <Link href="/partner" onClick={() => setOpen(false)}>
              Bảng điều khiển
            </Link>
          )}
          {isAdmin && (
            <Link href="/admin" onClick={() => setOpen(false)}>
              Bảng điều khiển
            </Link>
          )}
          <form action={signOut}>
            <button type="submit">Đăng xuất</button>
          </form>
        </div>
      )}
    </div>
  )
}
