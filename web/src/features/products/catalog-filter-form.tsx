'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import Link from 'next/link'
import { catalogDateErrors } from './catalog-dates'
import { CATALOG_CATEGORIES } from './catalog-data'
import { searchText } from './catalog-data'

export type CatalogFilterOption = {
  brand: string
  price: number
  deposit: number
  category: string
  search: string
  sample: boolean
}

export interface CatalogFilterFormProps {
  query: string
  category: string
  sort: 'popular' | 'price-asc' | 'price-desc'
  brand: string
  priceMin: string
  priceMax: string
  depositMin: string
  depositMax: string
  start: string
  end: string
  availableOnly: boolean
  brands: string[]
  activeCount: number
  options?: CatalogFilterOption[]
}

type Errors = Partial<
  Record<'start' | 'end' | 'price-min' | 'price-max' | 'deposit-min' | 'deposit-max', string>
>

function amount(value: FormDataEntryValue | null): number | null {
  if (typeof value !== 'string' || value === '') return null
  if (!/^\d{1,10}$/.test(value)) return Number.NaN
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : Number.NaN
}

function validate(form: HTMLFormElement): Errors {
  const data = new FormData(form)
  const errors: Errors = {}
  const start = String(data.get('start') ?? '')
  const end = String(data.get('end') ?? '')
  const available = data.get('available') === '1'
  Object.assign(errors, catalogDateErrors(start, end, available))
  for (const [minName, maxName, label] of [
    ['price-min', 'price-max', 'Giá thuê'],
    ['deposit-min', 'deposit-max', 'Tiền cọc'],
  ] as const) {
    const min = amount(data.get(minName))
    const max = amount(data.get(maxName))
    if (Number.isNaN(min)) errors[minName] = `${label}: nhập số nguyên không âm.`
    if (Number.isNaN(max)) errors[maxName] = `${label}: nhập số nguyên không âm.`
    if (min !== null && max !== null && Number.isFinite(min) && Number.isFinite(max) && min > max) {
      errors[minName] = `${label}: mức từ phải nhỏ hơn hoặc bằng mức đến.`
      errors[maxName] = `${label}: mức đến phải lớn hơn hoặc bằng mức từ.`
    }
  }
  return errors
}

function estimateCount(options: CatalogFilterOption[], values: Record<string, string>) {
  const query = searchText(values.q ?? '')
  return options.filter((item) => {
    const minimumPrice = values['price-min'] ? Number(values['price-min']) : null
    const maximumPrice = values['price-max'] ? Number(values['price-max']) : null
    const minimumDeposit = values['deposit-min'] ? Number(values['deposit-min']) : null
    const maximumDeposit = values['deposit-max'] ? Number(values['deposit-max']) : null
    return (
      (!query || searchText(item.search).includes(query)) &&
      (!values.brand || item.brand === values.brand) &&
      (!values['danh-muc'] ||
        values['danh-muc'] === 'all' ||
        item.category === values['danh-muc']) &&
      (minimumPrice === null || item.price >= minimumPrice) &&
      (maximumPrice === null || item.price <= maximumPrice) &&
      (minimumDeposit === null || item.deposit >= minimumDeposit) &&
      (maximumDeposit === null || item.deposit <= maximumDeposit)
    )
  }).length
}

export function CatalogFilterForm(props: CatalogFilterFormProps) {
  const [expanded, setExpanded] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [values, setValues] = useState({
    q: props.query,
    brand: props.brand,
    'danh-muc': props.category,
    'sap-xep':
      props.sort === 'popular' ? 'pho-bien' : props.sort === 'price-asc' ? 'gia-tang' : 'gia-giam',
    'price-min': props.priceMin,
    'price-max': props.priceMax,
    'deposit-min': props.depositMin,
    'deposit-max': props.depositMax,
    start: props.start,
    end: props.end,
    available: props.availableOnly ? '1' : '',
  })
  const formRef = useRef<HTMLFormElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const estimate = useMemo(
    () => estimateCount(props.options ?? [], values),
    [props.options, values],
  )
  useEffect(() => {
    if (!expanded) return
    const opener = openerRef.current
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : opener
    const previousBodyOverflow = document.body.style.overflow
    const previousRootOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    const panel = formRef.current
    const focusable = () =>
      panel?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? []
    const frame = requestAnimationFrame(() => focusable()[0]?.focus())
    const desktopQuery = window.matchMedia('(min-width: 701px)')
    const onBreakpointChange = (event: MediaQueryListEvent) => {
      if (event.matches) setExpanded(false)
    }
    desktopQuery.addEventListener('change', onBreakpointChange)
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setExpanded(false)
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return
      if (
        event.shiftKey &&
        (document.activeElement === first || !panel?.contains(document.activeElement))
      ) {
        event.preventDefault()
        last.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !panel?.contains(document.activeElement))
      ) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      desktopQuery.removeEventListener('change', onBreakpointChange)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousRootOverflow
      if (opener?.isConnected) opener.focus()
      else active?.focus()
    }
  }, [expanded])

  function handleChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value, type } = event.currentTarget
    const nextValue =
      type === 'checkbox' && event.currentTarget instanceof HTMLInputElement
        ? event.currentTarget.checked
          ? '1'
          : ''
        : value
    setValues((current) => ({ ...current, [name]: nextValue }))
    setErrors((current) => {
      if (!(name in current)) return current
      const next = { ...current }
      delete next[name as keyof Errors]
      return next
    })
    if (name === 'danh-muc' || name === 'sap-xep') formRef.current?.requestSubmit()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const nextErrors = validate(event.currentTarget)
    if (Object.keys(nextErrors).length) {
      event.preventDefault()
      setErrors(nextErrors)
      return
    }
    setErrors({})
    setExpanded(false)
  }

  function fieldError(name: keyof Errors) {
    return errors[name] ? (
      <small className="catalog-field-error" id={`filter-error-${name}`} role="alert">
        {errors[name]}
      </small>
    ) : null
  }

  return (
    <div className={expanded ? 'mobile-catalog-filter expanded' : 'mobile-catalog-filter'}>
      <button
        ref={openerRef}
        type="button"
        className="catalog-filter-open"
        aria-expanded={expanded}
        aria-controls="catalog-filter-panel"
        onClick={() => setExpanded(!expanded)}
      >
        <span>Lọc thiết bị</span>
        <small>
          {props.activeCount
            ? `${props.activeCount} bộ lọc đang dùng`
            : 'Danh mục, giá, thương hiệu và ngày'}
        </small>
      </button>
      {expanded && (
        <button
          type="button"
          className="catalog-filter-backdrop"
          aria-label="Đóng bộ lọc"
          onClick={() => setExpanded(false)}
        />
      )}
      <form
        ref={formRef}
        id="catalog-filter-panel"
        className="catalog-filters"
        action="/san-pham"
        method="get"
        onSubmit={handleSubmit}
        role={expanded ? 'dialog' : undefined}
        aria-modal={expanded ? true : undefined}
        aria-label={expanded ? 'Bộ lọc thiết bị' : undefined}
      >
        <div className="catalog-filter-sheet-head">
          <strong>Bộ lọc</strong>
          <button type="button" onClick={() => setExpanded(false)} aria-label="Đóng bộ lọc">
            Đóng
          </button>
        </div>
        <label>
          Từ khóa
          <input
            name="q"
            maxLength={100}
            placeholder="Tên hoặc cấu hình"
            value={values.q}
            onChange={handleChange}
          />
        </label>
        <label>
          Danh mục
          <select name="danh-muc" value={values['danh-muc']} onChange={handleChange}>
            {CATALOG_CATEGORIES.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Thương hiệu
          <select name="brand" value={values.brand} onChange={handleChange}>
            <option value="">Tất cả thương hiệu</option>
            {props.brands.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sắp xếp
          <select name="sap-xep" value={values['sap-xep']} onChange={handleChange}>
            <option value="pho-bien">Thứ tự mặc định</option>
            <option value="gia-tang">Giá thấp đến cao</option>
            <option value="gia-giam">Giá cao đến thấp</option>
          </select>
        </label>
        <fieldset className="catalog-filter-range">
          <legend>Giá thuê mỗi ngày (₫)</legend>
          <label>
            <span>Từ</span>
            <input
              name="price-min"
              inputMode="numeric"
              type="number"
              min="0"
              value={values['price-min']}
              onChange={handleChange}
              placeholder="0"
              aria-describedby={errors['price-min'] ? 'filter-error-price-min' : undefined}
            />
          </label>
          <label>
            <span>Đến</span>
            <input
              name="price-max"
              inputMode="numeric"
              type="number"
              min="0"
              value={values['price-max']}
              onChange={handleChange}
              placeholder="Không giới hạn"
              aria-describedby={errors['price-max'] ? 'filter-error-price-max' : undefined}
            />
          </label>
          {fieldError('price-min')}
          {fieldError('price-max')}
        </fieldset>
        <fieldset className="catalog-filter-range">
          <legend>Tiền cọc (₫)</legend>
          <label>
            <span>Từ</span>
            <input
              name="deposit-min"
              inputMode="numeric"
              type="number"
              min="0"
              value={values['deposit-min']}
              onChange={handleChange}
              placeholder="0"
              aria-describedby={errors['deposit-min'] ? 'filter-error-deposit-min' : undefined}
            />
          </label>
          <label>
            <span>Đến</span>
            <input
              name="deposit-max"
              inputMode="numeric"
              type="number"
              min="0"
              value={values['deposit-max']}
              onChange={handleChange}
              placeholder="Không giới hạn"
              aria-describedby={errors['deposit-max'] ? 'filter-error-deposit-max' : undefined}
            />
          </label>
          {fieldError('deposit-min')}
          {fieldError('deposit-max')}
        </fieldset>
        <fieldset className="catalog-filter-dates">
          <legend>Ngày thuê</legend>
          <label>
            <span>Ngày nhận</span>
            <input
              name="start"
              type="date"
              value={values.start}
              onChange={handleChange}
              aria-describedby={errors.start ? 'filter-error-start' : undefined}
            />
            {fieldError('start')}
          </label>
          <label>
            <span>Ngày trả</span>
            <input
              name="end"
              type="date"
              value={values.end}
              onChange={handleChange}
              aria-describedby={errors.end ? 'filter-error-end' : undefined}
            />
            {fieldError('end')}
          </label>
          <label className="catalog-available-only">
            <input
              type="checkbox"
              name="available"
              value="1"
              checked={values.available === '1'}
              onChange={handleChange}
            />{' '}
            Chỉ hiện thiết bị còn lịch
          </label>
          <small>
            Kiểm tra lịch bằng tồn kho thực tế. Sản phẩm mẫu không được tính là còn lịch.
          </small>
        </fieldset>
        <div className="catalog-filter-actions">
          <Link className="catalog-reset" href="/san-pham" onClick={() => setExpanded(false)}>
            Xóa bộ lọc
          </Link>
          <button className="primary" type="submit">
            {values.available === '1' || values.start || values.end
              ? 'Kiểm tra lịch'
              : `Xem ${estimate} kết quả`}
          </button>
        </div>
      </form>
    </div>
  )
}
