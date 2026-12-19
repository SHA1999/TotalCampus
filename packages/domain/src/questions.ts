import { bankCommand, type BankQuestion } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, Problem } from './base'
import { conflict } from './conflict'
import { classRights } from './teaching'

// Questions for later quizzes, shared by everyone who teaches the subject in that class. They carry over each year.
export async function questionBank(tx: Tx, section: string, subject: string) {
  const at = await classRights(tx, section, subject)
  if (!at.author) throw denied()
  const { rows } =
    await tx.execute(sql`SELECT id,topic,question,version FROM campus.learning_questions
    WHERE grade=${at.grade} AND subject_id=${at.subjectId} ORDER BY lower(topic),created,id`)
  return rows as unknown as BankQuestion[]
}

export async function saveQuestion(tx: Tx, input: unknown) {
  const c = bankCommand.parse(input)
  const at = await classRights(tx, c.sectionId, c.subjectId)
  if (!at.author) throw denied()
  const question = JSON.stringify(c.question)
  const [old] = (
    await tx.execute(sql`SELECT topic,question=${question}::jsonb AS same,version,
      grade=${at.grade} AND subject_id=${at.subjectId} AS here FROM campus.learning_questions WHERE id=${c.id}`)
  ).rows
  if (old && !old.here) throw new Problem(409, 'This request ID is already in use.')
  if (
    old?.same &&
    old.topic === c.topic &&
    [c.version, c.version + 1].includes(Number(old.version))
  )
    return { id: c.id }
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.learning_questions SET topic=${c.topic},question=${question}::jsonb,version=version+1
        WHERE id=${c.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.learning_questions(school_id,id,grade,subject_id,topic,question,actor)
        VALUES(campus.school_ctx(),${c.id},${at.grade},${at.subjectId},${c.topic},${question}::jsonb,campus.user_ctx())
        ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { id: c.id }
}
