import Mascot from '../ui/Mascot'

interface ChatLauncherProps {
  onOpen: () => void
}

/** Nút mascot nổi ở góc phải màn hình — mở trợ lý A.I.R. */
export default function ChatLauncher({ onOpen }: ChatLauncherProps) {
  return (
    <button className="assistant-fab" aria-label="Mở trợ lý A.I.R" onClick={onOpen}>
      <Mascot small />
      <span className="notification" />
      <span className="tooltip">Trợ lý A.I.R</span>
    </button>
  )'use client' // [THÊM MỚI] Bắt buộc để dùng useState/useRef cho thao tác kéo thả

import { useRef, useState } from 'react' // [THÊM MỚI]
import Mascot from '../ui/Mascot'

interface ChatLauncherProps {
  onOpen: () => void
}

/** Nút mascot nổi ở góc phải màn hình – có thể kéo thả tùy ý, bấm nhẹ để mở trợ lý A.I.R. */
export default function ChatLauncher({ onOpen }: ChatLauncherProps) {
  // [THÊM MỚI] Lưu vị trí nút khi người dùng kéo thả (null = vị trí mặc định ở góc phải dưới)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const dragRef = useRef<{
    startX: number
    startY: number
    originLeft: number
    originTop: number
    moved: boolean
  } | null>(null)

  // [THÊM MỚI] Bắt đầu kéo
  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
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

  // [THÊM MỚI] Di chuyển nút theo chuột/ngón tay và giữ nút luôn trong khung màn hình
  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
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

  // [THÊM MỚI] Kết thúc kéo
  const handlePointerUp = () => {
    const moved = dragRef.current?.moved ?? false
    dragRef.current = null
    // Nếu chỉ bấm nhẹ (không kéo) thì mới mở khung chat
    if (!moved) onOpen()
  }

  return (
    <button
      className="assistant-fab"
      aria-label="Mở trợ lý A.I.R"
      // [SỬA] Chuyển từ onClick sang xử lý pointer để phân biệt bấm mở vs kéo di chuyển
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={(event) => {
        // Ngăn click mặc định vì đã gọi onOpen() ở handlePointerUp khi không kéo
        event.preventDefault()
      }}
      style={
        pos
          ? { left: pos.left, top: pos.top, right: 'auto', bottom: 'auto', touchAction: 'none', cursor: 'grab' }
          : { touchAction: 'none', cursor: 'grab' }
      }
    >
      <Mascot small />
      <span className="notification" />
      <span className="tooltip">Trợ lý A.I.R</span>
    </button>
  )
}
}
