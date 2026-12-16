import type { NextRequest } from 'next/server'
import { getBookingCalendar } from '@/features/booking/calendar'
import { noStoreJson, readSameOriginJson } from '../read-json'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Ngày còn đủ máy cho cả giỏ (chỉ đọc). Kết quả `{ dates, error? }`. */
export async function POST(request: NextRequest) {
  const parsed = await readSameOriginJson(request)
  if ('error' in parsed) return parsed.error
  return noStoreJson(await getBookingCalendar(parsed.body))
}
