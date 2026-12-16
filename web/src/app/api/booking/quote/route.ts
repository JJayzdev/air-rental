import type { NextRequest } from 'next/server'
import { previewRentalQuote } from '@/features/pricing/quote-preview'
import { noStoreJson, readSameOriginJson } from '../read-json'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Báo giá giỏ thuê (chỉ đọc, không giữ máy). Kết quả cùng dạng `RentalQuotePreviewResult`. */
export async function POST(request: NextRequest) {
  const parsed = await readSameOriginJson(request)
  if ('error' in parsed) return parsed.error
  return noStoreJson(await previewRentalQuote(parsed.body))
}
