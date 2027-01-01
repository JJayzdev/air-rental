import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { recordManualPayment } from './actions'
import { money } from '@/lib/format'

interface CashCollectionActionsProps {
  orderId: string
  collectedVnd: number
  depositDueVnd: number
  totalDueVnd: number
  overpaidVnd: number
  paymentRevision: string
  canCollect: boolean
  lockedReason?: string
}

export function CashCollectionActions({
  orderId,
  collectedVnd,
  depositDueVnd,
  totalDueVnd,
  overpaidVnd,
  paymentRevision,
  canCollect,
  lockedReason,
}: CashCollectionActionsProps) {
  const depositAvailable = canCollect && depositDueVnd > 0
  const fullAvailable = canCollect && totalDueVnd > 0

  return (
    <section className="rental-cash-collection" aria-label="Thu tiền mặt">
      <h3>Thu tiền mặt</h3>
      <p className="rental-notice">
        Số tiền được tính từ sổ thanh toán. Nếu có giao dịch mới sau khi mở trang, cần tải lại và
        xác nhận theo số dư mới.
      </p>
      <dl className="rental-order-totals">
        <div>
          <dt>Tổng đã thu</dt>
          <dd>{money(collectedVnd)}</dd>
        </div>
        <div>
          <dt>Còn thiếu cọc</dt>
          <dd>{money(depositDueVnd)}</dd>
        </div>
        <div>
          <dt>Còn thiếu tổng</dt>
          <dd>{money(totalDueVnd)}</dd>
        </div>
        <div>
          <dt>Thu thừa</dt>
          <dd>{money(overpaidVnd)}</dd>
        </div>
      </dl>
      {lockedReason && <p className="rental-notice">{lockedReason}</p>}
      {depositAvailable && (
        <form action={recordManualPayment}>
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="mode" value="deposit" />
          <input type="hidden" name="paymentRevision" value={paymentRevision} />
          <input type="hidden" name="idempotencyKey" value={crypto.randomUUID()} />
          <ConfirmSubmitButton
            label={`Thu phần cọc còn thiếu (${money(depositDueVnd)})`}
            confirmLabel="Xác nhận đã nhận tiền cọc"
            cancelLabel="Thôi"
          />
        </form>
      )}
      {fullAvailable && (
        <form action={recordManualPayment}>
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="mode" value="full" />
          <input type="hidden" name="paymentRevision" value={paymentRevision} />
          <input type="hidden" name="idempotencyKey" value={crypto.randomUUID()} />
          <ConfirmSubmitButton
            label={`Thu toàn bộ còn thiếu (${money(totalDueVnd)})`}
            confirmLabel="Xác nhận đã nhận đủ tiền"
            cancelLabel="Thôi"
          />
        </form>
      )}
    </section>
  )
}
