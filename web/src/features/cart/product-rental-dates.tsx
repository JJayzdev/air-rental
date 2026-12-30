'use client'

import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { fetchBookingCalendar, fetchRentalQuote } from './booking-api'
import { money } from '@/lib/format'
import type { RentalQuotePreview } from '@/features/pricing/quote-preview'

type Dates = { start: string; end: string }
type Availability = { key: string; dates: string[]; error?: string }
function useAvailable(productId: string, start: string, attempt: number) {
  const [data, setData] = useState<Availability>()
  const key = [productId, start, attempt].join(':')
  useEffect(() => {
    if (!productId) return
    const controller = new AbortController()
    fetchBookingCalendar(
      { items: [{ productId, quantity: 1 }], start: start || undefined },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setData({ ...result, key })
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setData({ key, dates: [], error: 'Chưa tải được lịch thuê.' })
      })
    return () => controller.abort()
  }, [key, productId, start])
  return data?.key === key ? data : undefined
}
const Selection = createContext<{
  dates: Dates
  setDates: (v: Dates) => void
  valid: boolean
} | null>(null)
export function ProductDateProvider({
  children,
  productId,
}: {
  children: ReactNode
  productId: string
}) {
  const [dates, setDates] = useState({ start: '', end: '' })
  const [verified, setVerified] = useState('')
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const start = params.get('start') || '',
      end = params.get('end') || ''
    if (/^\d{4}-\d\d-\d\d$/.test(start) && /^\d{4}-\d\d-\d\d$/.test(end)) {
      const frame = requestAnimationFrame(() => setDates({ start, end }))
      return () => cancelAnimationFrame(frame)
    }
  }, [productId])
  return (
    <Selection.Provider
      value={{ dates, setDates, valid: verified === dates.start + ':' + dates.end }}
    >
      <Verify.Provider value={setVerified}>{children}</Verify.Provider>
    </Selection.Provider>
  )
}
const Verify = createContext<(key: string) => void>(() => {})
export function useProductDates() {
  return useContext(Selection)
}
const label = (iso: string) => iso.split('-').reverse().join('/')
export function ProductRentalDates({ productId }: { productId: string }) {
  const selection = useProductDates()
  const verify = useContext(Verify)
  const { start, end } = selection?.dates ?? { start: '', end: '' }
  const [attempt, retry] = useState(0)
  const starts = useAvailable(productId, '', attempt)
  const startOK = !!starts?.dates.includes(start)
  const ends = useAvailable(startOK ? productId : '', start, attempt)
  const endOK = !!ends?.dates.includes(end)
  const key = [productId, start, end, attempt].join(':')
  const [result, setResult] = useState<{
    key: string
    quote?: RentalQuotePreview
    error?: string
  }>()
  const current = result?.key === key ? result : undefined
  useEffect(() => {
    verify(startOK && endOK ? start + ':' + end : '')
    if (!startOK || !endOK) return
    const ctrl = new AbortController()
    fetchRentalQuote(
      {
        items: [{ productId, quantity: 1 }],
        dates: { start, end },
        code: '',
        fulfillment: 'pickup',
        deliveryZoneId: null,
      },
      ctrl.signal,
    )
      .then((r) => {
        if (!ctrl.signal.aborted) setResult({ ...r, key })
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult({ key, error: 'Chưa tải được báo giá.' })
      })
    return () => ctrl.abort()
  }, [start, end, key, startOK, endOK, verify, productId])
  const error = starts?.error || ends?.error || current?.error
  const quote = current?.quote
  return (
    <section className="date-preview" aria-label="Xem lịch và giá thuê">
      <h2>Lịch thuê một thiết bị</h2>
      <div>
        <label>
          Ngày nhận
          <select
            disabled={!starts?.dates.length}
            value={startOK ? start : ''}
            onChange={(e) => selection?.setDates({ start: e.target.value, end: '' })}
          >
            <option value="">Chọn ngày</option>
            {starts?.dates.map((d) => (
              <option value={d} key={d}>
                {label(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ngày trả
          <select
            disabled={!ends?.dates.length}
            value={endOK ? end : ''}
            onChange={(e) => selection?.setDates({ start, end: e.target.value })}
          >
            <option value="">Chọn ngày</option>
            {ends?.dates.map((d) => (
              <option value={d} key={d}>
                {label(d)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div role="status">
        {error ? (
          <>
            {error}{' '}
            <button type="button" onClick={() => retry((n) => n + 1)}>
              Thử lại
            </button>
          </>
        ) : !starts || (startOK && !ends) ? (
          'Đang kiểm tra ngày trống…'
        ) : !starts.dates.length ? (
          'Chưa có ngày trống trong 63 ngày tới.'
        ) : (start && !startOK) || (end && ends && !endOK) ? (
          'Lịch đã chọn không còn khả dụng. Vui lòng chọn lại.'
        ) : endOK && !current ? (
          'Đang tính giá…'
        ) : quote ? (
          <>
            <b>
              {quote.rentalDays} ngày · {money(quote.totalVnd)}
            </b>
            <br />
            Cọc hoàn lại theo điều kiện thuê: {money(quote.depositVnd)}
          </>
        ) : (
          'Chọn ngày để xem giá khi nhận tại cửa hàng.'
        )}
      </div>
      <small>
        Khi thêm máy, ngày đã chọn sẽ áp dụng cho cả giỏ. A.I.R sẽ kiểm tra lại lịch của từng thiết
        bị trong giỏ.
      </small>
    </section>
  )
}
