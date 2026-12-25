import { useRef, useState } from 'react'
import type { ScrollViewInstance } from 'react-native'
import { Check } from './glyphs'
import type { LearnerCourse, LearnerLesson, Learning } from '@campus/contracts'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { count } from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { Button, Heading, Note, Small, Txt } from './basics'
import { firstName, joined, usePhone } from './phone'
import { useData, useToken } from './store'
import {
  Card,
  Empty,
  FileList,
  Icon,
  Initial,
  List,
  Meter,
  OutsideLink,
  Pending,
  Problem,
  Row,
  Screen,
  Step,
  useAction,
} from './ui'

const progress = (x: { finished: number; lessons: number }) =>
  x.lessons ? `${x.finished} of ${count(x.lessons, 'lesson')} done` : 'No lessons yet'

export function LessonsScreen() {
  const { child, parent, go } = usePhone()
  const { data, error, reload } = useData<Learning>('learning/students/' + child.id)
  const lessons = data?.subjects.reduce((sum, x) => sum + x.lessons, 0) ?? 0
  const finished = data?.subjects.reduce((sum, x) => sum + x.finished, 0) ?? 0
  // A subject that is started comes before one that is not.
  const next = data?.subjects
    .filter((x) => x.finished < x.lessons)
    .sort((a, b) => Number(b.finished > 0) - Number(a.finished > 0))[0]
  return (
    <Screen
      title="Lessons"
      perChild
      sub={
        data
          ? `${count(data.subjects.length, 'subject')}, ${finished} of ${count(lessons, 'lesson')} done`
          : parent
            ? firstName(child.name)
            : undefined
      }
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : !data.subjects.length ? (
        <Empty icon="lessons">Subjects appear here once the class has a timetable.</Empty>
      ) : (
        <>
          {next && !parent && (
            <Card label="Carry on">
              <List>
                <Row
                  start={<Icon name="lessons" size={54} />}
                  title={next.subject}
                  sub={`Carry on, ${progress(next)}`}
                  open={() => go('subject', next.subjectId)}
                />
              </List>
            </Card>
          )}
          <Card title={parent ? 'Subjects' : 'My subjects'}>
            <List>
              {data.subjects.map((x) => (
                <Row
                  key={x.subjectId}
                  start={<Initial name={x.subject} />}
                  title={x.subject}
                  sub={joined([x.teachers.join(', '), progress(x)], ' · ')}
                  open={() => go('subject', x.subjectId)}
                >
                  {x.lessons > 0 && (
                    <Meter value={x.finished} max={x.lessons} label={progress(x)} />
                  )}
                </Row>
              ))}
            </List>
          </Card>
          {data.announcements.length > 0 && (
            <Card title="From teachers">
              <List>
                {data.announcements.slice(0, 5).map((x) => (
                  <Row
                    key={x.id}
                    start={<Initial name={x.author} />}
                    title={x.author}
                    sub={`${x.subject}, ${pretty(x.created)}`}
                  >
                    <Txt style={{ marginTop: 5 }}>{x.body}</Txt>
                  </Row>
                ))}
              </List>
            </Card>
          )}
        </>
      )}
    </Screen>
  )
}

export function SubjectScreen() {
  const { child, parent, id, toast, go } = usePhone()
  const scroller = useRef<ScrollViewInstance>(null)
  const top = () => scroller.current?.scrollTo({ y: 0, animated: true })
  const token = useToken()
  const base = 'learning/students/' + child.id
  const learning = useData<Learning>(base)
  const { data, error, reload } = useData<LearnerCourse>(
    `${base}/subjects/${encodeURIComponent(id ?? '')}`,
  )
  const [chosen, setChosen] = useState<string>()
  const { busy, problem, run } = useAction()
  const subject = learning.data?.subjects.find((x) => x.subjectId === id)
  const lessons = data?.units.flatMap((x) => x.lessons) ?? []
  const lesson =
    lessons.find((x) => x.id === chosen) ?? lessons.find((x) => !x.finished) ?? lessons[0]
  const at = lessons.indexOf(lesson)
  const own = !parent && child.active
  const quiz = lesson?.quiz
  // An open quiz is what finishes its lesson, and an answer cannot be taken back.
  const byQuiz = !!quiz && (!!quiz.submitted || !quiz.closed)
  const read = (x: LearnerLesson) => {
    setChosen(x.id)
    top()
  }
  const mark = (done: boolean) =>
    run(async () => {
      await request(`${base}/lessons/${lesson.id}`, token, { done })
      const next = done ? lessons.slice(at + 1).find((x) => !x.finished) : undefined
      setChosen(next?.id ?? lesson.id)
      await Promise.all([reload(), learning.reload()])
      if (done) toast(next ? 'Done. On to the next lesson.' : 'Lesson done')
      if (next) top()
    })
  return (
    <Screen
      scroller={scroller}
      title={subject?.subject ?? 'Lessons'}
      sub={subject && joined([subject.teachers.join(', '), progress(subject)], ' · ')}
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : !lesson ? (
        <Empty icon="lessons">The teacher has not published a lesson yet.</Empty>
      ) : (
        <>
          <Card label={lesson.title} key={lesson.id}>
            <Small>
              Lesson {at + 1} of {lessons.length}
            </Small>
            <Heading size={22} weight={800}>
              {lesson.title}
            </Heading>
            {!!lesson.body && <Txt size={15.5}>{lesson.body}</Txt>}
            {!!lesson.link && (
              <OutsideLink href={lesson.link}>
                {lesson.link.replace(/^https:\/\//i, '')}
              </OutsideLink>
            )}
            <FileList files={lesson.files} />
            <Problem>{problem}</Problem>
            {quiz && (
              <>
                <Note>
                  {quiz.submitted
                    ? `${quiz.title}: ${quiz.marks === null ? 'handed in' : `${quiz.marks} of ${quiz.maximum} marks`}`
                    : quiz.closed
                      ? `${quiz.title} is closed.`
                      : `${quiz.title}, ${count(quiz.count, 'question')}. Handing it in finishes this lesson.`}
                </Note>
                <Button
                  soft={!!quiz.submitted || quiz.closed || !own}
                  onPress={() => go('task', quiz.id)}
                >
                  {quiz.submitted
                    ? 'See the answers'
                    : quiz.closed || !own
                      ? 'Open quiz'
                      : 'Take the quiz'}
                </Button>
              </>
            )}
            {own && !byQuiz && (
              <Button
                soft={lesson.finished}
                disabled={busy}
                onPress={() => void mark(!lesson.finished)}
              >
                {lesson.finished ? 'Mark as not done' : 'Mark as done'}
              </Button>
            )}
          </Card>
          {data.units.map((unit) => (
            <Card
              key={unit.id}
              title={unit.title}
              aside={
                <Small weight={700} tone={color.green}>
                  {unit.lessons.filter((x) => x.finished).length} of {unit.lessons.length} done
                </Small>
              }
            >
              <List>
                {unit.lessons.map((x) => (
                  <Row
                    key={x.id}
                    start={
                      <Step state={x.finished ? 'done' : x === lesson ? 'open' : 'later'}>
                        {(tone) =>
                          x.finished ? (
                            <Check size={16} strokeWidth={3} color={tone} aria-label="Done" />
                          ) : (
                            <Txt size={14} weight={700} tone={tone}>
                              {lessons.indexOf(x) + 1}
                            </Txt>
                          )
                        }
                      </Step>
                    }
                    title={x.title}
                    sub={x === lesson ? 'Open now' : undefined}
                    open={() => read(x)}
                  />
                ))}
              </List>
            </Card>
          ))}
        </>
      )}
    </Screen>
  )
}
