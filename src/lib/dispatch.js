'use strict';

function dayBoundary(date, timezone) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const noon = Date.parse(date + 'T12:00:00Z');
  let low = noon - 36 * 3600000;
  let high = noon + 24 * 3600000;
  // A local calendar date can start at a different UTC offset on either side of a DST change.
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (format.format(middle) < date) low = middle;
    else high = middle;
  }
  return new Date(high).toISOString();
}

async function cashReport(db, date, timezone) {
  const next = new Date(Date.parse(date + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const first = dayBoundary(date, timezone);
  const last = dayBoundary(next, timezone);
  const drivers = await db.all(`WITH cash AS (
    SELECT driver_id, SUM(cents) AS collected_to_date,
      SUM(CASE WHEN recorded_at >= ? THEN cents ELSE 0 END) AS collected
    FROM dispatch_cash_activity WHERE recorded_at < ? GROUP BY driver_id
  ), handovers AS (
    SELECT driver_id, SUM(cents) AS handed_to_date,
      SUM(CASE WHEN date = ? THEN cents ELSE 0 END) AS handed
    FROM cash_handovers WHERE date <= ? GROUP BY driver_id
  ), driver_ids AS (
    SELECT id AS driver_id FROM drivers WHERE active = 1
    UNION SELECT driver_id FROM cash WHERE driver_id IS NOT NULL
    UNION SELECT driver_id FROM handovers
  )
  SELECT driver_ids.driver_id, drivers.name, COALESCE(cash.collected, 0) AS collected_cents,
    COALESCE(handovers.handed, 0) AS handed_cents,
    COALESCE(cash.collected_to_date, 0) - COALESCE(handovers.handed_to_date, 0) AS balance_cents
  FROM driver_ids LEFT JOIN drivers ON drivers.id = driver_ids.driver_id
  LEFT JOIN cash USING (driver_id) LEFT JOIN handovers USING (driver_id)
  ORDER BY drivers.name, driver_ids.driver_id`, first, last, date, date);
  const handovers = await db.all(`SELECT h.*, d.name FROM cash_handovers h LEFT JOIN drivers d ON d.id = h.driver_id
    WHERE h.date = ? ORDER BY h.received_at DESC, h.id`, date);
  return { date, drivers, handovers };
}

function insertHandover(db, { id, driverId, cents, receivedBy, date, now }) {
  return db.run(`INSERT OR IGNORE INTO cash_handovers (id, driver_id, cents, received_by, date, received_at)
    SELECT ?, ?, ?, ?, ?, ?
    WHERE ? <=
      COALESCE((SELECT SUM(cents) FROM dispatch_cash_activity WHERE driver_id = ?), 0) -
      COALESCE((SELECT SUM(cents) FROM cash_handovers WHERE driver_id = ?), 0)`,
    id, driverId, cents, receivedBy, date, now, cents, driverId, driverId);
}

module.exports = { cashReport, insertHandover };
