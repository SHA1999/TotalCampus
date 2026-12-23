import arrival from '../../assets/art/arrival.svg'
import attendance from '../../assets/art/attendance.svg'
import bus from '../../assets/art/bus.svg'
import fees from '../../assets/art/fees.svg'
import homework from '../../assets/art/homework.svg'
import leave from '../../assets/art/leave.svg'
import lessons from '../../assets/art/lessons.svg'
import messages from '../../assets/art/messages.svg'
import notices from '../../assets/art/notices.svg'
import quiz from '../../assets/art/quiz.svg'
import results from '../../assets/art/results.svg'
import timetable from '../../assets/art/timetable.svg'

export { default as mark } from '../../assets/art/mark.svg'
export { default as school } from '../../assets/art/school.svg'
export { default as student } from '../../assets/art/student.svg'
export { default as wave } from '../../assets/art/student-wave.svg'

export const icons = {
  arrival,
  attendance,
  bus,
  fees,
  homework,
  leave,
  lessons,
  messages,
  notices,
  quiz,
  results,
  timetable,
}
export type IconName = keyof typeof icons
