import { aiLessonCommand, classRange, type AiLesson } from '@campus/contracts'
import { sql } from '@campus/database'
import { requireAccess } from '../base'
import { authorUnit } from '../teaching'
import { askAi, classForAi, plainRules } from './ask'
import type { Run } from './settings'

const system = `You draft short lessons for a school in India. A teacher edits every draft before students see it.
Start with why the idea matters, in one or two sentences. Then explain it in short paragraphs, from simple to harder, with one worked example from daily life in India.
End with a line "Remember" and 3 short points, then a line "Try this" and one question to think about.
Leave an empty line between paragraphs. Write 250 to 450 words.
${plainRules}`

// Nothing is saved. The text goes into the lesson form for the teacher to edit.
export async function writeLesson(run: Run, school: string, input: unknown): Promise<AiLesson> {
  const c = aiLessonCommand.parse(input)
  return askAi(
    run,
    school,
    { id: c.id, feature: 'Lesson' },
    async (tx) => {
      await requireAccess(tx, 'teach')
      await authorUnit(tx, c.unitId)
      // A unit belongs to a subject in one class, or to a self-paced course.
      const [unit] = (
        await tx.execute(sql`SELECT u.title,u.grade,s.name AS subject,c.title AS course,c.first_grade,c.last_grade
          FROM campus.learning_units u
          LEFT JOIN campus.subjects s ON (s.school_id,s.id)=(u.school_id,u.subject_id)
          LEFT JOIN campus.learning_courses c ON (c.school_id,c.id)=(u.school_id,u.course_id)
          WHERE u.id=${c.unitId}`)
      ).rows
      const place = unit.course
        ? `${unit.course}, for ${classRange(Number(unit.first_grade), Number(unit.last_grade))}`
        : `${classForAi(Number(unit.grade))}, ${unit.subject}`
      return {
        name: 'lesson',
        schema: {
          type: 'object',
          properties: { body: { type: 'string', description: 'The whole lesson as plain text' } },
          required: ['body'],
          additionalProperties: false,
        },
        system,
        prompt: [
          `Draft a lesson for ${place}. Unit: ${unit.title}. Lesson title: ${c.title}.`,
          c.notes && `What the teacher wants: ${c.notes}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        sample: {
          body: `This is sample text, not written by AI. Connect a provider in School settings to draft “${c.title}”.\n\nA real draft explains the idea in short paragraphs, gives a worked example, and ends with three points to remember and a question to think about.`,
        },
      }
    },
    (answer) => {
      const body = (answer as Partial<AiLesson> | null)?.body
      return typeof body === 'string' && body.trim() ? { body: body.trim().slice(0, 20000) } : null
    },
  )
}
