import { useEffect, useRef, useState } from 'react'
import type { LearnerWorkDetail, SubmitCommand } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'

// Counts down from what the server says is left, so a wrong clock on the device does not matter.
function useCountdown(seconds: number | null) {
  const [ends] = useState(() => performance.now() + (seconds ?? 0) * 1000)
  const read = () => Math.max(0, Math.ceil((ends - performance.now()) / 1000))
  const [left, setLeft] = useState(seconds ?? 0)
  useEffect(() => {
    if (seconds === null) return
    const timer = setInterval(() => setLeft(read()), 500)
    return () => clearInterval(timer)
  }, [])
  return left
}

// The choices in a quiz. A timed quiz saves each one and hands itself in when the time is over.
export function useAnswers(
  work: LearnerWorkDetail,
  path: string,
  expired: () => void,
  // Choices made earlier on this page, for a quiz without a time limit.
  draft?: (number | null)[],
) {
  const { token } = useWorkspace()
  const [answers, setAnswers] = useState<(number | null)[]>(
    () => work.attempt?.answers ?? draft ?? work.questions.map(() => null),
  )
  const timed = work.attempt !== null
  const left = useCountdown(work.attempt?.seconds ?? null)
  const [kept, setKept] = useState(answers)
  const [retry, setRetry] = useState(0)
  const saves = useRef(Promise.resolve())
  const [saving, setSaving] = useState(false)
  const blank = answers.filter((x) => x === null).length
  // Keeps each choice on the server, in order, shortly after it is made.
  useEffect(() => {
    if (!timed || kept === answers) return
    const timer = setTimeout(() => {
      saves.current = saves.current.then(() =>
        request(path + '/answers', token, { answers }, 'POST', true).then(
          () => setKept(answers),
          () => void setTimeout(() => setRetry((x) => x + 1), 4000),
        ),
      )
    }, 600)
    return () => clearTimeout(timer)
  }, [answers, retry])
  const over = timed && left === 0
  useEffect(() => {
    if (!over || saving) return
    setSaving(true)
    const command = { body: '', link: '', answers, version: 0 } satisfies SubmitCommand
    request(path, token, command).then(expired, expired)
  }, [over])
  return { answers, setAnswers, timed, left, saved: kept === answers, blank, saving, setSaving }
}
