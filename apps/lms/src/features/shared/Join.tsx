import { Video } from 'lucide-react'
import type { Lecture } from '@campus/contracts'
import { Button } from '@campus/ui'
import { Files } from './Files'
import { OutsideLink } from './LessonText'
import { minutesBetween, type Now } from './time'

const early = 15
const joinable = (x: Lecture, now: Now) =>
  !!x.join &&
  x.day === now.day &&
  !!x.starts &&
  !!x.ends &&
  now.time < x.ends &&
  minutesBetween(now.time, x.starts) <= early

// The button appears 15 minutes before an online lecture starts and goes when it ends.
export function Join({ lecture: x, now }: { lecture: Lecture; now: Now }) {
  if (!joinable(x, now)) return null
  return (
    <Button asChild>
      <a
        href={x.join}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Join ${x.subject}, period ${x.period}`}
      >
        <Video size={16} /> Join
      </a>
    </Button>
  )
}

export function LectureMedia({ lecture: x }: { lecture: Lecture }) {
  return (
    <>
      {x.recording && <OutsideLink href={x.recording} label="Watch the recording" />}
      <Files files={x.files} />
    </>
  )
}
