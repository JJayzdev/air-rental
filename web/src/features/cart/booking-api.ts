import type { RentalQuotePreviewResult } from '@/features/pricing/quote-preview'

/**
 * Gọi API chỉ-đọc của giỏ thuê bằng fetch thay vì server action. Next xử lý server action tuần tự;
 * khi giỏ bắn nhiều lần tính báo giá/lịch chồng nhau (mỗi lần đổi ngày, mã, khu vực), một request
 * bị huỷ có thể làm action "Tạo yêu cầu thuê" phía sau không bao giờ trả kết quả về client.
 * Truyền `signal` để huỷ request cũ khi dữ liệu đầu vào đổi.
 */
async function postJson<T>(
  path: string,
  body: unknown,
  signal: AbortSignal,
  fallback: T,
): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) return fallback
  return (await response.json()) as T
}

export function fetchRentalQuote(input: unknown, signal: AbortSignal) {
  return postJson<RentalQuotePreviewResult>('/api/booking/quote', input, signal, {
    error: 'Chưa tính được giá thuê. Vui lòng thử lại.',
  })
}

export function fetchBookingCalendar(input: unknown, signal: AbortSignal) {
  return postJson<{ dates: string[]; error?: string }>('/api/booking/calendar', input, signal, {
    dates: [],
    error: 'Chưa kiểm tra được ngày trống. Vui lòng thử lại.',
  })
}
