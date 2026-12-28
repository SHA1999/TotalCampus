'use client'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import type { StaffCard } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { IdCard } from '@campus/workspace/features/forms/IdCard'
import { useReport } from '@campus/workspace/features/forms/shared'
import { usePrint } from '@campus/workspace/features/forms/usePrint'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

function Cards({ cards }: { cards: StaffCard[] }) {
  const { name: school } = useWorkspace().data
  const { several } = useBranches()
  return cards.map((card) => (
    <IdCard
      key={card.id}
      who={'employee:' + card.id}
      name={card.name}
      school={school}
      title="Staff identity card"
      facts={[
        ['Role', card.designation],
        ['Staff no.', card.code],
        ['Dept.', card.department],
        ['Branch', several && card.branch],
        ['Blood', card.bloodGroup],
        ['Emergency', card.emergency],
      ]}
    />
  ))
}
function PrintCards({ cards, done }: { cards: StaffCard[]; done: () => void }) {
  usePrint(done)
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable ID cards">
      <div className="id-sheet">
        <Cards cards={cards} />
      </div>
    </section>,
    document.body,
  )
}

// Shows the cards before they are printed, two in a row in the size of a bank card.
export function CardsDialog({ only, close }: { only: string[]; close: () => void }) {
  const { data, error } = useReport<StaffCard[]>('hrms/staff/cards')
  const [printing, setPrinting] = useState(false)
  const cards = data?.filter((card) => only.includes(card.id)) ?? []
  const bare = cards.filter((card) => !card.bloodGroup || !card.emergency).length
  return (
    <Dialog title={only.length === 1 ? 'ID card' : 'ID cards'} size="large" close={close}>
      <div className="staff-cards">
        {error && <div role="alert">{error}</div>}
        {!data && !error && <LoadingPanel label="ID cards" />}
        {data && (
          <>
            <p>
              {bare
                ? `Blood group or emergency phone is missing for ${bare === 1 ? '1 person' : bare + ' people'}. Add it under Personal details to print it.`
                : 'Print on card stock and cut along the border.'}
            </p>
            <div className="id-preview">
              <Cards cards={cards} />
            </div>
          </>
        )}
      </div>
      <footer>
        <Button variant="secondary" onClick={close}>
          Close
        </Button>
        <Button disabled={!cards.length || printing} onClick={() => setPrinting(true)}>
          <Printer size={16} /> Print {cards.length === 1 ? 'card' : `${cards.length} cards`}
        </Button>
      </footer>
      {printing && <PrintCards cards={cards} done={() => setPrinting(false)} />}
    </Dialog>
  )
}
