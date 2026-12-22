/**
 * Every read and write against Forge SQL. Rows are translated to and from the core's types here,
 * so nothing above this file knows about columns. Dates are stored as DATE and come back as
 * `YYYY-MM-DD` strings; amounts come back as strings because Forge SQL encodes DECIMAL as text.
 */
import { sql } from '@forge/sql';
import { ensureSchema } from './schema';
import type { Customer, CustomerPromise, Forecast, PromiseStatus } from '../core/types';

interface PromiseRow {
  id: string;
  customer_id: string;
  work_item_key: string;
  wording: string;
  promised_date: string;
  value_amount: string | number | null;
  currency: string;
  value_type: string;
  strength: string;
  owner_account_id: string;
  evidence_url: string | null;
  renegotiated_from: string | null;
  delivered_at: string | null;
  withdrawn_at: string | null;
  withdrawn_reason: string | null;
  status: string | null;
  notified_status: string | null;
  created_at: string;
  simulated: number;
}

interface ForecastRow {
  work_item_key: string;
  summary: string;
  forecast_date: string | null;
  confidence: string;
  delivered: number;
  delivered_at: string | null;
  open_work_items: number;
  payload: string;
  computed_at: string;
}

/** Forge SQL returns DATE as `YYYY-MM-DD`, but a DATETIME round trip can carry a time; keep the day. */
const day = (value: string | null): string | undefined => (value ? String(value).slice(0, 10) : undefined);
const num = (value: string | number | null): number | undefined =>
  value === null || value === undefined || value === '' ? undefined : Number(value);

export interface StoredPromise extends CustomerPromise {
  /** The status the app last told the owner about, so it comments once per change. */
  notifiedStatus?: PromiseStatus;
  /** The status stored at the last recheck; the panel and the page recompute it anyway. */
  storedStatus?: PromiseStatus;
}

function toPromise(row: PromiseRow): StoredPromise {
  const promise: StoredPromise = {
    id: row.id,
    customerId: row.customer_id,
    workItemKey: row.work_item_key,
    wording: row.wording,
    promisedDate: day(row.promised_date) as string,
    currency: row.currency,
    valueType: row.value_type as CustomerPromise['valueType'],
    strength: row.strength as CustomerPromise['strength'],
    ownerAccountId: row.owner_account_id,
    simulated: row.simulated === 1,
  };
  const amount = num(row.value_amount);
  if (amount !== undefined) promise.valueAmount = amount;
  if (row.evidence_url) promise.evidenceUrl = row.evidence_url;
  if (row.renegotiated_from) promise.renegotiatedFrom = day(row.renegotiated_from) as string;
  if (row.delivered_at) promise.deliveredAt = day(row.delivered_at) as string;
  if (row.withdrawn_at) {
    promise.withdrawn = {
      at: day(row.withdrawn_at) as string,
      reason: (row.withdrawn_reason ?? 'NOT_NEEDED') as 'CANT_DELIVER' | 'NOT_NEEDED',
    };
  }
  if (row.created_at) promise.createdAt = String(row.created_at);
  if (row.notified_status) promise.notifiedStatus = row.notified_status as PromiseStatus;
  if (row.status) promise.storedStatus = row.status as PromiseStatus;
  return promise;
}

const PROMISE_COLUMNS =
  'id, customer_id, work_item_key, wording, promised_date, value_amount, currency, value_type, strength, ' +
  'owner_account_id, evidence_url, renegotiated_from, delivered_at, withdrawn_at, withdrawn_reason, status, ' +
  'notified_status, created_at, simulated';

export async function listPromises(): Promise<StoredPromise[]> {
  await ensureSchema();
  const result = await sql.prepare<PromiseRow>(`SELECT ${PROMISE_COLUMNS} FROM pk_promises`).execute();
  return result.rows.map(toPromise);
}

export async function promisesForWorkItem(workItemKey: string): Promise<StoredPromise[]> {
  await ensureSchema();
  const result = await sql
    .prepare<PromiseRow>(`SELECT ${PROMISE_COLUMNS} FROM pk_promises WHERE work_item_key = ?`)
    .bindParams(workItemKey)
    .execute();
  return result.rows.map(toPromise);
}

export async function getPromise(id: string): Promise<StoredPromise | undefined> {
  await ensureSchema();
  const result = await sql
    .prepare<PromiseRow>(`SELECT ${PROMISE_COLUMNS} FROM pk_promises WHERE id = ?`)
    .bindParams(id)
    .execute();
  const row = result.rows[0];
  return row ? toPromise(row) : undefined;
}

const INSERT_PROMISE = `INSERT INTO pk_promises
  (id, customer_id, work_item_key, wording, promised_date, value_amount, currency, value_type, strength,
   owner_account_id, evidence_url, renegotiated_from, delivered_at, withdrawn_at, withdrawn_reason,
   status, notified_status, created_at, simulated)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON DUPLICATE KEY UPDATE
    customer_id = VALUES(customer_id), work_item_key = VALUES(work_item_key), wording = VALUES(wording),
    promised_date = VALUES(promised_date), value_amount = VALUES(value_amount), currency = VALUES(currency),
    value_type = VALUES(value_type), strength = VALUES(strength), owner_account_id = VALUES(owner_account_id),
    evidence_url = VALUES(evidence_url), renegotiated_from = VALUES(renegotiated_from),
    delivered_at = VALUES(delivered_at), withdrawn_at = VALUES(withdrawn_at),
    withdrawn_reason = VALUES(withdrawn_reason), simulated = VALUES(simulated)`;

export async function savePromise(promise: CustomerPromise): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(INSERT_PROMISE)
    .bindParams(
      promise.id,
      promise.customerId,
      promise.workItemKey,
      promise.wording,
      promise.promisedDate,
      promise.valueAmount ?? null,
      promise.currency ?? 'USD',
      promise.valueType,
      promise.strength,
      promise.ownerAccountId,
      promise.evidenceUrl ?? null,
      promise.renegotiatedFrom ?? null,
      promise.deliveredAt ?? null,
      promise.withdrawn?.at ?? null,
      promise.withdrawn?.reason ?? null,
      null,
      null,
      promise.createdAt ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
      promise.simulated ? 1 : 0,
    )
    .execute();
}

export async function updatePromiseDates(
  id: string,
  fields: { promisedDate?: string; renegotiatedFrom?: string; deliveredAt?: string },
): Promise<void> {
  await ensureSchema();
  if (fields.promisedDate !== undefined) {
    await sql
      .prepare('UPDATE pk_promises SET promised_date = ?, renegotiated_from = ? WHERE id = ?')
      .bindParams(fields.promisedDate, fields.renegotiatedFrom ?? null, id)
      .execute();
  }
  if (fields.deliveredAt !== undefined) {
    await sql.prepare('UPDATE pk_promises SET delivered_at = ? WHERE id = ?').bindParams(fields.deliveredAt, id).execute();
  }
}

export async function setPromiseStatus(id: string, status: PromiseStatus, notified?: PromiseStatus): Promise<void> {
  await ensureSchema();
  if (notified === undefined) {
    await sql.prepare('UPDATE pk_promises SET status = ? WHERE id = ?').bindParams(status, id).execute();
  } else {
    await sql
      .prepare('UPDATE pk_promises SET status = ?, notified_status = ? WHERE id = ?')
      .bindParams(status, notified, id)
      .execute();
  }
}

export async function withdrawPromise(id: string, at: string, reason: 'CANT_DELIVER' | 'NOT_NEEDED'): Promise<void> {
  await ensureSchema();
  await sql
    .prepare('UPDATE pk_promises SET withdrawn_at = ?, withdrawn_reason = ? WHERE id = ?')
    .bindParams(at, reason, id)
    .execute();
}

export async function deletePromise(id: string): Promise<void> {
  await ensureSchema();
  await sql.prepare('DELETE FROM pk_promises WHERE id = ?').bindParams(id).execute();
}

export async function listCustomers(): Promise<Customer[]> {
  await ensureSchema();
  const result = await sql
    .prepare<{ id: string; name: string; renewal_date: string | null; simulated: number }>(
      'SELECT id, name, renewal_date, simulated FROM pk_customers ORDER BY name',
    )
    .execute();
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    ...(row.renewal_date ? { renewalDate: day(row.renewal_date) as string } : {}),
  }));
}

export async function saveCustomer(customer: Customer, simulated = false): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      `INSERT INTO pk_customers (id, name, renewal_date, simulated) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), renewal_date = VALUES(renewal_date), simulated = VALUES(simulated)`,
    )
    .bindParams(customer.id, customer.name, customer.renewalDate ?? null, simulated ? 1 : 0)
    .execute();
}

export async function saveForecast(forecast: Forecast, summary: string): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      `INSERT INTO pk_forecasts
         (work_item_key, summary, forecast_date, confidence, delivered, delivered_at, open_work_items, payload, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         summary = VALUES(summary), forecast_date = VALUES(forecast_date), confidence = VALUES(confidence),
         delivered = VALUES(delivered), delivered_at = VALUES(delivered_at),
         open_work_items = VALUES(open_work_items), payload = VALUES(payload), computed_at = VALUES(computed_at)`,
    )
    .bindParams(
      forecast.key,
      summary.slice(0, 500),
      forecast.date ?? null,
      forecast.confidence,
      forecast.delivered ? 1 : 0,
      forecast.deliveredAt ?? null,
      forecast.openWorkItems,
      JSON.stringify(forecast),
      new Date().toISOString().slice(0, 19).replace('T', ' '),
    )
    .execute();
}

export interface StoredForecast {
  forecast: Forecast;
  summary: string;
  computedAt: string;
}

export async function listForecasts(): Promise<Map<string, StoredForecast>> {
  await ensureSchema();
  const result = await sql
    .prepare<ForecastRow>('SELECT work_item_key, summary, payload, computed_at FROM pk_forecasts')
    .execute();
  const out = new Map<string, StoredForecast>();
  for (const row of result.rows) {
    try {
      out.set(row.work_item_key, {
        forecast: JSON.parse(row.payload) as Forecast,
        summary: row.summary,
        computedAt: String(row.computed_at),
      });
    } catch {
      // A row we cannot parse is treated as missing; the next recheck replaces it.
    }
  }
  return out;
}

export async function deleteForecasts(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await ensureSchema();
  const placeholders = keys.map(() => '?').join(', ');
  await sql.prepare(`DELETE FROM pk_forecasts WHERE work_item_key IN (${placeholders})`).bindParams(...keys).execute();
}

export async function logEvent(event: {
  kind: string;
  promiseId?: string;
  workItemKey?: string;
  commentId?: string;
  detail?: string;
}): Promise<void> {
  await ensureSchema();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await sql
    .prepare(
      'INSERT INTO pk_events (id, at, kind, promise_id, work_item_key, comment_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bindParams(
      id,
      new Date().toISOString().slice(0, 19).replace('T', ' '),
      event.kind,
      event.promiseId ?? null,
      event.workItemKey ?? null,
      event.commentId ?? null,
      (event.detail ?? '').slice(0, 1000),
    )
    .execute();
}

export interface EventRow {
  id: string;
  at: string;
  kind: string;
  promise_id: string | null;
  work_item_key: string | null;
  comment_id: string | null;
  detail: string | null;
}

export async function listEvents(kind?: string, limit = 50): Promise<EventRow[]> {
  await ensureSchema();
  // Forge SQL cannot bind LIMIT ("Incorrect arguments to LIMIT"), so the number is clamped to a
  // whole number here and written into the statement. It never comes from user input.
  const rows = Math.max(1, Math.min(500, Math.trunc(limit)));
  const columns = 'id, at, kind, promise_id, work_item_key, comment_id, detail';
  const statement = kind
    ? sql
        .prepare<EventRow>(`SELECT ${columns} FROM pk_events WHERE kind = ? ORDER BY at DESC LIMIT ${rows}`)
        .bindParams(kind)
    : sql.prepare<EventRow>(`SELECT ${columns} FROM pk_events ORDER BY at DESC LIMIT ${rows}`);
  const result = await statement.execute();
  return result.rows;
}

/**
 * Claims the right to post one owner comment. Returns true only for the caller whose INSERT won the
 * primary key, so two invocations that notice the same change at the same moment cannot both
 * comment. See `src/core/notify.ts` for why this is a claim and not a flag.
 *
 * A duplicate key is the expected answer, not an error, so it is the one failure this swallows -
 * and only after checking it really is a duplicate.
 */
export async function claimNotification(key: string): Promise<boolean> {
  await ensureSchema();
  try {
    await sql
      .prepare('INSERT INTO pk_notifications (k, at) VALUES (?, ?)')
      .bindParams(key.slice(0, 160), new Date().toISOString().slice(0, 19).replace('T', ' '))
      .execute();
    return true;
  } catch (error) {
    const detail = JSON.stringify(error ?? '');
    if (detail.includes('ER_DUP_ENTRY') || detail.includes('Duplicate entry')) return false;
    throw error;
  }
}

/** Hands a claim back after the comment failed to post, so a retry can take it. */
export async function releaseNotification(key: string): Promise<void> {
  await ensureSchema();
  await sql.prepare('DELETE FROM pk_notifications WHERE k = ?').bindParams(key.slice(0, 160)).execute();
}

export async function getState<T>(key: string): Promise<T | undefined> {
  await ensureSchema();
  const result = await sql.prepare<{ v: string | null }>('SELECT v FROM pk_state WHERE k = ?').bindParams(key).execute();
  const row = result.rows[0];
  if (!row?.v) return undefined;
  try {
    return JSON.parse(row.v) as T;
  } catch {
    return undefined;
  }
}

export async function setState(key: string, value: unknown): Promise<void> {
  await ensureSchema();
  await sql
    .prepare(
      `INSERT INTO pk_state (k, v, updated_at) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = VALUES(updated_at)`,
    )
    .bindParams(key, JSON.stringify(value), new Date().toISOString().slice(0, 19).replace('T', ' '))
    .execute();
}

export async function clearState(key: string): Promise<void> {
  await ensureSchema();
  await sql.prepare('DELETE FROM pk_state WHERE k = ?').bindParams(key).execute();
}

/** Removes everything the demo workspace put in the database, leaving a judge's own promises alone. */
export async function deleteSimulatedRows(): Promise<{ promises: number; customers: number }> {
  await ensureSchema();
  const promises = await sql.executeRaw('DELETE FROM pk_promises WHERE simulated = 1');
  const customers = await sql.executeRaw('DELETE FROM pk_customers WHERE simulated = 1');
  await sql.executeRaw('DELETE FROM pk_events');
  // The demo workspace reuses the same promise ids every time it is loaded ("P1", "P2", ...), so a
  // claim left over from the last Simulate slip would silence the next one. Reset clears them, and
  // that is what makes Reset, Load demo workspace, Simulate slip give one comment every time.
  await sql.executeRaw('DELETE FROM pk_notifications');
  return {
    promises: (promises.rows as unknown as { affectedRows?: number }).affectedRows ?? 0,
    customers: (customers.rows as unknown as { affectedRows?: number }).affectedRows ?? 0,
  };
}

/** Counts for the Get started page, so a judge can see the app has storage before seeding. */
export async function storageCounts(): Promise<{ promises: number; customers: number; forecasts: number }> {
  await ensureSchema();
  const read = async (table: string): Promise<number> => {
    const result = await sql.prepare<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).execute();
    return Number(result.rows[0]?.n ?? 0);
  };
  return {
    promises: await read('pk_promises'),
    customers: await read('pk_customers'),
    forecasts: await read('pk_forecasts'),
  };
}
