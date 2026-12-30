'use client'

import { useState } from 'react'
import { useProductDates } from './product-rental-dates'
import Link from 'next/link'
import {
  addRentalProduct,
  setRentalDates,
  readRentalCartFromStorage,
  RENTAL_CART_STORAGE_KEY,
} from './rental-cart.ts'

export function AddRentalButton({
  productId,
  testId = 'add-to-rental-cart',
}: {
  productId: string
  /** Trang chi tiết có thêm nút trong thanh đặt thuê điện thoại; giữ test id gốc là duy nhất. */
  testId?: string
}) {
  const selection = useProductDates()
  const [added, setAdded] = useState(false)
  const [full, setFull] = useState(false)
  const [storageError, setStorageError] = useState('')
  function add() {
    try {
      const result = readRentalCartFromStorage(localStorage)
      if (result.error) {
        setAdded(false)
        setStorageError(result.error)
        return
      }
      const current = result.cart
      const next = addRentalProduct(current, productId)
      if (next === current) {
        setAdded(false)
        setFull(true)
        return
      }
      const updated = selection?.valid
        ? setRentalDates(next, selection.dates.start, selection.dates.end)
        : next
      localStorage.setItem(RENTAL_CART_STORAGE_KEY, JSON.stringify(updated))
      window.dispatchEvent(new Event('air-rental-cart-change'))
      window.dispatchEvent(
        new CustomEvent('air-notice', {
          detail: selection?.valid
            ? 'Đã thêm thiết bị và cập nhật lịch cho cả giỏ.'
            : 'Đã thêm thiết bị vào giỏ thuê.',
        }),
      )
      setAdded(true)
      setFull(false)
      setStorageError('')
    } catch {
      setAdded(false)
      setStorageError('Không lưu được giỏ thuê trên trình duyệt này. Vui lòng thử lại.')
    }
  }
  return (
    <div className="rental-add-control">
      <button type="button" className="primary" onClick={add} data-testid={testId}>
        {added ? 'Đã thêm vào giỏ thuê' : 'Thêm vào giỏ thuê'}
      </button>
      {added && <Link href="/gio-thue">Mở giỏ thuê</Link>}
      {full && <span role="status">Giỏ thuê đã đạt tối đa 20 máy.</span>}
      {storageError && <span role="alert">{storageError}</span>}
    </div>
  )
}
