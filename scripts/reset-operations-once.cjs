'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { appendFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const cleared = ['stops', 'stop_history', 'stop_reschedules', 'driver_stop_actions', 'cash_alerts', 'cash_handovers'];
const preserved = ['drivers', 'warehouses', 'dispatch_settings', 'route_points'];
const ledger = 'dispatch_cash_activity';
const tallySql = 'SELECT ' + [...cleared, ...preserved, ledger].map(table =>
  `(SELECT COUNT(*) FROM ${table}) AS ${table}`
).join(', ');

function resetSql(before) {
  for (const table of cleared) assert(Number.isSafeInteger(before[table]) && before[table] >= 0);
  const sameCounts = cleared.map(table => `${table} = ${before[table]}`).join(' AND ');
  const zeroCounts = [...cleared, ledger].map(table => `${table} = 0`).join(' AND ');
  return [
    'CREATE TABLE reset_operations_check (ok INTEGER NOT NULL CHECK (ok = 1))',
    `INSERT INTO reset_operations_check SELECT CASE WHEN ${sameCounts} THEN 1 ELSE 0 END FROM (${tallySql})`,
    ...cleared.map(table => `DELETE FROM ${table}`),
    `INSERT INTO reset_operations_check SELECT CASE WHEN ${zeroCounts} THEN 1 ELSE 0 END FROM (${tallySql})`,
    'DROP TABLE reset_operations_check',
  ].join(';\n') + ';\n';
}

async function main() {
  assert.equal(process.env.GITHUB_REF, 'refs/heads/ops/reset-operations-20261215');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  const token = process.env.CLOUDFLARE_API_TOKEN;
  assert(token, 'Cloudflare authorization is unavailable');

  async function cf(path, body) {
    const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) {
      const errors = (payload.errors || []).map(error => error.code).join(',');
      throw new Error(`Cloudflare API failed (HTTP ${response.status}, codes ${errors || 'none'})`);
    }
    return payload.result;
  }

  let account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) {
    const accounts = await cf('/accounts');
    assert.equal(accounts.length, 1, 'Could not safely identify the Cloudflare account');
    account = accounts[0].id;
  }
  assert(/^[0-9a-f]{32}$/.test(account), 'Unexpected Cloudflare account format');
  const accountPath = '/accounts/' + account;
  const { subdomain } = await cf(accountPath + '/workers/subdomain');
  assert.equal(subdomain, 'aberalkhotoot');
  const settings = await cf(accountPath + '/workers/scripts/driver-routes/settings');
  const binding = settings.bindings.find(item => item.name === 'DB' && item.type === 'd1');
  const databaseId = binding?.id;
  assert(/^[0-9a-f-]{36}$/.test(databaseId), 'Could not confirm the production Worker database binding');
  const databasePath = accountPath + '/d1/database/' + databaseId;
  const database = await cf(databasePath);
  assert.equal(database.name, 'driver-routes');

  async function tally() {
    const [result] = await cf(databasePath + '/query', { sql: tallySql });
    assert(result.success && result.results.length === 1, 'Could not verify D1 row counts');
    return result.results[0];
  }
  const before = await tally();
  const { bookmark } = await cf(databasePath + '/time_travel/bookmark');
  assert(typeof bookmark === 'string' && /^[a-f0-9-]{20,100}$/i.test(bookmark), 'Cloudflare did not provide a valid recovery bookmark');
  const summary = process.env.GITHUB_STEP_SUMMARY;
  appendFileSync(summary, `## Driver Routes operational reset\n\nPre-reset D1 Time Travel bookmark: \`${bookmark}\`\n`);
  console.log('Confirmed a D1 recovery bookmark before the reset.');

  const temp = process.env.RUNNER_TEMP;
  const configPath = join(temp, 'driver-routes-reset-wrangler.json');
  const sqlPath = join(temp, 'driver-routes-reset.sql');
  writeFileSync(configPath, JSON.stringify({
    name: 'driver-routes',
    account_id: account,
    d1_databases: [{ binding: 'DB', database_name: 'driver-routes', database_id: databaseId }],
  }));
  writeFileSync(sqlPath, resetSql(before));
  execFileSync(join(process.cwd(), 'node_modules/.bin/wrangler'), [
    'd1', 'execute', 'DB', '--config', configPath, '--remote', '--file', sqlPath, '--yes',
  ], { stdio: 'inherit' });

  const after = await tally();
  for (const table of [...cleared, ledger]) assert.equal(after[table], 0, `${table} was not empty after the reset`);
  for (const table of preserved) assert.equal(after[table], before[table], `${table} row count changed during the run`);
  const result = { removedOrders: before.stops, removedCashHandovers: before.cash_handovers, ordersAfter: after.stops,
    cashEntriesAfter: after[ledger], handoversAfter: after.cash_handovers, driversPreserved: after.drivers,
    warehousesPreserved: after.warehouses };
  console.log('RESET_VERIFIED ' + JSON.stringify(result));
  appendFileSync(summary, '\nVerified result: `' + JSON.stringify(result) + '`\n');
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { resetSql, tallySql };
