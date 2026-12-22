/**
 * The Forge SQL schema. Every statement is idempotent, so a retry or a re-run is safe.
 *
 * The schema must be applied before any read, and `migrationRunner` may only be invoked from one
 * place in the app, so everything that touches the database calls `ensureSchema()` first. We cache
 * the in-flight promise rather than a boolean, so concurrent callers share one migration, and we
 * clear the cache on failure so a failed migration is retried instead of remembered as done.
 */
import { migrationRunner } from '@forge/sql';

const CREATE_CUSTOMERS = `CREATE TABLE IF NOT EXISTS pk_customers (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  renewal_date DATE NULL,
  simulated TINYINT NOT NULL DEFAULT 0
)`;

const CREATE_PROMISES = `CREATE TABLE IF NOT EXISTS pk_promises (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  customer_id VARCHAR(64) NOT NULL,
  work_item_key VARCHAR(64) NOT NULL,
  wording VARCHAR(500) NOT NULL,
  promised_date DATE NOT NULL,
  value_amount DECIMAL(16,2) NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'USD',
  value_type VARCHAR(16) NOT NULL,
  strength VARCHAR(16) NOT NULL,
  owner_account_id VARCHAR(128) NOT NULL,
  evidence_url VARCHAR(500) NULL,
  renegotiated_from DATE NULL,
  delivered_at DATE NULL,
  withdrawn_at DATE NULL,
  withdrawn_reason VARCHAR(16) NULL,
  status VARCHAR(16) NULL,
  notified_status VARCHAR(16) NULL,
  created_at DATETIME NOT NULL,
  simulated TINYINT NOT NULL DEFAULT 0,
  KEY pk_promises_work_item (work_item_key),
  KEY pk_promises_customer (customer_id)
)`;

const CREATE_FORECASTS = `CREATE TABLE IF NOT EXISTS pk_forecasts (
  work_item_key VARCHAR(64) NOT NULL PRIMARY KEY,
  summary VARCHAR(500) NOT NULL,
  forecast_date DATE NULL,
  confidence VARCHAR(8) NOT NULL,
  delivered TINYINT NOT NULL DEFAULT 0,
  delivered_at DATE NULL,
  open_work_items INT NOT NULL DEFAULT 0,
  payload MEDIUMTEXT NOT NULL,
  computed_at DATETIME NOT NULL
)`;

/** Every comment the app posted and every recheck, so a comment can be found again and removed. */
const CREATE_EVENTS = `CREATE TABLE IF NOT EXISTS pk_events (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  at DATETIME NOT NULL,
  kind VARCHAR(32) NOT NULL,
  promise_id VARCHAR(64) NULL,
  work_item_key VARCHAR(64) NULL,
  comment_id VARCHAR(64) NULL,
  detail VARCHAR(1000) NULL,
  KEY pk_events_kind (kind)
)`;

/**
 * One row per owner comment the app has claimed, keyed by promise and status change. The primary
 * key is the lock: whichever invocation inserts the row first is the one that posts. See
 * `src/core/notify.ts`.
 */
const CREATE_NOTIFICATIONS = `CREATE TABLE IF NOT EXISTS pk_notifications (
  k VARCHAR(160) NOT NULL PRIMARY KEY,
  at DATETIME NOT NULL
)`;

/** Small key/value rows: the seeding checkpoint, and when the app last rechecked everything. */
const CREATE_STATE = `CREATE TABLE IF NOT EXISTS pk_state (
  k VARCHAR(64) NOT NULL PRIMARY KEY,
  v MEDIUMTEXT NULL,
  updated_at DATETIME NOT NULL
)`;

const migrations = migrationRunner
  .enqueue('v001_create_customers', CREATE_CUSTOMERS)
  .enqueue('v002_create_promises', CREATE_PROMISES)
  .enqueue('v003_create_forecasts', CREATE_FORECASTS)
  .enqueue('v004_create_events', CREATE_EVENTS)
  .enqueue('v005_create_state', CREATE_STATE)
  .enqueue('v006_create_notifications', CREATE_NOTIFICATIONS);

let inFlight: Promise<void> | undefined;

async function applyMigrations(): Promise<void> {
  const applied = await migrations.run();
  console.log('Promise Keeper schema applied:', JSON.stringify(applied));
}

/** Applies the schema if it is not applied yet. Safe to call on every invocation. */
export function ensureSchema(): Promise<void> {
  if (!inFlight) {
    inFlight = applyMigrations().catch((error: unknown) => {
      // Never remember a failure: the next call must try again.
      inFlight = undefined;
      throw error;
    });
  }
  return inFlight;
}

/** For the Get started page: has the schema been applied, and what failed if it has not? */
export async function schemaStatus(): Promise<{ ok: boolean; error?: string; operations?: string[] }> {
  try {
    await ensureSchema();
    const list = await migrationRunner.list();
    return { ok: true, operations: list.map((m) => m.name) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
