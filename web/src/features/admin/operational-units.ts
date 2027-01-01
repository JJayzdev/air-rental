import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, OperationalUnit } from '@/lib/supabase/database'

export async function readOperationalUnits(client: SupabaseClient<Database>, ids?: string[]) {
  const result = await client
    .rpc('unit_operational_status', { p_unit_ids: ids ?? null })
    .order('asset_tag')
  // During a staggered deployment the old schema can only report physical state.
  // Permission errors and other failures must still propagate.
  if (result.error?.code !== 'PGRST202') return result
  const query = client.from('product_units').select('id,product_id,asset_tag,state,ready_on')
  if (ids) query.in('id', ids)
  const { data, error } = await query.order('asset_tag')
  return {
    error,
    data:
      data?.map((unit): OperationalUnit => ({
        ...unit,
        operational_status: unit.state === 'available' ? 'unknown' : unit.state,
        next_booking: null,
      })) ?? null,
  }
}
