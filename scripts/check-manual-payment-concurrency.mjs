// Run with node scripts/check-manual-payment-concurrency.mjs after applying the migrations.
// Only the two disposable local Supabase projects are accepted. No reset or network DB URL.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import console from 'node:console'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'

const container = process.env.AIR_CASH_TEST_CONTAINER ?? 'supabase_db_air-ops-local-3112a'
assert.ok(/^supabase_db_air-ops-local-3112[ab]$/.test(container), 'Use the disposable cash test DB')
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim()
const endpoint =
  (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST) ||
  docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
assert.match(
  endpoint,
  /^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/,
  'A local Docker daemon is required',
)
const project = docker(
  'inspect',
  '--format',
  '{{index .Config.Labels "com.supabase.cli.project"}}',
  container,
)
assert.equal(container, `supabase_db_${project}`, 'Supabase project label mismatch')

const customer = randomUUID()
const staff = randomUUID()
const ids = Array.from({ length: 4 }, () => randomUUID())
const orderList = ids.map((id) => `'${id}'`).join(',')
const session = `cash-${customer}`
const asStaff = `set local role authenticated; set local request.jwt.claim.sub = '${staff}';`

function connection(name) {
  const child = spawn(
    'docker',
    [
      'exec',
      '-i',
      '-e',
      `PGAPPNAME=${session}-${name}`,
      container,
      'psql',
      '-XAtq',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-v',
      'VERBOSITY=verbose',
    ],
    { windowsHide: true, timeout: 30000 },
  )
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (data) => {
    stdout += data
  })
  child.stderr.on('data', (data) => {
    stderr += data
  })
  const result = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, out: stdout.trim(), err: stderr.trim() }))
  })
  child.stdin.write(
    "set statement_timeout = '15s'; set idle_in_transaction_session_timeout = '15s';\n",
  )
  return { child, result }
}

function success({ code, out, err }) {
  assert.equal(code, 0, err)
  return out
}

async function sql(query) {
  const { child, result } = connection('observer')
  child.stdin.end(query)
  return success(await result)
}

async function waitFor(client, condition, message) {
  const deadline = Date.now() + 8000
  do {
    if (client.child.exitCode !== null) {
      const { out, err } = await client.result
      throw new Error(`${message}: ${err || out}`)
    }
    if ((await sql(`select exists (${condition});`)) === 't') return
    await delay(50)
  } while (Date.now() < deadline)
  throw new Error(message)
}

// Hold the first successful RPC uncommitted until PostgreSQL confirms the second
// session is blocked by it. No sleep duration decides the order of the writers.
async function race(firstQuery, secondQuery) {
  const first = connection('first')
  let second
  try {
    first.child.stdin.write(`begin; ${firstQuery}\n`)
    await waitFor(
      first,
      `select 1 from pg_stat_activity
      where application_name = '${session}-first' and state = 'idle in transaction'
        and query like 'select public.%'`,
      'First payment failed to reach the commit barrier',
    )
    second = connection('second')
    second.child.stdin.end(`begin; ${secondQuery} commit;`)
    await waitFor(
      second,
      `select 1 from pg_stat_activity a, pg_stat_activity b
      where a.application_name = '${session}-first' and b.application_name = '${session}-second'
        and a.pid = any(pg_blocking_pids(b.pid))`,
      'Second payment did not wait for the first writer',
    )
    first.child.stdin.end('commit;\n')
    return [success(await first.result), await second.result]
  } finally {
    if (!first.child.stdin.writableEnded) first.child.stdin.end('rollback;\n')
    await Promise.allSettled([first.result, second?.result])
  }
}

const summary = (id) =>
  sql(`begin; ${asStaff}
  select row_to_json(s) from public.order_financial_summary(array['${id}'::uuid]) s; commit;`).then(
    JSON.parse,
  )
const cash = (summary, key = randomUUID()) => {
  assert.match(summary.payment_revision, /^[a-f0-9]{32}$/)
  assert.ok(ids.includes(summary.order_id))
  return `${asStaff} select public.record_manual_payment('${summary.order_id}', 'full',
    '${key}', '${summary.payment_revision}');`
}
const bank = (id) => `set local role service_role; select public.apply_sepay_payment(
  'race-${id}', 10000, 'AIR-261231-${id.slice(0, 8).toUpperCase()}', '{}')->>'status';`
function stale(result) {
  assert.notEqual(result.code, 0)
  assert.match(result.err, /40001: Payment details changed/)
}

async function checkLedger(id, collected, expectedCash, expectedBank, overpaid = 0) {
  const data = await summary(id)
  assert.equal(data.collected_vnd, collected)
  assert.equal(data.total_due_vnd, Math.max(130000 - collected, 0))
  assert.equal(data.overpaid_vnd, overpaid)
  const counts = await sql(`select count(*) filter (where p.provider = 'manual'),
    count(*) filter (where p.provider = 'sepay'), count(r.payment_id)
    from public.payments p left join public.manual_payment_receipts r on p.id = r.payment_id
    where p.order_id = '${id}';`)
  assert.equal(counts, `${expectedCash}|${expectedBank}|${expectedCash}`)
}

let created = false
try {
  await sql(`begin;
    insert into auth.users(id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ${[customer, staff]
      .map(
        (id) => `('${id}', 'authenticated', 'authenticated', '${id}@example.invalid',
      '{}', '{}', now(), now())`,
      )
      .join(',')};
    update public.profiles set role = 'staff' where id = '${staff}';
    insert into public.orders(id, code, user_id, fulfillment, customer_name, customer_phone,
      delivery_address, subtotal_vnd, deposit_vnd, idempotency_key, request_hash)
    values ${ids
      .map(
        (id) => `('${id}', 'AIR-261231-${id.slice(0, 8).toUpperCase()}', '${customer}',
      'pickup', 'Cash race', '0912345678', 'Pickup', 100000, 30000, gen_random_uuid(), '${id}')`,
      )
      .join(',')};
    commit;`)
  created = true

  const request = cash(await summary(ids[0]))
  const [receipt, retry] = await race(request, request)
  assert.equal(success(retry), receipt)
  await checkLedger(ids[0], 130000, 1, 0)
  console.log('PASS concurrent retry returned the original payment id')

  const shared = await summary(ids[1])
  const [, competing] = await race(cash(shared), cash(shared))
  stale(competing)
  await checkLedger(ids[1], 130000, 1, 0)
  console.log('PASS concurrent cash with a different key failed as stale')

  const [applied, staleCash] = await race(bank(ids[2]), cash(await summary(ids[2])))
  assert.equal(applied, 'applied')
  stale(staleCash)
  await checkLedger(ids[2], 10000, 0, 1)
  await sql(`begin; ${cash(await summary(ids[2]))} commit;`)
  await checkLedger(ids[2], 130000, 1, 1)
  console.log('PASS SePay first invalidated cash and refresh collected only the balance')

  const [, lateBank] = await race(cash(await summary(ids[3])), bank(ids[3]))
  assert.equal(success(lateBank), 'applied')
  assert.equal(await sql(`begin; ${bank(ids[3])} commit;`), 'duplicate')
  await checkLedger(ids[3], 140000, 1, 1, 10000)
  console.log('PASS cash first preserved the later bank transfer and exposed the surplus once')
} finally {
  if (created) {
    await sql(`begin;
      delete from public.payment_webhook_events where order_id in (${orderList});
      delete from public.payments where order_id in (${orderList});
      delete from public.order_events where order_id in (${orderList});
      delete from public.orders where id in (${orderList}) and user_id = '${customer}';
      delete from auth.users where id in ('${customer}', '${staff}');
      commit;`)
  }
}
