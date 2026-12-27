import { sql, type DB } from '@campus/database'
import type { DatabaseNumbers, SchoolNumbers } from '@campus/monitoring/metrics'

// Totals of every school for the dashboards. The database gives them to the worker only.
export async function countSchools(db: DB): Promise<SchoolNumbers[]> {
  const { rows } = await db.execute(sql`SELECT school,staff_active AS "staffActive",
    families_active AS "familiesActive",last_used AS "lastUsed",messages_waiting AS "messagesWaiting",
    oldest_waiting AS "oldestWaiting",messages_failed AS "messagesFailed",steps_waiting AS "stepsWaiting",
    cases_stuck AS "casesStuck" FROM campus.school_numbers()`)
  return rows as SchoolNumbers[]
}
export async function countDatabase(db: DB): Promise<DatabaseNumbers> {
  const { rows } = await db.execute(sql`SELECT numbackends AS connections,
    current_setting('max_connections')::int AS "mostConnections",
    pg_database_size(datname)::float8 AS bytes FROM pg_stat_database WHERE datname=current_database()`)
  return rows[0] as DatabaseNumbers
}
