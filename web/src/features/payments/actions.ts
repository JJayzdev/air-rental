'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getVerifiedAppRole } from '@/lib/supabase/auth'

/**
 * Staff confirms that the deposit has actually been returned to the customer. The transfer itself
 * happens outside the app; this only settles the ledger row the completion trigger created.
 */
export async function completeDepositRefund(formData: FormData): Promise<never> {
  const paymentId = z.string().uuid().safeParse(formData.get('paymentId'))
  if (!paymentId.success) redirect('/quan-ly-don?refund=invalid')
  const { supabase, user, role } = await getVerifiedAppRole().catch(() => ({
    supabase: null,
    user: null,
    role: null,
  }))
  if (!user || !supabase || (role !== 'staff' && role !== 'admin'))
    redirect('/dang-nhap?next=%2Fquan-ly-don')
  const { error } = await supabase.rpc('complete_deposit_refund', {
    p_payment_id: paymentId.data,
  })
  revalidatePath('/quan-ly-don')
  revalidatePath('/don-thue')
  if (error) redirect('/quan-ly-don?refund=failed')
  redirect('/quan-ly-don?refund=paid')
}

/** Records a cash receipt; the database computes the amount from the current order ledger. */
export async function recordManualPayment(formData: FormData): Promise<never> {
  const orderId = z.string().uuid().safeParse(formData.get('orderId'))
  const mode = z.enum(['deposit', 'full']).safeParse(formData.get('mode'))
  const idempotencyKey = z.string().uuid().safeParse(formData.get('idempotencyKey'))
  const paymentRevision = z.string().min(1).max(200).safeParse(formData.get('paymentRevision'))
  if (!orderId.success || !mode.success || !idempotencyKey.success || !paymentRevision.success)
    redirect('/quan-ly-don?cash=invalid')
  const { supabase, user, role } = await getVerifiedAppRole().catch(() => ({
    supabase: null,
    user: null,
    role: null,
  }))
  if (!user || !supabase || (role !== 'staff' && role !== 'admin'))
    redirect('/dang-nhap?next=%2Fquan-ly-don')
  const { error } = await supabase.rpc('record_manual_payment', {
    p_order_id: orderId.data,
    p_mode: mode.data,
    p_idempotency_key: idempotencyKey.data,
    p_payment_revision: paymentRevision.data,
  })
  revalidatePath('/quan-ly-don')
  revalidatePath(`/don-thue/${orderId.data}`)
  if (error?.code === '40001') redirect('/quan-ly-don?cash=stale')
  if (error) redirect('/quan-ly-don?cash=failed')
  redirect('/quan-ly-don?cash=received')
}
