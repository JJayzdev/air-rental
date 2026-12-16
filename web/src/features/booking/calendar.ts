import 'server-only'
import { rentalCalendarSchema } from './request-schema.ts'
import { createSupabaseServerClient, supabaseIsConfigured } from '@/lib/supabase/server'
import { calendarDay } from './domain.ts'

/**
 * Ngày còn đủ máy cho cả giỏ. Gọi qua POST /api/booking/calendar (không phải server action) để
 * các lần tải lịch không chen vào hàng đợi server action của trang và chặn action đặt đơn.
 */
export async function getBookingCalendar(
  input: unknown,
): Promise<{ dates: string[]; error?: string }> {
  const parsed = rentalCalendarSchema.safeParse(input)
  if (!parsed.success) return { dates: [], error: 'Giỏ thuê hoặc ngày cần kiểm tra không hợp lệ.' }
  if (!supabaseIsConfigured())
    return { dates: [], error: 'Chưa có thiết bị thật để kiểm tra lịch thuê.' }
  const start = parsed.data.start ?? vietnamToday()
  const end = addDays(start, 62)
  try {
    const supabase = await createSupabaseServerClient()
    const { data, error } = await supabase.rpc('booking_calendar', {
      p_items: parsed.data.items,
      p_from: start,
      p_to: end,
      p_start: parsed.data.start ?? null,
    })
    if (error) return { dates: [], error: 'Chưa kiểm tra được ngày trống. Vui lòng thử lại.' }
    return { dates: (data ?? []).filter((row) => row.available).map((row) => row.rental_date) }
  } catch {
    return { dates: [], error: 'Chưa kiểm tra được ngày trống. Vui lòng thử lại.' }
  }
}

function vietnamToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function addDays(date: string, days: number): string {
  return new Date((calendarDay(date) + days) * 86_400_000).toISOString().slice(0, 10)
}
