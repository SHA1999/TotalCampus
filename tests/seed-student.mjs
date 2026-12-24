// Test fixture: makes an existing lead a student the way a student import does (enrolment and
// the admission charge), for checks that only need a student. Staff admit new families through
// the admission case, which tests/onboarding-checks.mjs covers; Edit lead can no longer admit.
export async function seedStudent({ db, scoped, sql }, id, school = 'maple') {
  await scoped(db, { school, user: 'automation' }, async (tx) => {
    const [e] = (
      await tx.execute(sql`SELECT grade FROM campus.enquiries WHERE id=${id} FOR UPDATE`)
    ).rows
    await tx.execute(sql`UPDATE campus.enquiries SET stage='Admitted',follow_up=NULL,version=version+1,
      updated=now() WHERE id=${id}`)
    const [s] = (
      await tx.execute(sql`INSERT INTO campus.enrolments(school_id,enquiry_id,grade)
        VALUES(campus.school_ctx(),${id},${e.grade}) RETURNING id`)
    ).rows
    await tx.execute(sql`INSERT INTO campus.invoices VALUES(campus.school_ctx(),${s.id},250000)`)
  })
}
