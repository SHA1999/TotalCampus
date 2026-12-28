import { sql, type DB } from '@campus/database'

// What waits for the worker, by school. One question for all schools, because visiting every school
// each second to find nothing costs far more. A school without work is not in the answer.
export async function schoolsWithWork(db: DB) {
  return (await db.execute(sql`SELECT * FROM campus.schools_with_work()`)).rows as {
    school: string
    messages: boolean
    phone: boolean
    trips: boolean
    roads: boolean
  }[]
}
