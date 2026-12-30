const STEPS = ['Giỏ thuê', 'Chọn lịch', 'Thông tin', 'Thanh toán']

export function RentalProgress({
  step,
  complete = false,
}: {
  step: 1 | 2 | 3 | 4
  complete?: boolean
}) {
  return (
    <ol className="rental-checkout-progress" aria-label="Tiến trình đặt thuê">
      {STEPS.map((label, index) => {
        const number = (index + 1) as 1 | 2 | 3 | 4
        const isComplete = number < step || (number === step && complete)
        const isActive = number === step && !complete
        return (
          <li
            key={label}
            className={isComplete ? 'is-complete' : isActive ? 'is-active' : undefined}
            aria-current={isActive ? 'step' : undefined}
          >
            <span>{isComplete ? '✓' : number}</span>
            <small>{label}</small>
          </li>
        )
      })}
    </ol>
  )
}
