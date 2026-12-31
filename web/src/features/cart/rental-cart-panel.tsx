'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useMemo, useState } from 'react'
import type { CatalogProduct } from '@/features/products/catalog-data'
import { createRentalBooking, type BookingActionState } from '@/features/booking/actions'
import type { RentalQuotePreview } from '@/features/pricing/quote-preview'
import { fetchBookingCalendar, fetchRentalQuote } from './booking-api.ts'
import { rentalQuoteKey } from '@/features/pricing/pricing.ts'
import type { DeliveryZoneView } from '@/features/pricing/types.ts'
import { rentalDays } from '@/features/booking/domain.ts'
import {
  MAX_ADDRESS_LENGTH,
  MIN_DELIVERY_ADDRESS_LENGTH,
} from '@/features/booking/request-schema.ts'
import {
  clearBookingKey,
  getOrCreateBookingKey,
  rotateBookingKey,
} from '@/features/booking/idempotency-key.ts'
import { money } from '@/lib/format'
import { RentalDateCalendar } from './rental-date-calendar'
import './checkout.css'
import { RentalProgress } from './rental-progress'
import {
  EMPTY_RENTAL_CART,
  readRentalCartFromStorage,
  RENTAL_CART_STORAGE_KEY,
  setRentalDates,
  setRentalQuantity,
  type RentalCart,
} from './rental-cart.ts'

const INITIAL_ACTION: BookingActionState = {}

type CurrentQuote = RentalQuotePreview & { pricingKey: string }

export interface SavedAddressOption {
  id: string
  label: string
  name: string
  phone: string
  address: string
}

export function RentalCartPanel({
  products,
  checkout = false,
  deliveryZones = [],
  contactPrefill = { name: '', phone: '', address: '' },
  savedAddresses = [],
  userId,
}: {
  products: CatalogProduct[]
  checkout?: boolean
  deliveryZones?: DeliveryZoneView[]
  contactPrefill?: { name: string; phone: string; address: string }
  /** Sổ địa chỉ của khách; địa chỉ mặc định đứng đầu. */
  savedAddresses?: SavedAddressOption[]
  userId?: string
}) {
  const router = useRouter()
  const [cart, setCart] = useState<RentalCart>(EMPTY_RENTAL_CART)
  const [hydrated, setHydrated] = useState(false)
  const [startDates, setStartDates] = useState<string[]>([])
  const [endDates, setEndDates] = useState<string[]>([])
  const [calendarItemsKey, setCalendarItemsKey] = useState('')
  const [endCalendarKey, setEndCalendarKey] = useState('')
  const [startCalendarError, setStartCalendarError] = useState<{
    key: string
    message: string
  } | null>(null)
  const [endCalendarError, setEndCalendarError] = useState<{ key: string; message: string } | null>(
    null,
  )
  const [startRetry, setStartRetry] = useState(0)
  const [endRetry, setEndRetry] = useState(0)
  const [quoteRetry, setQuoteRetry] = useState(0)
  const [storageError, setStorageError] = useState('')
  const [acknowledgedNewAttempt, setAcknowledgedNewAttempt] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState('')
  const [attemptStorageReady, setAttemptStorageReady] = useState(false)
  const [actionState, action, submitting] = useActionState(createRentalBooking, INITIAL_ACTION)
  const [fulfillment, setFulfillment] = useState<'pickup' | 'delivery'>('pickup')
  const [deliveryZoneId, setDeliveryZoneId] = useState('')
  const [discountCode, setDiscountCode] = useState('')
  const [quoteResult, setQuoteResult] = useState<CurrentQuote | null>(null)
  const [quoteError, setQuoteError] = useState<{ pricingKey: string; message: string } | null>(null)
  // Thông tin liên hệ là input có kiểm soát: React 19 tự đặt lại form không kiểm soát sau mỗi
  // lần gửi action, nên khi đặt thất bại (ví dụ máy vừa hết lịch) khách mất hết nội dung đã sửa.
  const [contactName, setContactName] = useState(contactPrefill.name)
  const [contactPhone, setContactPhone] = useState(contactPrefill.phone)
  const [deliveryAddress, setDeliveryAddress] = useState(contactPrefill.address)
  const [addressTouched, setAddressTouched] = useState(false)
  const [pickupNote, setPickupNote] = useState('')
  const [selectedAddressId, setSelectedAddressId] = useState(savedAddresses[0]?.id ?? '')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [dateSelection, setDateSelection] = useState<'start' | 'end'>('start')
  const [dateFocusRequest, setDateFocusRequest] = useState(0)
  const [draftReady, setDraftReady] = useState(!checkout || !userId)

  const draftKey = userId ? `air-checkout-draft-v1:${userId}` : ''

  useEffect(() => {
    if (!checkout || !draftKey) return
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      try {
        const raw = sessionStorage.getItem(draftKey)
        if (raw) {
          const draft = JSON.parse(raw) as Partial<{
            name: string
            phone: string
            deliveryAddress: string
            pickupNote: string
            selectedAddressId: string
            fulfillment: 'pickup' | 'delivery'
            deliveryZoneId: string
            discountCode: string
          }>
          if (typeof draft.name === 'string') setContactName(draft.name)
          if (typeof draft.phone === 'string') setContactPhone(draft.phone)
          if (typeof draft.deliveryAddress === 'string') setDeliveryAddress(draft.deliveryAddress)
          if (typeof draft.pickupNote === 'string') setPickupNote(draft.pickupNote)
          if (typeof draft.selectedAddressId === 'string')
            setSelectedAddressId(draft.selectedAddressId)
          if (draft.fulfillment === 'pickup' || draft.fulfillment === 'delivery')
            setFulfillment(draft.fulfillment)
          if (typeof draft.deliveryZoneId === 'string') setDeliveryZoneId(draft.deliveryZoneId)
          if (typeof draft.discountCode === 'string') setDiscountCode(draft.discountCode)
        }
      } catch {
        /* A damaged draft never blocks the current checkout. */
      }
      setDraftReady(true)
    })
    return () => {
      active = false
    }
  }, [checkout, draftKey])

  useEffect(() => {
    if (!checkout || !draftKey || !draftReady) return
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          name: contactName,
          phone: contactPhone,
          deliveryAddress,
          pickupNote,
          selectedAddressId,
          fulfillment,
          deliveryZoneId,
          discountCode,
        }),
      )
    } catch {
      /* Checkout remains usable if browser storage is unavailable. */
    }
  }, [
    checkout,
    draftKey,
    draftReady,
    contactName,
    contactPhone,
    deliveryAddress,
    pickupNote,
    selectedAddressId,
    fulfillment,
    deliveryZoneId,
    discountCode,
  ])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      try {
        const stored = readRentalCartFromStorage(localStorage)
        setCart(stored.cart)
        if (stored.error) setStorageError(stored.error)
      } catch {
        setCart(EMPTY_RENTAL_CART)
        setStorageError('Trình duyệt chưa cho phép đọc giỏ thuê đã lưu.')
      }
      try {
        setIdempotencyKey(getOrCreateBookingKey(sessionStorage))
        setAttemptStorageReady(true)
      } catch {
        setStorageError(
          'Trình duyệt chưa lưu được mã yêu cầu. Hãy bật lưu trữ phiên để đặt thuê an toàn.',
        )
      }
      setHydrated(true)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    const sync = () => {
      const stored = readRentalCartFromStorage(localStorage)
      setCart(stored.cart)
      if (stored.error) setStorageError(stored.error)
    }
    window.addEventListener('air-rental-cart-change', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('air-rental-cart-change', sync)
      window.removeEventListener('storage', sync)
    }
  }, [hydrated])

  useEffect(() => {
    if (!hydrated) return
    try {
      // Chỉ ghi và báo khi nội dung thật sự đổi: sự kiện này cũng kích hoạt `sync` ở trên, nên
      // ghi vô điều kiện sẽ tạo vòng lặp setCart → ghi → sync → setCart.
      const serialized = JSON.stringify(cart)
      if (localStorage.getItem(RENTAL_CART_STORAGE_KEY) !== serialized) {
        localStorage.setItem(RENTAL_CART_STORAGE_KEY, serialized)
        // Số trên biểu tượng giỏ ở header nghe sự kiện này; `storage` chỉ bắn ở tab khác.
        window.dispatchEvent(new Event('air-rental-cart-change'))
      }
    } catch {
      queueMicrotask(() => setStorageError('Trình duyệt chưa lưu được thay đổi trong giỏ thuê.'))
    }
  }, [cart, hydrated])

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  )
  const validItems = cart.items.filter((item) => {
    const product = productsById.get(item.productId)
    return product && !product.isSample
  })
  const unknownItemCount = cart.items.length - validItems.length
  const totalCartQuantity = cart.items.reduce((sum, item) => sum + item.quantity, 0)
  const itemFingerprint = JSON.stringify(validItems)
  const startRequestKey = `${itemFingerprint}:${startRetry}`
  const endRequestKey = `${itemFingerprint}:${cart.start ?? ''}:${endRetry}`
  const activeStartCalendarError =
    startCalendarError?.key === startRequestKey ? startCalendarError.message : ''
  const activeEndCalendarError =
    endCalendarError?.key === endRequestKey ? endCalendarError.message : ''
  const startCalendarEligible = hydrated && validItems.length > 0
  const endCalendarEligible = startCalendarEligible && Boolean(cart.start)
  const pendingStartCalendar =
    startCalendarEligible && calendarItemsKey !== startRequestKey && !activeStartCalendarError
  const pendingEndCalendar =
    endCalendarEligible && endCalendarKey !== endRequestKey && !activeEndCalendarError
  const pendingCalendar = pendingStartCalendar || pendingEndCalendar
  const selectedZone = deliveryZones.find((zone) => zone.id === deliveryZoneId) ?? null
  const code = discountCode.trim().toUpperCase()
  const quoteInput = {
    items: validItems,
    dates: { start: cart.start ?? '', end: cart.end ?? '' },
    fulfillment,
    deliveryZoneId: fulfillment === 'delivery' ? deliveryZoneId || null : null,
    code,
  }
  const pricingFingerprint = rentalQuoteKey({
    items: validItems,
    start: cart.start ?? '',
    end: cart.end ?? '',
    fulfillment,
    deliveryZoneId: quoteInput.deliveryZoneId,
    code,
  })
  const activeQuote = quoteResult?.pricingKey === pricingFingerprint ? quoteResult : null
  const activeQuoteError = quoteError?.pricingKey === pricingFingerprint ? quoteError.message : ''
  const quoteEligible =
    hydrated &&
    Boolean(cart.start && cart.end) &&
    validItems.length > 0 &&
    (fulfillment !== 'delivery' || Boolean(deliveryZoneId))
  const pendingQuote = quoteEligible && !activeQuote && !activeQuoteError
  const estimatedDays =
    activeQuote?.rentalDays ??
    (cart.start && cart.end ? rentalDays({ start: cart.start, end: cart.end }) : 0)
  const estimatedSubtotal = activeQuote?.subtotalVnd ?? 0
  const estimatedDeposit = activeQuote?.depositVnd ?? 0
  const estimatedDeliveryFee = activeQuote?.deliveryFeeVnd ?? 0
  const estimatedTotal = activeQuote?.totalVnd ?? 0

  useEffect(() => {
    if (
      !hydrated ||
      !cart.start ||
      !cart.end ||
      validItems.length === 0 ||
      (fulfillment === 'delivery' && !deliveryZoneId)
    ) {
      return
    }
    // Chờ người dùng gõ xong (mã giảm giá) rồi mới tính; huỷ request cũ khi đầu vào đổi.
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetchRentalQuote(quoteInput, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return
          if (result.error || !result.quote) {
            setQuoteResult(null)
            setQuoteError({
              pricingKey: pricingFingerprint,
              message: result.error ?? 'Chưa tính được giá thuê.',
            })
            return
          }
          setQuoteResult({ ...result.quote, pricingKey: pricingFingerprint })
          setQuoteError(null)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setQuoteResult(null)
          setQuoteError({
            pricingKey: pricingFingerprint,
            message: 'Chưa kết nối được để tính báo giá.',
          })
        })
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // The key captures all amount-affecting values, including normalized code and zone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, pricingFingerprint, quoteRetry])

  useEffect(() => {
    if (!startCalendarEligible) return
    const controller = new AbortController()
    void fetchBookingCalendar({ items: validItems }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        const dates = result.error ? [] : result.dates
        setStartDates(dates)
        setCalendarItemsKey(startRequestKey)
        setStartCalendarError(result.error ? { key: startRequestKey, message: result.error } : null)
        setCart((current) =>
          current.start && dates.length && !dates.includes(current.start)
            ? setRentalDates(current)
            : current,
        )
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setStartDates([])
        setCalendarItemsKey(startRequestKey)
        setStartCalendarError({
          key: startRequestKey,
          message: 'Chưa tải được lịch nhận. Vui lòng thử lại.',
        })
      })
    return () => controller.abort()
    // startRequestKey captures item identity and retry generation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startCalendarEligible, startRequestKey])

  useEffect(() => {
    if (!endCalendarEligible || !cart.start) return
    const start = cart.start
    const controller = new AbortController()
    void fetchBookingCalendar({ items: validItems, start }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        const dates = result.error ? [] : result.dates
        setEndDates(dates)
        setEndCalendarKey(endRequestKey)
        setEndCalendarError(result.error ? { key: endRequestKey, message: result.error } : null)
        setCart((current) =>
          current.end && dates.length && !dates.includes(current.end)
            ? setRentalDates(current, current.start)
            : current,
        )
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setEndDates([])
        setEndCalendarKey(endRequestKey)
        setEndCalendarError({
          key: endRequestKey,
          message: 'Chưa tải được lịch trả. Vui lòng thử lại.',
        })
      })
    return () => controller.abort()
    // endRequestKey captures item identity, start date, and retry generations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endCalendarEligible, endRequestKey])

  useEffect(() => {
    if (actionState.orderId) {
      try {
        localStorage.removeItem(RENTAL_CART_STORAGE_KEY)
        window.dispatchEvent(new Event('air-rental-cart-change'))
      } catch {
        /* Still open the saved order. */
      }
      if (draftKey) {
        try {
          sessionStorage.removeItem(draftKey)
        } catch {
          /* Still open the saved order. */
        }
      }
      try {
        clearBookingKey(sessionStorage)
      } catch {
        /* Still open the saved order. */
      }
      router.push(`/don-thue/${actionState.orderId}`)
    }
  }, [actionState.orderId, router, draftKey])

  function rotateIdempotencyKey() {
    try {
      setIdempotencyKey(rotateBookingKey(sessionStorage))
      setAttemptStorageReady(true)
      setStorageError('')
      setAcknowledgedNewAttempt(true)
    } catch {
      setAttemptStorageReady(false)
      setStorageError('Không lưu được mã yêu cầu mới trong phiên này.')
    }
  }

  function updateCart(update: (current: RentalCart) => RentalCart) {
    setCart((current) => update(current))
  }

  const hasAllProducts =
    hydrated && cart.items.length > 0 && unknownItemCount === 0 && validItems.length > 0
  const currentStartDates = calendarItemsKey === startRequestKey ? startDates : []
  const currentEndDates = endCalendarKey === endRequestKey ? endDates : []
  const selectedDatesReady =
    Boolean(cart.start && currentStartDates.includes(cart.start)) &&
    Boolean(cart.end && currentEndDates.includes(cart.end)) &&
    !pendingCalendar &&
    !activeStartCalendarError &&
    !activeEndCalendarError
  const isDelivery = fulfillment === 'delivery'
  const addressLength = (isDelivery ? deliveryAddress : pickupNote).trim().length
  const addressError =
    isDelivery && addressLength < MIN_DELIVERY_ADDRESS_LENGTH
      ? `Vui lòng nhập địa chỉ giao hàng (ít nhất ${MIN_DELIVERY_ADDRESS_LENGTH} ký tự).`
      : addressLength > MAX_ADDRESS_LENGTH
        ? `Vui lòng nhập tối đa ${MAX_ADDRESS_LENGTH} ký tự.`
        : ''
  const showAddressError = addressTouched && Boolean(addressError)
  const canContinue =
    hasAllProducts &&
    selectedDatesReady &&
    attemptStorageReady &&
    !storageError &&
    (fulfillment === 'pickup' || Boolean(deliveryZoneId)) &&
    Boolean(activeQuote) &&
    !pendingQuote

  if (!hydrated)
    return (
      <div className="rental-panel" aria-busy="true">
        Đang mở giỏ thuê…
      </div>
    )
  if (cart.items.length === 0) {
    return (
      <section className="rental-panel rental-empty" data-testid="rental-cart-empty">
        <p>Giỏ thuê đang trống.</p>
        <Link className="primary" href="/san-pham">
          Xem thiết bị
        </Link>
      </section>
    )
  }

  return (
    <div className="rental-cart-layout" data-testid="rental-cart-panel">
      {!checkout && <RentalProgress step={selectedDatesReady ? 3 : 2} />}
      {storageError && (
        <p className="rental-error" role="alert">
          {storageError}
        </p>
      )}
      <section className="rental-panel">
        <h2>Thiết bị trong giỏ</h2>
        <div className="rental-cart-lines">
          {cart.items.map((item) => {
            const product = productsById.get(item.productId)
            const sample = product?.isSample ?? true
            return (
              <article className="rental-cart-line" key={item.productId}>
                <div>
                  <b>{product?.name ?? 'Sản phẩm không còn trong danh mục'}</b>
                  <p>
                    {sample
                      ? 'Mẫu tham khảo — không nhận đặt thuê'
                      : `${money(product?.pricePerDayVnd ?? 0)} / ngày · giá tham khảo`}
                  </p>
                </div>
                <div className="rental-cart-line-controls">
                  <div className="rental-qty-field">
                    <span>Số lượng</span>
                    <div className="rental-qty-stepper">
                      <button
                        type="button"
                        className="rental-qty-btn"
                        aria-label={`Giảm số lượng ${product?.name ?? 'sản phẩm'}`}
                        disabled={item.quantity <= 1}
                        onClick={() =>
                          updateCart((current) =>
                            setRentalQuantity(current, item.productId, item.quantity - 1),
                          )
                        }
                      >
                        −
                      </button>
                      <input
                        aria-label={`Số lượng ${product?.name ?? 'sản phẩm'}`}
                        type="number"
                        min={0}
                        max={20}
                        value={item.quantity}
                        onChange={(event) => {
                          // Ô trống khi đang xoá để gõ số mới: Number('') = 0 sẽ xoá luôn dòng
                          // khỏi giỏ. Chỉ xoá khi người dùng thật sự nhập 0.
                          if (event.target.value.trim() === '') return
                          const quantity = Number(event.target.value)
                          updateCart((current) =>
                            setRentalQuantity(current, item.productId, quantity),
                          )
                        }}
                      />
                      <button
                        type="button"
                        className="rental-qty-btn"
                        aria-label={`Tăng số lượng ${product?.name ?? 'sản phẩm'}`}
                        disabled={totalCartQuantity >= 20}
                        onClick={() =>
                          updateCart((current) =>
                            setRentalQuantity(current, item.productId, item.quantity + 1),
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rental-cart-remove"
                    aria-label={`Xoá ${product?.name ?? 'sản phẩm'} khỏi giỏ`}
                    onClick={() =>
                      updateCart((current) => setRentalQuantity(current, item.productId, 0))
                    }
                  >
                    Xoá
                  </button>
                </div>
              </article>
            )
          })}
        </div>
        {unknownItemCount > 0 && (
          <p className="rental-error">
            Một số sản phẩm mẫu hoặc đã bị gỡ khỏi danh mục nên chưa thể đặt thuê.
          </p>
        )}
      </section>

      <section className="rental-panel rental-calendar-panel">
        <h2>Chọn ngày thuê</h2>
        <p>
          Lịch chỉ hiển thị ngày có đủ máy cho toàn bộ giỏ. Đơn sẽ kiểm tra lại tồn kho khi xác
          nhận.
        </p>
        {/* [SỬA] Thay 2 thẻ <select> xổ dọc dài bằng 2 nút cuộn thẳng xuống lịch vuông */}
        <div className="rental-date-selects">
          <div>
            Ngày nhận
            <button
              id="rental-start"
              type="button"
              disabled={!hasAllProducts || pendingStartCalendar}
              className="rental-date-trigger"
              aria-label="Chọn ngày nhận"
              aria-pressed={dateSelection === 'start'}
              onClick={() => {
                setDateSelection('start')
                setDateFocusRequest((request) => request + 1)
              }}
              data-testid="rental-start"
              data-date={cart.start}
            >
              {cart.start ? formatDate(cart.start) : 'Chọn trên lịch bên dưới'}
            </button>
          </div>
          <div>
            Ngày trả
            <button
              id="rental-end"
              type="button"
              disabled={!cart.start || pendingEndCalendar}
              className="rental-date-trigger"
              aria-label="Chọn ngày trả"
              aria-pressed={dateSelection === 'end'}
              onClick={() => {
                setDateSelection('end')
                setDateFocusRequest((request) => request + 1)
              }}
              data-testid="rental-end"
              data-date={cart.end}
            >
              {cart.end ? formatDate(cart.end) : 'Chọn trên lịch bên dưới'}
            </button>
          </div>
        </div>
        <RentalDateCalendar
          startDate={cart.start}
          endDate={cart.end}
          availableStartDates={currentStartDates}
          availableEndDates={currentEndDates}
          selection={dateSelection}
          focusRequest={dateFocusRequest}
          disabled={!hasAllProducts}
          loading={pendingCalendar}
          onChange={(start, end) => {
            updateCart((current) => setRentalDates(current, start, end))
            if (start && !end) setDateSelection('end')
          }}
        />
        {activeStartCalendarError && (
          <div className="rental-retry-message" role="status">
            <p className="rental-error">{activeStartCalendarError}</p>
            <button type="button" className="secondary" onClick={() => setStartRetry((n) => n + 1)}>
              Thử tải lịch nhận lại
            </button>
          </div>
        )}
        {activeEndCalendarError && (
          <div className="rental-retry-message" role="status">
            <p className="rental-error">{activeEndCalendarError}</p>
            <button type="button" className="secondary" onClick={() => setEndRetry((n) => n + 1)}>
              Thử tải lịch trả lại
            </button>
          </div>
        )}
        {pendingCalendar && <p role="status">Đang kiểm tra lịch trống.</p>}
        {cart.start && cart.end && (
          <p>
            {rentalDays({ start: cart.start, end: cart.end })} ngày thuê, tính cả ngày nhận và ngày
            trả.
          </p>
        )}
        {estimatedDays > 0 && validItems.length > 0 && (
          <dl className="rental-estimate" data-testid="rental-estimate">
            <div>
              <dt>Tiền thuê theo báo giá</dt>
              <dd>{activeQuote ? money(estimatedSubtotal) : pendingQuote ? 'Đang tính…' : '—'}</dd>
            </div>
            {activeQuote && activeQuote.discountVnd > 0 && (
              <div>
                <dt>Giảm giá ({activeQuote.discountCode})</dt>
                <dd>−{money(activeQuote.discountVnd)}</dd>
              </div>
            )}
            {fulfillment === 'delivery' && selectedZone && activeQuote && (
              <div>
                <dt>Phí giao ({activeQuote.deliveryZoneName})</dt>
                <dd>{money(estimatedDeliveryFee)}</dd>
              </div>
            )}
            <div>
              <dt>Tổng tạm tính</dt>
              <dd data-testid="rental-estimate-total">
                {activeQuote ? money(estimatedTotal) : pendingQuote ? 'Đang tính…' : '—'}
              </dd>
            </div>
            <div>
              <dt>Ước tính tiền cọc</dt>
              <dd>{activeQuote ? money(estimatedDeposit) : '—'}</dd>
            </div>
            <small>
              Báo giá được tính từ bảng giá, bậc thuê, mã giảm và khu vực nhận đang chọn.
            </small>
          </dl>
        )}
        {pendingQuote && <p role="status">Đang tính lại báo giá…</p>}
        {activeQuoteError && (
          <div className="rental-retry-message" role="alert">
            <p className="rental-error">{activeQuoteError}</p>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setQuoteError(null)
                setQuoteRetry((n) => n + 1)
              }}
            >
              Tính báo giá lại
            </button>
          </div>
        )}
      </section>

      {checkout ? (
        <section className="rental-panel rental-checkout-panel">
          <aside className="checkout-sticky-summary" aria-live="polite">
            <div>
              <span>Tổng tiền thuê dự kiến</span>
              <strong>
                {activeQuote ? money(estimatedTotal) : pendingQuote ? 'Đang tính…' : '—'}
              </strong>
            </div>
            <div className="checkout-deposit">
              <span>Tiền cọc hoàn lại (dự kiến)</span>
              <strong>{activeQuote ? money(estimatedDeposit) : '—'}</strong>
            </div>
          </aside>
          <h2>Thông tin người thuê</h2>
          <form
            className="rental-form"
            action={action}
            data-testid="rental-checkout-form"
            onSubmit={(event) => {
              const errors: Record<string, string> = {}
              if (contactName.trim().length < 2)
                errors.name = 'Vui lòng nhập họ tên (ít nhất 2 ký tự).'
              if (!/^(0|\+84)(3|5|7|8|9)[0-9]{8}$/.test(contactPhone.trim()))
                errors.phone = 'Vui lòng nhập số điện thoại hợp lệ.'
              if (addressError) setAddressTouched(true)
              if (fulfillment === 'delivery' && !deliveryZoneId)
                errors.zone = 'Vui lòng chọn khu vực giao hàng.'
              if (!canContinue)
                errors.availability = 'Hãy chờ xác nhận lịch trống và báo giá trước khi gửi.'
              setFieldErrors(errors)
              if (addressError || Object.keys(errors).length > 0) event.preventDefault()
            }}
          >
            <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
            <input
              type="hidden"
              name="booking"
              value={JSON.stringify({
                items: validItems,
                dates: { start: cart.start, end: cart.end },
                fulfillment,
                customer: { name: '', phone: '', address: '' },
              })}
            />
            <input type="hidden" name="discountCode" value={activeQuote?.discountCode ?? ''} />
            <input
              type="hidden"
              name="deliveryZoneId"
              value={fulfillment === 'delivery' ? deliveryZoneId : ''}
            />
            {savedAddresses.length > 0 && (
              <>
                <label htmlFor="rental-saved-address">Dùng địa chỉ đã lưu</label>
                <select
                  id="rental-saved-address"
                  value={selectedAddressId}
                  onChange={(event) => {
                    setSelectedAddressId(event.target.value)
                    const chosen = savedAddresses.find((item) => item.id === event.target.value)
                    if (!chosen) return
                    setContactName(chosen.name)
                    setContactPhone(chosen.phone)
                    setDeliveryAddress(chosen.address)
                  }}
                  data-testid="rental-saved-address"
                >
                  {savedAddresses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label} — {item.name}, {item.address}
                    </option>
                  ))}
                  <option value="">Nhập thông tin khác</option>
                </select>
                <small>
                  <Link href="/tai-khoan/dia-chi">Quản lý sổ địa chỉ</Link>
                </small>
              </>
            )}
            <label htmlFor="rental-name">Họ và tên</label>
            <input
              id="rental-name"
              name="customerName"
              autoComplete="name"
              maxLength={120}
              aria-invalid={Boolean(fieldErrors.name)}
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
            />
            {fieldErrors.name && (
              <small className="field-error" role="alert">
                {fieldErrors.name}
              </small>
            )}
            <label htmlFor="rental-phone">Số điện thoại</label>
            <input
              id="rental-phone"
              name="customerPhone"
              type="tel"
              autoComplete="tel"
              aria-invalid={Boolean(fieldErrors.phone)}
              value={contactPhone}
              onChange={(event) => setContactPhone(event.target.value)}
            />
            {fieldErrors.phone && (
              <small className="field-error" role="alert">
                {fieldErrors.phone}
              </small>
            )}
            <label htmlFor="rental-fulfillment">Nhận thiết bị</label>
            <select
              id="rental-fulfillment"
              name="fulfillment"
              value={fulfillment}
              onChange={(event) => {
                setAddressTouched(false)
                setFulfillment(event.target.value === 'delivery' ? 'delivery' : 'pickup')
              }}
            >
              <option value="pickup">Nhận tại cửa hàng</option>
              <option value="delivery">Giao hàng</option>
            </select>
            {fulfillment === 'delivery' && (
              <>
                <label htmlFor="rental-zone">Khu vực giao</label>
                <select
                  id="rental-zone"
                  value={deliveryZoneId}
                  onChange={(event) => setDeliveryZoneId(event.target.value)}
                  aria-invalid={Boolean(fieldErrors.zone)}
                  data-testid="rental-zone"
                >
                  <option value="">Chọn khu vực giao hàng</option>
                  {deliveryZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name} —{' '}
                      {zone.freeFromVnd !== null
                        ? `miễn phí từ ${money(zone.freeFromVnd)}`
                        : money(zone.feeVnd)}
                    </option>
                  ))}
                </select>
                {fieldErrors.zone && (
                  <small className="field-error" role="alert">
                    {fieldErrors.zone}
                  </small>
                )}
                {selectedZone && (
                  <small>
                    Phí giao {activeQuote ? money(estimatedDeliveryFee) : 'đang chờ báo giá'}
                    {selectedZone.freeFromVnd !== null &&
                      ` · miễn phí khi tiền thuê sau giảm đạt ${money(selectedZone.freeFromVnd)}`}
                    .
                  </small>
                )}
              </>
            )}
            <label htmlFor="rental-discount">Mã giảm giá (không bắt buộc)</label>
            <div className="rental-discount-row">
              <input
                id="rental-discount"
                value={discountCode}
                onChange={(event) => {
                  setDiscountCode(event.target.value)
                }}
                maxLength={32}
                placeholder="WELCOME10"
                autoComplete="off"
                data-testid="rental-discount"
              />
              {activeQuote?.discountCode && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setDiscountCode('')
                  }}
                >
                  Bỏ mã
                </button>
              )}
            </div>
            {activeQuote?.discountCode && activeQuote.discountVnd > 0 && (
              <p className="rental-message" role="status">
                Đã áp dụng {activeQuote.discountCode}: giảm {money(activeQuote.discountVnd)}.
                {activeQuote.description ? ` ${activeQuote.description}` : ''}
              </p>
            )}
            <label htmlFor="rental-address">
              {fulfillment === 'delivery'
                ? 'Địa chỉ giao hàng'
                : 'Ghi chú nhận máy (không bắt buộc)'}
            </label>
            <textarea
              id="rental-address"
              name="customerAddress"
              maxLength={MAX_ADDRESS_LENGTH}
              required={isDelivery}
              aria-invalid={showAddressError}
              aria-describedby={showAddressError ? 'rental-address-error' : undefined}
              onBlur={() => setAddressTouched(true)}
              value={fulfillment === 'delivery' ? deliveryAddress : pickupNote}
              onChange={(event) => {
                if (fulfillment === 'delivery') setDeliveryAddress(event.target.value)
                else setPickupNote(event.target.value)
              }}
            />
            {showAddressError && (
              <small id="rental-address-error" className="field-error" role="alert">
                {addressError}
              </small>
            )}
            {fieldErrors.availability && (
              <p className="rental-error" role="alert">
                {fieldErrors.availability}
              </p>
            )}
            <button
              className="primary"
              type="submit"
              disabled={
                !canContinue ||
                Boolean(addressError) ||
                !idempotencyKey ||
                !attemptStorageReady ||
                !draftReady ||
                storageError !== '' ||
                submitting
              }
            >
              {submitting ? 'Đang giữ thiết bị…' : 'Tạo yêu cầu thuê'}
            </button>
            {actionState.error && (
              <p className="rental-error" role="alert">
                {actionState.error}
              </p>
            )}
            {actionState.requiresOrderCheck && <Link href="/don-thue">Mở danh sách đơn thuê</Link>}
            {actionState.uncertain && <Link href="/don-thue">Kiểm tra đơn trước khi gửi lại</Link>}
            {actionState.requiresOrderCheck && !acknowledgedNewAttempt && (
              <button type="button" className="secondary" onClick={rotateIdempotencyKey}>
                Tôi đã kiểm tra đơn; bắt đầu yêu cầu mới
              </button>
            )}
            <small>
              Giá được tính lại từ bảng giá; tồn kho được giữ cùng lúc cho toàn bộ giỏ. Chưa nhận
              thanh toán.
            </small>
          </form>
        </section>
      ) : (
        <section className="rental-panel rental-cart-next">
          <p>Giá và tiền cọc cuối cùng do hệ thống tính từ bảng giá tại thời điểm giữ thiết bị.</p>
          <Link
            className={`primary${canContinue ? '' : ' is-disabled'}`}
            aria-disabled={!canContinue}
            href={canContinue ? '/checkout' : '/gio-thue'}
          >
            Tiếp tục đặt thuê
          </Link>
          <Link href="/san-pham">Thêm thiết bị</Link>
        </section>
      )}
    </div>
  )
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'medium',
  }).format(new Date(`${value}T12:00:00+07:00`))
}
