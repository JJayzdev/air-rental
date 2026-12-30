function vnToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function validIsoDate(value: string): number | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return null
  const time = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null
}

export function catalogDateErrors(
  start: string,
  end: string,
  available: boolean,
  asOf = vnToday(),
) {
  const errors: Partial<Record<'start' | 'end', string>> = {}
  const startDay = validIsoDate(start)
  const endDay = validIsoDate(end)
  const today = validIsoDate(asOf)!
  const maxStart = today + 62 * 86_400_000

  if (start || end || available) {
    if (!start) errors.start = 'Chọn ngày nhận để kiểm tra lịch.'
    else if (startDay === null) errors.start = 'Ngày nhận không hợp lệ.'
    else if (startDay < today || startDay > maxStart)
      errors.start = 'Ngày nhận phải nằm trong 63 ngày tới.'
    if (!end) errors.end = 'Chọn ngày trả để kiểm tra lịch.'
    else if (endDay === null) errors.end = 'Ngày trả không hợp lệ.'
    else if (startDay !== null && endDay < startDay)
      errors.end = 'Ngày trả phải từ ngày nhận trở đi.'
    else if (startDay !== null && endDay - startDay > 62 * 86_400_000)
      errors.end = 'Thời gian thuê tối đa là 63 ngày.'
  }

  return errors
}
