import { zLessonAnswer, type Lesson } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'

// One sample problem per grade band, with marking kept on the server.
const samples = [
  {
    title: 'Adding groups',
    text: 'Count the first group, then count on for the second group. If you have three pencils and get two more, count four, five. Now you have five pencils.',
    question: 'You have 4 books and get 3 more. How many books do you have?',
    answer: 7,
  },
  {
    title: 'A quarter of a number',
    text: 'A quarter is one of four equal parts. Divide the total by four to find the size of each part. A quarter of 12 is 3 because 12 ÷ 4 = 3.',
    question:
      'A teacher shares 28 pencils equally among 4 students. How many does each student receive?',
    answer: 7,
  },
  {
    title: 'Percentages and discounts',
    text: 'Ten percent means ten out of every hundred. To find 10% of a price, divide it by ten. A 10% discount on a ₹250 bag saves ₹25.',
    question: 'A cricket bat costs ₹800. At 10% off, how many rupees do you save?',
    answer: 80,
  },
  {
    title: 'Slope of a line',
    text: 'The slope is the change in y divided by the change in x. From (1, 3) to (3, 9) the slope is (9 − 3) ÷ (3 − 1) = 3.',
    question: 'What is the slope of the line through (2, 5) and (5, 17)?',
    answer: 4,
  },
] satisfies (Lesson & { answer: number })[]

export async function assignedLesson(tx: Tx, id: string) {
  const [row] = (
    await tx.execute(sql`SELECT a.grade,e.enquiry_id FROM campus.annual_enrolments a
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      JOIN campus.enrolments e ON (e.school_id,e.id)=(s.school_id,s.origin_enrolment_id)
      WHERE a.id=${id} AND a.active`)
  ).rows
  if (!row) return null
  const { answer, ...lesson } = samples[Math.floor((Number(row.grade) - 1) / 3)]
  return {
    lesson,
    enquiryId: String(row.enquiry_id),
    matches: (input: unknown) => zLessonAnswer.parse(input).answer === answer,
  }
}
