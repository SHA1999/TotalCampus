'use client'
import dynamic from 'next/dynamic'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { RecordsPage } from '@campus/workspace/features/records/RecordsPage'
const LessonPreview = dynamic(
  () => import('../../../features/learning/LessonPreview').then((m) => m.LessonPreview),
  { loading: LoadingOverlay },
)

export default function Page() {
  return (
    <RecordsPage
      section="Learning"
      dialogs={({ lesson, token, setLesson, load }) => (
        <>
          {lesson && (
            <LessonPreview
              student={lesson}
              token={token}
              close={() => setLesson(null)}
              refresh={() => {
                void load()
              }}
            />
          )}
        </>
      )}
    />
  )
}
