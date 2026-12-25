import { useState } from 'react'
import { Plus } from 'lucide-react'
import {
  classTitle,
  type BankCommand,
  type BankQuestion,
  type ClassDetail,
} from '@campus/contracts'
import { Button, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { Pending } from '../shared/Frame'
import { blank, MarksField, QuestionFields, toDraft, toQuestion } from './QuestionFields'
import { bankPath } from './QuizBuilder'

export function BankTab({ detail }: { detail: ClassDetail }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<BankQuestion[]>(bankPath(detail))
  const [open, setOpen] = useState<BankQuestion | 'new'>()
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  if (!data) return <Pending error={error} reload={reload} label="question bank" />
  async function remove(x: BankQuestion) {
    const sure = await ask({
      title: 'Delete this question?',
      description: 'Quizzes that already use it keep their own copy.',
      action: 'Delete question',
      destructive: true,
    })
    if (!sure) return
    await run(x.id, async () => {
      setProblem('')
      try {
        await request('learning/remove', token, { kind: 'question', id: x.id, version: x.version })
        setNotice('Question deleted')
        await reload()
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  return (
    <section className="panel" aria-label="Question bank">
      <div className="finance-heading">
        <div>
          <h2>Question bank</h2>
          <p>
            Kept from year to year for everyone who teaches {classTitle(detail.grade)}{' '}
            {detail.subject}.
          </p>
        </div>
        <Button onClick={() => setOpen('new')}>
          <Plus size={17} /> New question
        </Button>
      </div>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      <Rows
        empty="No questions yet. Add one here, or save one while you write a quiz."
        columns={['Question', 'Topic', 'Marks', '']}
        rows={data.map((x) => ({
          key: x.id,
          cells: [
            <span className="lms-prompt" key="prompt">
              {x.question.prompt}
            </span>,
            x.topic || '–',
            x.question.marks,
            <span className="finance-actions" key="actions">
              <button
                className="text-action"
                aria-label={'Edit ' + x.question.prompt}
                onClick={() => setOpen(x)}
              >
                Edit
              </button>
              <button
                className="text-action"
                aria-label={'Delete ' + x.question.prompt}
                disabled={!!working}
                onClick={() => void remove(x)}
              >
                {working === x.id ? <Working>Deleting…</Working> : 'Delete'}
              </button>
            </span>,
          ],
        }))}
      />
      {open && (
        <QuestionDialog
          detail={detail}
          saved={open === 'new' ? undefined : open}
          close={() => setOpen(undefined)}
          done={() => {
            setOpen(undefined)
            setNotice('Question saved')
            void reload()
          }}
        />
      )}
      {confirmation}
      {toast}
    </section>
  )
}

function QuestionDialog({
  detail,
  saved,
  close,
  done,
}: {
  detail: ClassDetail
  saved?: BankQuestion
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [q, setQ] = useState(() => (saved ? toDraft(saved.question, 0) : blank(0)))
  const change = (fields: Partial<typeof q>) => setQ({ ...q, ...fields })
  return (
    <ActionDialog
      title={saved ? 'Edit question' : 'New question'}
      action="Save question"
      size="wide"
      close={close}
      submit={async (form, id) => {
        await request('learning/questions', token, {
          id: saved?.id ?? id,
          sectionId: detail.sectionId,
          subjectId: detail.subjectId,
          topic: String(form.get('topic')),
          question: toQuestion(q),
          version: saved?.version ?? 0,
        } satisfies BankCommand)
        done()
      }}
    >
      <label>
        Topic (optional)
        <input name="topic" maxLength={80} defaultValue={saved?.topic} placeholder="Light" />
      </label>
      <MarksField q={q} change={change} />
      <div className="full lms-builder">
        <QuestionFields q={q} change={change} />
      </div>
    </ActionDialog>
  )
}
