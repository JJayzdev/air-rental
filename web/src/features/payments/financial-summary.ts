import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database'
import type { OrderFinancialSummary } from './financial-rules'
export { paymentGateReason } from './financial-rules'
export type { OrderFinancialSummary } from './financial-rules'

type ServerDbClient = SupabaseClient<Database>

/** Financial totals are read from the database so admin screens never infer a ledger snapshot. */
export async function getOrderFinancialSummaries(
  supabase: ServerDbClient,
  orderIds: string[],
): Promise<Map<string, OrderFinancialSummary>> {
  if (orderIds.length === 0) return new Map()
  const { data, error } = await supabase.rpc('order_financial_summary', {
    p_order_ids: orderIds,
  })
  if (error || !data) throw new Error('Không tải được tổng hợp tài chính của đơn thuê.')
  return new Map(
    data.map((row) => [
      row.order_id,
      {
        orderId: row.order_id,
        collectedVnd: Number(row.collected_vnd),
        depositDueVnd: Number(row.deposit_due_vnd),
        totalDueVnd: Number(row.total_due_vnd),
        overpaidVnd: Number(row.overpaid_vnd),
        paymentRevision: row.payment_revision,
        canCollect: row.can_collect,
      },
    ]),
  )
}
