import assert from 'node:assert/strict'
import test from 'node:test'
import { isVoidedOrder, paymentGateReason, type OrderFinancialSummary } from './financial-rules.ts'

test('pending holds stop accepting payment at expiry without affecting confirmed orders', () => {
  const expiresAt = '2026-12-31T17:00:00Z'
  const now = Date.parse(expiresAt)
  assert.equal(isVoidedOrder({ state: 'pending', expiresAt }, now - 1), false)
  assert.equal(isVoidedOrder({ state: 'pending', expiresAt }, now), true)
  assert.equal(isVoidedOrder({ state: 'confirmed', expiresAt }, now + 1), false)
  assert.equal(isVoidedOrder({ state: 'cancelled', expiresAt: null }, now), true)
})

const balanced: OrderFinancialSummary = {
  orderId: 'order',
  collectedVnd: 1_500_000,
  depositDueVnd: 0,
  totalDueVnd: 0,
  overpaidVnd: 0,
  paymentRevision: 'revision-1',
  canCollect: true,
}

test('confirmation does not require a deposit; delivering needs deposit paid', () => {
  assert.equal(paymentGateReason('confirmed', { ...balanced, depositDueVnd: 100 }), null)
  assert.equal(
    paymentGateReason('delivering', { ...balanced, depositDueVnd: 1 }),
    'Cần thu đủ tiền cọc trước khi bàn giao thiết bị.',
  )
})

test('active and both completed paths need the full rental and deposit balance', () => {
  const due = { ...balanced, totalDueVnd: 100 }
  assert.match(paymentGateReason('active', due) ?? '', /đang thuê/)
  assert.match(paymentGateReason('completed', due) ?? '', /hoàn thành đơn/)
})

test('missing financial snapshot fails closed', () => {
  assert.match(paymentGateReason('delivering', undefined) ?? '', /Không tải được/)
})
