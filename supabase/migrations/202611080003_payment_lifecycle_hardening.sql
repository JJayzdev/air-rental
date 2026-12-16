-- Củng cố vòng đời thanh toán và hoàn cọc (B3, B4, B5 trong docs/ai/LOGIC-REVIEW.md):
--   * B3: create_deposit_refund_on_completion chỉ hoàn phần dư sau khi trừ tiền thuê
--         (least(deposit_vnd, greatest(paid - total_vnd, 0))), tránh hoàn đủ cọc khi khách chưa
--         trả tiền thuê.
--   * B4: apply_sepay_payment trả {status: 'ignored'} thay vì raise exception cho trường hợp
--         reference > 120 ký tự hoặc số tiền > 10^12 để webhook trả HTTP 200 (không retry vô hạn).
--   * B5: khi đơn pending còn hạn nhận đủ cọc (deposit_paid / paid), tự gia hạn expires_at tối
--         thiểu +24 giờ để khách không bị mất lịch nếu đặt ngoài giờ làm việc.

create or replace function public.create_deposit_refund_on_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_paid bigint;
  v_refund bigint;
begin
  if new.state = 'completed' and old.state is distinct from 'completed'
      and new.payment_state in ('deposit_paid', 'paid') then
    select coalesce(sum(p.amount_vnd) filter (where p.direction = 'in' and p.status = 'succeeded'), 0)
      into v_paid
    from public.payments p where p.order_id = new.id;
    -- Chỉ hoàn phần tiền còn dư sau khi đã khấu trừ tiền thuê (total_vnd), tối đa bằng tiền cọc.
    v_refund := least(new.deposit_vnd, greatest(v_paid - new.total_vnd, 0));
    if v_refund > 0 then
      insert into public.payments(order_id, provider, direction, kind, amount_vnd, status)
        values (new.id, 'manual', 'out', 'deposit_refund', v_refund, 'pending');
      new.payment_state := 'refund_pending';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.create_deposit_refund_on_completion() from public, anon, authenticated;

-- Bản mới của apply_sepay_payment (kế thừa 202611080001_cancellation_refunds.sql):
--   * Trả ignored thay vì lỗi 500 cho external_id quá dài hoặc số tiền vượt ngưỡng.
--   * Gia hạn expires_at thêm 24 giờ cho đơn pending còn hạn khi đạt deposit_paid hoặc paid.
create or replace function public.apply_sepay_payment(
  p_external_id text,
  p_amount_vnd bigint,
  p_content text,
  p_payload jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_event_id bigint;
  v_event public.payment_webhook_events%rowtype;
  v_order public.orders%rowtype;
  v_payment_id uuid;
  v_paid bigint;
  v_balance bigint;
  v_code text;
  v_next public.payment_state;
  v_next_expires timestamptz;
begin
  p_external_id := btrim(coalesce(p_external_id, ''));
  if p_external_id = '' then
    raise exception 'Invalid payment reference';
  end if;
  if length(p_external_id) > 120 then
    return jsonb_build_object('status', 'ignored', 'reason', 'reference-too-long');
  end if;
  if p_amount_vnd is null or p_amount_vnd <= 0 then
    raise exception 'Invalid payment amount';
  end if;
  if p_amount_vnd > 1000000000000 then
    return jsonb_build_object('status', 'ignored', 'reason', 'amount-out-of-range');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid payment payload';
  end if;

  insert into public.payment_webhook_events(provider, external_id, payload, outcome)
    values ('sepay', p_external_id, p_payload, 'ignored')
    on conflict (provider, external_id) do nothing
    returning id into v_event_id;

  if v_event_id is null then
    select * into v_event from public.payment_webhook_events e
    where e.provider = 'sepay' and e.external_id = p_external_id;
    return jsonb_build_object(
      'status', 'duplicate',
      'outcome', v_event.outcome,
      'orderId', v_event.order_id,
      'paymentId', v_event.payment_id
    );
  end if;

  v_code := substring(upper(coalesce(p_content, '')) from 'AIR-[0-9]{6}-[A-F0-9]{8}');
  if v_code is null then
    return jsonb_build_object('status', 'ignored', 'reason', 'order-code-not-found');
  end if;

  select * into v_order from public.orders o where o.code = v_code for update;
  if not found then
    return jsonb_build_object('status', 'ignored', 'reason', 'order-not-found', 'orderCode', v_code);
  end if;

  insert into public.payments(order_id, provider, external_id, direction, kind,
      amount_vnd, transfer_content, payload)
    values (v_order.id, 'sepay', p_external_id, 'in', 'payment',
      p_amount_vnd, left(coalesce(p_content, ''), 1000), p_payload)
    returning id into v_payment_id;

  v_next_expires := v_order.expires_at;
  if v_order.state in ('cancelled', 'expired') then
    v_balance := public.order_refundable_balance(v_order.id);
    if v_balance > 0 then
      insert into public.payments(order_id, provider, direction, kind, amount_vnd, status)
        values (v_order.id, 'manual', 'out', 'cancellation_refund', v_balance, 'pending');
    end if;
    v_next := 'refund_pending';
  else
    select coalesce(sum(p.amount_vnd) filter (where p.direction = 'in' and p.status = 'succeeded'), 0)
      into v_paid
    from public.payments p where p.order_id = v_order.id;

    if v_paid >= v_order.deposit_vnd + v_order.total_vnd then
      v_next := 'paid';
    elsif v_paid >= v_order.deposit_vnd then
      v_next := 'deposit_paid';
    else
      v_next := 'unpaid';
    end if;
    -- Không mở lại hoàn tiền đã bắt đầu hoặc hoàn tất.
    if v_order.payment_state in ('refund_pending', 'refunded') then
      v_next := v_order.payment_state;
    end if;
    -- B5: Đơn pending còn hạn đã nhận đủ cọc được gia hạn giữ máy thêm 24 giờ cho nhân viên duyệt.
    if v_order.state = 'pending' and v_order.expires_at > now()
        and v_next in ('deposit_paid', 'paid') then
      v_next_expires := greatest(v_order.expires_at, now() + interval '24 hours');
    end if;
  end if;

  update public.orders
    set payment_state = v_next,
        expires_at = v_next_expires
  where id = v_order.id;

  update public.payment_webhook_events
    set outcome = 'applied', order_id = v_order.id, payment_id = v_payment_id
  where id = v_event_id;

  return jsonb_build_object(
    'status', 'applied',
    'orderId', v_order.id,
    'orderCode', v_order.code,
    'paymentId', v_payment_id,
    'paymentState', v_next
  );
end;
$$;

revoke all on function public.apply_sepay_payment(text, bigint, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_sepay_payment(text, bigint, text, jsonb) to service_role;
