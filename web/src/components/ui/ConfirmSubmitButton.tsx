'use client'

import { useEffect, useState } from 'react'
import { useFormStatus } from 'react-dom'

interface ConfirmSubmitButtonProps {
  label: string
  confirmLabel?: string
  cancelLabel?: string
  className?: string
  confirmClassName?: string
}

/**
 * Nút gửi form cần xác nhận hai bước ngay tại chỗ cho các thao tác nhạy cảm
 * (huỷ đơn, xác nhận hoàn tiền, giải phóng yêu cầu hết hạn).
 */
export function ConfirmSubmitButton({
  label,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Thôi',
  className = 'secondary',
  confirmClassName = 'primary is-danger',
}: ConfirmSubmitButtonProps) {
  const [confirming, setConfirming] = useState(false)
  const { pending } = useFormStatus()

  useEffect(() => {
    if (!confirming) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirming(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirming])

  if (!confirming) {
    return (
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => setConfirming(true)}
      >
        {pending ? 'Đang xử lý…' : label}
      </button>
    )
  }

  return (
    <span className="confirm-submit-group" role="group" aria-label={`Xác nhận: ${label}`}>
      <button type="submit" className={confirmClassName} disabled={pending}>
        {pending ? 'Đang xử lý…' : confirmLabel}
      </button>
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() => setConfirming(false)}
      >
        {cancelLabel}
      </button>
    </span>
  )
}
