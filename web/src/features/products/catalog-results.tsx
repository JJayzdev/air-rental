'use client'

import { useEffect, useMemo, useState } from 'react'
import { CatalogProductCard } from './catalog-product-card'
import type { CatalogProduct } from './catalog-data'

type Props = {
  products: CatalogProduct[]
  signedIn: boolean
  favoriteIds: string[]
  favoriteNext: string
  startDate: string
  endDate: string
  availableOnly: boolean
}

type AvailabilityState = { ids: Set<string>; error: string; key: string }

import { catalogDateErrors } from './catalog-dates'

export function CatalogResults({
  products,
  signedIn,
  favoriteIds,
  favoriteNext,
  startDate,
  endDate,
  availableOnly,
}: Props) {
  const [availability, setAvailability] = useState<AvailabilityState>({
    ids: new Set(),
    error: '',
    key: '',
  })
  const [attempt, retry] = useState(0)
  const [compare, setCompare] = useState<CatalogProduct[]>([])
  const [compareMessage, setCompareMessage] = useState('')
  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds])
  const productIds = useMemo(
    () =>
      products
        .filter((product) => !product.isSample)
        .map((product) => product.id)
        .sort(),
    [products],
  )
  const productKey = productIds.join(',')
  const dateRange = Object.keys(catalogDateErrors(startDate, endDate, true)).length === 0
  const requestKey = `${attempt}:${startDate}:${endDate}:${productKey}`

  useEffect(() => {
    if (!dateRange) return
    const controller = new AbortController()
    const ids = productKey ? productKey.split(',') : []

    async function checkAvailability() {
      const found = new Set<string>()
      let nextIndex = 0
      let hasError = false
      const workers = Array.from({ length: Math.min(4, ids.length) }, async () => {
        while (!controller.signal.aborted) {
          const index = nextIndex++
          const productId = ids[index]
          if (!productId) return
          try {
            const response = await fetch('/api/booking/calendar', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ items: [{ productId, quantity: 1 }], start: startDate }),
              signal: controller.signal,
            })
            const result = (await response.json()) as { dates?: string[]; error?: string }
            if (!response.ok || result.error) {
              hasError = true
              continue
            }
            if (result.dates?.includes(endDate)) found.add(productId)
          } catch {
            if (!controller.signal.aborted) hasError = true
          }
        }
      })
      await Promise.all(workers)
      if (!controller.signal.aborted) {
        setAvailability({
          ids: found,
          error: hasError ? 'Chưa kiểm tra được một số lịch. Kết quả khả dụng chưa đầy đủ.' : '',
          key: requestKey,
        })
      }
    }
    void checkAvailability()
    return () => controller.abort()
  }, [dateRange, endDate, productKey, requestKey, startDate])

  const loading = dateRange && availability.key !== requestKey
  const availabilityError =
    (availableOnly || startDate || endDate) && !dateRange
      ? 'Chọn ngày hợp lệ trong 63 ngày tới, thời lượng tối đa 63 ngày.'
      : availability.key === requestKey
        ? availability.error
        : ''
  const results = availableOnly
    ? !dateRange || loading
      ? []
      : products.filter((product) => availability.ids.has(product.id))
    : products

  function toggleCompare(product: CatalogProduct) {
    if (compare.some((item) => item.id === product.id)) {
      setCompare(compare.filter((item) => item.id !== product.id))
      setCompareMessage('')
      return
    }
    if (compare.length >= 3) {
      setCompareMessage('So sánh tối đa 3 thiết bị cùng lúc.')
      return
    }
    setCompare([...compare, product])
    setCompareMessage('')
  }

  return (
    <>
      <p className="catalog-result-count" aria-live="polite">
        {loading && availableOnly ? 'Đang kiểm tra lịch…' : `${results.length} thiết bị phù hợp`}
      </p>
      {availabilityError && (
        <p className="catalog-availability-error" role="status">
          {availabilityError}{' '}
          {dateRange && (
            <button type="button" onClick={() => retry((n) => n + 1)}>
              Thử lại
            </button>
          )}
        </p>
      )}
      {loading && availableOnly ? (
        <div className="inventory-skeleton" aria-hidden="true">
          <div />
          <div />
          <div />
        </div>
      ) : results.length ? (
        <div className="product-grid catalog-grid">
          {results.map((product) => (
            <CatalogProductCard
              key={product.id}
              product={product}
              signedIn={signedIn}
              favorited={favoriteSet.has(product.id)}
              favoriteNext={favoriteNext}
              compareSelected={compare.some((item) => item.id === product.id)}
              onCompare={toggleCompare}
              detailDates={dateRange ? { start: startDate, end: endDate } : undefined}
              availabilityStatus={
                dateRange
                  ? product.isSample
                    ? 'unknown'
                    : loading
                      ? 'checking'
                      : availabilityError
                        ? 'unknown'
                        : availability.ids.has(product.id)
                          ? 'available'
                          : 'unavailable'
                  : undefined
              }
            />
          ))}
        </div>
      ) : (
        <div className="empty">
          <h2>
            {availabilityError ? 'Chưa thể xác nhận lịch' : 'Không tìm thấy thiết bị phù hợp'}
          </h2>
          <p>
            {availabilityError
              ? 'Vui lòng kiểm tra lại bộ lọc.'
              : availableOnly
                ? 'Không có thiết bị nào còn lịch trong khoảng ngày đã chọn.'
                : 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm.'}
          </p>
        </div>
      )}
      {compare.length > 0 && (
        <aside className="catalog-compare-tray" aria-label="Thiết bị đang so sánh">
          <span>Đang chọn {compare.length}/3</span>
          <div>
            {compare.map((item) => (
              <span key={item.id}>
                <span>{item.name}</span>
                <button
                  type="button"
                  aria-label={`Bỏ ${item.name} khỏi so sánh`}
                  onClick={() => toggleCompare(item)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          {compare.length >= 2 && (
            <details className="catalog-compare-details">
              <summary>So sánh</summary>
              <div className="catalog-compare-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Thông tin</th>
                      {compare.map((item) => (
                        <th key={item.id}>{item.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th>Giá thuê/ngày</th>
                      {compare.map((item) => (
                        <td key={item.id}>{item.pricePerDayVnd.toLocaleString('vi-VN')}₫</td>
                      ))}
                    </tr>
                    <tr>
                      <th>Tiền cọc</th>
                      {compare.map((item) => (
                        <td key={item.id}>{item.depositVnd.toLocaleString('vi-VN')}₫</td>
                      ))}
                    </tr>
                    <tr>
                      <th>Danh mục</th>
                      {compare.map((item) => (
                        <td key={item.id}>{item.categoryName}</td>
                      ))}
                    </tr>
                    {Array.from(
                      new Set(compare.flatMap((item) => Object.keys(item.specifications))),
                    )
                      .slice(0, 5)
                      .map((key) => (
                        <tr key={key}>
                          <th>{key.replaceAll('_', ' ')}</th>
                          {compare.map((item) => (
                            <td key={item.id}>{item.specifications[key] ?? '—'}</td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          <button
            type="button"
            onClick={() => {
              setCompare([])
              setCompareMessage('')
            }}
          >
            Xóa lựa chọn
          </button>
        </aside>
      )}
      {compareMessage && (
        <p className="catalog-compare-message" role="status">
          {compareMessage}
        </p>
      )}
    </>
  )
}
