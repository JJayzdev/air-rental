'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

interface RentalDateCalendarProps {
  startDate?: string
  endDate?: string
  availableStartDates: string[]
  availableEndDates: string[]
  selection?: 'start' | 'end'
  focusRequest?: number
  disabled?: boolean
  loading?: boolean
  onChange: (start?: string, end?: string) => void
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

function parseIsoMonth(iso: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso)
  if (!match) return null
  return { year: Number(match[1]), month: Number(match[2]) - 1 }
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function monthIndex(year: number, month: number): number {
  return year * 12 + month
}

function formatMonthTitle(year: number, month: number): string {
  const formatted = new Intl.DateTimeFormat('vi-VN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(Date.UTC(year, month, 15, 5, 0, 0)))
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

function formatDateAria(iso: string): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'full',
  }).format(new Date(`${iso}T12:00:00+07:00`))
}

function vnTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

/**
 * Lịch chọn khoảng ngày thuê theo tháng: làm mờ ngày hết máy, tô sáng khoảng đang chọn.
 * Đồng bộ hai chiều với hai ô chọn ngày nhận/trả trong RentalCartPanel.
 */
export function RentalDateCalendar({
  startDate,
  endDate,
  availableStartDates,
  availableEndDates,
  selection = 'start',
  focusRequest = 0,
  disabled = false,
  loading = false,
  onChange,
}: RentalDateCalendarProps) {
  const todayIso = useMemo(() => vnTodayIso(), [])
  const anchorIso = startDate || availableStartDates[0] || todayIso
  const anchorMonth = useMemo(
    () => parseIsoMonth(anchorIso) ?? { year: 2026, month: 0 },
    [anchorIso],
  )

  const [manualMonth, setManualMonth] = useState<{
    anchor: string
    year: number
    month: number
  } | null>(null)
  const viewMonth = useMemo(
    () =>
      manualMonth && manualMonth.anchor === anchorIso
        ? { year: manualMonth.year, month: manualMonth.month }
        : anchorMonth,
    [manualMonth, anchorIso, anchorMonth],
  )

  const startSet = useMemo(() => new Set(availableStartDates), [availableStartDates])
  const endSet = useMemo(() => new Set(availableEndDates), [availableEndDates])
  const calendarRef = useRef<HTMLDivElement>(null)

  const minMonth = useMemo(() => {
    const anchor = availableStartDates[0] || todayIso
    return parseIsoMonth(anchor) ?? anchorMonth
  }, [availableStartDates, todayIso, anchorMonth])

  const maxMonth = useMemo(() => {
    const lastAvailable =
      availableEndDates[availableEndDates.length - 1] ??
      availableStartDates[availableStartDates.length - 1]
    const parsed = lastAvailable ? parseIsoMonth(lastAvailable) : null
    if (parsed) return parsed
    const fallback = monthIndex(minMonth.year, minMonth.month) + 2
    return { year: Math.floor(fallback / 12), month: fallback % 12 }
  }, [availableStartDates, availableEndDates, minMonth])

  const selectingEnd = selection === 'end' && Boolean(startDate)

  // Only date trigger clicks should move focus; hydration and availability updates should not.
  useEffect(() => {
    const targetDate = selection === 'end' ? endDate || startDate : startDate
    const target = targetDate
      ? calendarRef.current?.querySelector<HTMLButtonElement>(`[data-date="${targetDate}"]`)
      : null
    if (target && !target.disabled) {
      calendarRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' })
      target.focus({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest])

  const cells = useMemo(() => {
    const { year, month } = viewMonth
    const firstDayUtc = new Date(Date.UTC(year, month, 1, 5, 0, 0))
    // Thứ 2 = 0 … Chủ nhật = 6
    const offset = (firstDayUtc.getUTCDay() + 6) % 7
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0, 5, 0, 0)).getUTCDate()
    const list: Array<{ iso: string; day: number } | null> = []
    for (let i = 0; i < offset; i++) list.push(null)
    for (let day = 1; day <= daysInMonth; day++) {
      list.push({ iso: toIsoDate(year, month, day), day })
    }
    return list
  }, [viewMonth])

  const canGoPrev =
    monthIndex(viewMonth.year, viewMonth.month) > monthIndex(minMonth.year, minMonth.month)
  const canGoNext =
    monthIndex(viewMonth.year, viewMonth.month) < monthIndex(maxMonth.year, maxMonth.month)

  function shiftMonth(delta: number) {
    const nextIdx = monthIndex(viewMonth.year, viewMonth.month) + delta
    setManualMonth({
      anchor: anchorIso,
      year: Math.floor(nextIdx / 12),
      month: ((nextIdx % 12) + 12) % 12,
    })
  }

  function handleDayClick(iso: string) {
    if (disabled || loading) return
    if (selectingEnd && startDate) {
      if (endSet.has(iso)) {
        onChange(startDate, iso)
        return
      }
      if (startSet.has(iso)) {
        onChange(iso, undefined)
      }
      return
    }
    if (startSet.has(iso)) {
      onChange(iso, undefined)
    }
  }

  return (
    <div
      ref={calendarRef}
      className="rental-calendar-widget"
      aria-label="Lịch chọn ngày thuê"
      aria-busy={loading}
      data-testid="rental-date-calendar"
    >
      <div className="rental-calendar-head">
        <button
          type="button"
          className="rental-calendar-nav"
          aria-label="Tháng trước"
          disabled={!canGoPrev || disabled}
          onClick={() => shiftMonth(-1)}
        >
          ‹
        </button>
        <strong>{formatMonthTitle(viewMonth.year, viewMonth.month)}</strong>
        <button
          type="button"
          className="rental-calendar-nav"
          aria-label="Tháng sau"
          disabled={!canGoNext || disabled}
          onClick={() => shiftMonth(1)}
        >
          ›
        </button>
      </div>

      <p className="rental-calendar-hint">
        {loading
          ? 'Đang kiểm tra lịch trống…'
          : selectingEnd
            ? 'Chọn ngày trả (có thể chọn trùng ngày nhận nếu thuê 1 ngày).'
            : 'Chọn ngày nhận trên lịch.'}
      </p>

      <div className="rental-calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>

      <div className="rental-calendar-grid" role="grid">
        {cells.map((cell, index) => {
          if (!cell) {
            return <span className="rental-calendar-empty" key={`empty-${index}`} aria-hidden />
          }
          const { iso, day } = cell
          const isStart = startDate === iso
          const isEnd = endDate === iso
          const isInRange = Boolean(startDate && endDate && iso > startDate && iso < endDate)
          const isSelectable = selectingEnd
            ? endSet.has(iso) || Boolean(startDate && iso < startDate && startSet.has(iso))
            : startSet.has(iso)
          const isToday = iso === todayIso

          const classNames = ['rental-calendar-day']
          if (isStart) classNames.push('is-start')
          if (isEnd) classNames.push('is-end')
          if (isInRange) classNames.push('is-in-range')
          if (isToday) classNames.push('is-today')
          if (!isSelectable) classNames.push('is-unavailable')

          return (
            <button
              key={iso}
              data-date={iso}
              type="button"
              className={classNames.join(' ')}
              disabled={disabled || loading || !isSelectable}
              aria-pressed={isStart || isEnd}
              aria-label={`${formatDateAria(iso)}${isSelectable ? '' : ' — hết máy hoặc ngoài lịch đặt'}`}
              onClick={() => handleDayClick(iso)}
            >
              {day}
            </button>
          )
        })}
      </div>

      <div className="rental-calendar-foot">
        <div className="rental-calendar-legend" aria-hidden="true">
          <span>
            <i className="is-sample-available" /> Còn máy
          </span>
          <span>
            <i className="is-sample-selected" /> Đang chọn
          </span>
          <span>
            <i className="is-sample-unavailable" /> Hết máy
          </span>
        </div>
        {startDate && (
          <button
            type="button"
            className="rental-calendar-clear"
            disabled={disabled || loading}
            onClick={() => onChange(undefined, undefined)}
          >
            Chọn lại ngày
          </button>
        )}
      </div>
    </div>
  )
}
