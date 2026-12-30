'use client'

import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import Mascot from '../ui/Mascot'

interface ChatLauncherProps {
  onOpen: () => void
}

/** Nút mascot nổi ở góc phải màn hình – có thể kéo thả tùy ý, bấm nhẹ để mở trợ lý A.I.R. */
export default function ChatLauncher({ onOpen }: ChatLauncherProps) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const dragRef = useRef<{
    startX: number
    startY: number
    originLeft: number
    originTop: number
    moved: boolean
  } | null>(null)
  const suppressClickRef = useRef(false)

  useEffect(() => {
    const keepInViewport = () => {
      setPos((current) => {
        if (!current) return current
        const button = document.querySelector<HTMLButtonElement>('.assistant-fab')
        const width = button?.offsetWidth || 60
        const height = button?.offsetHeight || 60
        return {
          left: Math.min(Math.max(8, current.left), Math.max(8, window.innerWidth - width - 8)),
          top: Math.min(Math.max(8, current.top), Math.max(8, window.innerHeight - height - 8)),
        }
      })
    }
    window.addEventListener('resize', keepInViewport)
    window.addEventListener('orientationchange', keepInViewport)
    return () => {
      window.removeEventListener('resize', keepInViewport)
      window.removeEventListener('orientationchange', keepInViewport)
    }
  }, [])

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.moved = true

    const width = event.currentTarget.offsetWidth || 60
    const height = event.currentTarget.offsetHeight || 60
    const maxLeft = Math.max(8, window.innerWidth - width - 8)
    const maxTop = Math.max(8, window.innerHeight - height - 8)
    const left = Math.min(Math.max(8, drag.originLeft + dx), maxLeft)
    const top = Math.min(Math.max(8, drag.originTop + dy), maxTop)
    setPos({ left, top })
  }

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const moved = dragRef.current?.moved ?? false
    dragRef.current = null
    suppressClickRef.current = true
    event.currentTarget.releasePointerCapture(event.pointerId)
    if (!moved) onOpen()
  }

  return (
    <button
      className="assistant-fab"
      aria-label="Mở trợ lý A.I.R"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={(event) => {
        event.preventDefault()
        if (event.detail === 0) {
          onOpen()
          return
        }
        suppressClickRef.current = false
      }}
      style={
        pos
          ? {
              left: pos.left,
              top: pos.top,
              right: 'auto',
              bottom: 'auto',
              touchAction: 'none',
              cursor: 'grab',
            }
          : { touchAction: 'none', cursor: 'grab' }
      }
    >
      <Mascot small />
      <span className="notification" />
      <span className="tooltip">Trợ lý A.I.R</span>
    </button>
  )
}
