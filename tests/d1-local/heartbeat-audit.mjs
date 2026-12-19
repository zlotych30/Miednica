import { handleRadioListeners } from '../../src/routes/radio-listeners.mjs';

const sizes = [1, 10, 25, 50, 100];
const client = i => 'audit-listener-' + i;

// Test-only instrumentation: first() is implemented with all() for the
// unique-row and aggregate SELECTs in this handler, to expose native D1 meta.
function measure(db, metrics) {
  function record(sql, result) {
    const { rows_read, rows_written, changes } = result.meta ?? {};
    if (![rows_read, rows_written, changes].every(Number.isFinite)) {
      throw new Error('D1 did not expose native row metadata for ' + sql);
    }
    metrics.push({ sql, read: rows_read, written: rows_written, changes });
    return result;
  }
  function wrap(sql, stmt) {
    return {
      bind(...args) { return wrap(sql, stmt.bind(...args)); },
      async run() { return record(sql, await stmt.run()); },
      async first(column) {
        const row = record(sql, await stmt.all()).results[0] ?? null;
        return column === undefined || row === null ? row : row[column];
      }
    };
  }
  return { prepare(sql) { return wrap(sql, db.prepare(sql)); } };
}

export async function auditHeartbeat(env) {
  const db = env.DB;
  await db.prepare('CREATE TABLE IF NOT EXISTS radio_listeners (client_id TEXT PRIMARY KEY, last_seen INTEGER NOT NULL)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_radio_listeners_last_seen ON radio_listeners(last_seen)').run();
  const report = [];
  for (const size of sizes) {
    for (const ready of ['false', 'true', 'false']) {
      const now = Date.now();
      await db.prepare('DELETE FROM radio_listeners').run();
      await db.batch(Array.from({ length: size }, (_, i) =>
        db.prepare('INSERT INTO radio_listeners VALUES (?,?)').bind(client(i), now - 1000)));
      await db.prepare('UPDATE radio_plugin_status SET listener_count=? WHERE id=1').bind(Math.min(size, 50)).run();
      await db.prepare('UPDATE radio_listener_status SET has_listeners=1 WHERE id=1').run();
      const metrics = [];
      const request = new Request('https://example.test/api/radio/listeners', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: client(0), enabled: true })
      });
      const response = await handleRadioListeners(request, {
        ...env, DB: measure(db, metrics), RADIO_HEARTBEAT_SCHEMA_READY: ready, REALTIME_ENABLED: 'false'
      }, new URL(request.url));
      const body = await response.json();
      const updated = await db.prepare('SELECT last_seen FROM radio_listeners WHERE client_id=?').bind(client(0)).first();
      if (response.status !== 200 || body.success !== true || body.count !== size ||
          response.headers.get('Cache-Control') !== 'no-store' || updated.last_seen < now) {
        throw new Error('Heartbeat response/state mismatch: ' + JSON.stringify({size, ready, body, updated}));
      }
      const total = metrics.reduce((t, m) => ({read:t.read+m.read, written:t.written+m.written}), {read:0,written:0});
      report.push({size,ready,statements:metrics.length,...total,metrics});
    }
    const [legacy, optimized, rollback] = report.slice(-3);
    if (legacy.statements !== rollback.statements || legacy.read !== rollback.read ||
        legacy.written !== rollback.written || legacy.statements - optimized.statements !== 6) {
      throw new Error('Unexpected heartbeat comparison: ' + JSON.stringify([legacy, optimized, rollback]));
    }
  }
  console.log('D1_LOCAL_HEARTBEAT_ROUTE_AUDIT', JSON.stringify(report));
  return Response.json(report);
}
