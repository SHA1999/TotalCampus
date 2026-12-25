import type { Family, FamilyBills, FamilyChild, FamilyToday } from '@campus/contracts'
import { Button } from '@campus/ui'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { NoticeBoardList } from '@campus/workspace/features/notices/NoticeBoard'
import { useReport } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { studying } from '@campus/workspace/lib/child'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count } from '@campus/workspace/lib/lectures'
import { Facts } from './OverviewView'
import { classLine } from './describe'

// All children on one page: at school or not, what is due and what is left to pay.
export function FamilyHomeView({
  family,
  bills,
  open,
  pay,
}: {
  family: Family
  bills?: FamilyBills
  open: (child: FamilyChild) => void
  pay: () => void
}) {
  const { data, error, reload } = useReport<FamilyToday>('portal/today')
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="your children" />
    )
  const unpaid = (id?: string) =>
    (bills ?? [])
      .filter((x) => !id || x.id === id)
      .flatMap((x) => x.bills)
      .filter((x) => x.outstanding > 0)
  const total = unpaid().reduce((sum, x) => sum + x.outstanding, 0)
  const dueLine = (id?: string) => {
    const open = unpaid(id)
    const first = open.map((x) => x.due).sort()[0]
    return first ? (first < data.today ? 'Overdue since ' : 'Due ') + pretty(first, true) : ''
  }
  return (
    <>
      <section className="panel" aria-label="Fees to pay">
        <div className="finance-heading">
          <div>
            <h2>{total ? exactMoney(total) + ' to pay for all children' : 'Nothing to pay'}</h2>
            {total > 0 && <p>{dueLine()}. One payment covers every child.</p>}
          </div>
          {total > 0 && <Button onClick={pay}>See fees</Button>}
        </div>
      </section>
      <div className="portal-children">
        {studying(family.children).map((child) => {
          const now = data.children.find((x) => x.id === child.id)
          if (!now) return null
          const due = unpaid(child.id).reduce((sum, x) => sum + x.outstanding, 0)
          return (
            <section className="panel" key={child.id} aria-label={child.name}>
              <div className="finance-heading">
                <div className="portal-person">
                  <PersonAvatar name={child.name} who={'student:' + child.id} />
                  <div>
                    <h2>{child.name}</h2>
                    <p>{classLine(child)}</p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  aria-label={'Open ' + child.name}
                  onClick={() => open(child)}
                >
                  Open
                </Button>
              </div>
              <Facts
                rows={[
                  ['Today', now.attendance ?? 'Not marked yet'],
                  ['Fees to pay', due ? exactMoney(due) : 'Nothing due'],
                  [
                    'Homework',
                    now.waiting ? (
                      <a href={'/lms/classwork?student=' + child.id}>
                        {count(now.waiting, 'piece')} to do
                      </a>
                    ) : (
                      'All done'
                    ),
                  ],
                  [
                    'Next exam',
                    now.paper
                      ? `${now.paper.subject}, ${pretty(now.paper.held, true)}`
                      : 'None planned',
                  ],
                ]}
              />
            </section>
          )
        })}
      </div>
      {family.notices.length > 0 && (
        <div className="portal-notices">
          <NoticeBoardList notices={family.notices} />
        </div>
      )}
    </>
  )
}
