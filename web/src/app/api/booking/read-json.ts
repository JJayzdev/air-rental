import { NextResponse, type NextRequest } from 'next/server'

export const noStoreJson = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * Đọc JSON nhỏ từ request cùng origin cho các API chỉ-đọc của giỏ thuê. Trả về `Response` lỗi khi
 * request không hợp lệ, hoặc dữ liệu đã parse.
 */
export async function readSameOriginJson(
  request: NextRequest,
  maxBytes = 8_192,
): Promise<{ body: unknown } | { error: Response }> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return { error: noStoreJson({ error: 'Expected application/json.' }, 415) }
  }
  const origin = request.headers.get('origin')
  if (
    (origin && origin !== request.nextUrl.origin) ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  ) {
    return { error: noStoreJson({ error: 'Cross-origin requests are not allowed.' }, 403) }
  }
  const text = await request.text()
  if (text.length > maxBytes) return { error: noStoreJson({ error: 'Request too large.' }, 413) }
  try {
    return { body: JSON.parse(text) as unknown }
  } catch {
    return { error: noStoreJson({ error: 'Invalid JSON.' }, 400) }
  }
}
