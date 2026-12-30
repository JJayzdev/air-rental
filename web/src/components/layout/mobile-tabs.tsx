'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Calendar, Cart, Grid, Home, User } from '@/components/ui/Icons'
import { CartBadge } from '@/components/layout/cart-badge'

const destinations = [
  ['/', 'Trang chủ', Home],
  ['/san-pham', 'Thiết bị', Grid],
  ['/gio-thue', 'Giỏ thuê', Cart],
  ['/don-thue', 'Đơn thuê', Calendar],
  ['/tai-khoan', 'Tài khoản', User],
] as const

export function MobileTabs() {
  const path = usePathname()
  return (
    <nav className="mobile-tabs" aria-label="Điều hướng nhanh">
      {destinations.map(([href, label, Icon]) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href || path.startsWith(href + '/') ? 'page' : undefined}
        >
          <span className="mobile-tab-icon">
            <Icon />
            {href === '/gio-thue' && <CartBadge />}
          </span>
          <span className="mobile-tab-label">{label}</span>
        </Link>
      ))}
    </nav>
  )
}
