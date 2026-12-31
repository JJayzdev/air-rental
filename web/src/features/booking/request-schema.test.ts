import assert from 'node:assert/strict'
import test from 'node:test'
import { multiBookingRequestSchema } from './request-schema.ts'

const productId = '10000000-0000-4000-8000-000000000001'
const base = {
  idempotencyKey: '20000000-0000-4000-8000-000000000001',
  items: [{ productId, quantity: 2 }],
  dates: { start: '2099-05-10', end: '2099-05-11' },
  fulfillment: 'pickup',
  customer: { name: 'Rental Customer', phone: '0912345678', address: '123 Example street' },
}

test('multi-product booking input accepts only product IDs, quantities, dates, and contact details', () => {
  assert.equal(multiBookingRequestSchema.safeParse(base).success, true)
  assert.equal(multiBookingRequestSchema.safeParse({ ...base, total: 1 }).success, false)
  assert.equal(
    multiBookingRequestSchema.safeParse({ ...base, items: [{ ...base.items[0], price: 1 }] })
      .success,
    false,
  )
  assert.equal(
    multiBookingRequestSchema.safeParse({
      ...base,
      customer: { ...base.customer, userId: productId },
    }).success,
    false,
  )
})

test('multi-product schema rejects impossible dates, reversed ranges, and carts over the cap', () => {
  assert.equal(
    multiBookingRequestSchema.safeParse({
      ...base,
      dates: { start: '2099-02-29', end: '2099-03-01' },
    }).success,
    false,
  )
  assert.equal(
    multiBookingRequestSchema.safeParse({
      ...base,
      dates: { start: '2099-05-11', end: '2099-05-10' },
    }).success,
    false,
  )
  assert.equal(
    multiBookingRequestSchema.safeParse({
      ...base,
      items: [
        { productId, quantity: 20 },
        { productId, quantity: 1 },
      ],
    }).success,
    false,
  )
})

test('discount codes are normalised and invalid formats are rejected', () => {
  assert.equal(multiBookingRequestSchema.parse(base).discountCode, '')
  assert.equal(
    multiBookingRequestSchema.parse({ ...base, discountCode: ' welcome10 ' }).discountCode,
    'WELCOME10',
  )
  assert.equal(multiBookingRequestSchema.safeParse({ ...base, discountCode: 'a' }).success, false)
  assert.equal(
    multiBookingRequestSchema.safeParse({ ...base, discountCode: 'bad code' }).success,
    false,
  )
})

test('delivery needs a zone while pickup cannot carry one', () => {
  const zoneId = '20000000-0000-4000-8000-000000000001'
  const delivery = { ...base, fulfillment: 'delivery' as const }
  assert.equal(multiBookingRequestSchema.safeParse(delivery).success, false)
  assert.equal(
    multiBookingRequestSchema.safeParse({ ...delivery, deliveryZoneId: zoneId }).success,
    true,
  )
  assert.equal(
    multiBookingRequestSchema.safeParse({ ...base, deliveryZoneId: zoneId }).success,
    false,
  )
})

test('delivery validates the trimmed address at the five-character boundary', () => {
  for (const address of [' 1234 ', ' 12345 ']) {
    const result = multiBookingRequestSchema.safeParse({
      ...base,
      customer: { ...base.customer, address },
      fulfillment: 'delivery',
      deliveryZoneId: productId,
    })
    assert.equal(result.success, address.trim().length === 5)
    if (result.success) assert.equal(result.data.customer.address, '12345')
  }
})

test('pickup note is optional, delivery requires a full address', () => {
  for (const address of [undefined, '', '   ', 'A', 'a'.repeat(500), 'a'.repeat(501)]) {
    const customer = { ...base.customer, address }
    assert.equal(
      multiBookingRequestSchema.safeParse({ ...base, customer }).success,
      (address?.length ?? 0) <= 500,
    )
    assert.equal(
      multiBookingRequestSchema.safeParse({
        ...base,
        customer,
        fulfillment: 'delivery',
        deliveryZoneId: productId,
      }).success,
      address?.length === 500,
    )
  }
})
