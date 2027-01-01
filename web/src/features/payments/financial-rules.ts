export function isVoidedOrder(
  order: { state: string; expiresAt: string | null },
  now = Date.now(),
) {
  return (
    order.state === 'cancelled' ||
    order.state === 'expired' ||
    (order.state === 'pending' && order.expiresAt !== null && Date.parse(order.expiresAt) <= now)
  )
}

export interface OrderFinancialSummary {
  orderId: string
  collectedVnd: number
  depositDueVnd: number
  totalDueVnd: number
  overpaidVnd: number
  paymentRevision: string
  canCollect: boolean
}

export type PaymentGatedTransition = 'confirmed' | 'delivering' | 'active' | 'completed'

export function paymentGateReason(
  next: PaymentGatedTransition,
  summary: OrderFinancialSummary | undefined,
): string | null {
  if (next === 'confirmed') return null
  if (!summary) return 'Không tải được tình hình thanh toán; hãy tải lại trang rồi thử lại.'
  if (next === 'delivering' && summary.depositDueVnd > 0)
    return 'Cần thu đủ tiền cọc trước khi bàn giao thiết bị.'
  if ((next === 'active' || next === 'completed') && summary.totalDueVnd > 0)
    return `Cần thu đủ tiền thuê và cọc trước khi ${next === 'active' ? 'chuyển sang đang thuê' : 'hoàn thành đơn'}.`
  return null
}
