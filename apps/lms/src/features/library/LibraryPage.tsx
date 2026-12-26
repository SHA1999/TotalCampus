'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Bookmark, Plus, Search, X } from 'lucide-react'
import {
  grades,
  classFromTitle,
  toQuery,
  type LibraryCard,
  type LibraryPage as Shelf,
} from '@campus/contracts'
import { Button, Pagination, Select, Tabs } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'
import { Frame, link as staffLink, Pending, type Learner, type Link } from '../shared/Frame'
import { Cover } from './Cover'
import { ItemView } from './ItemView'
import { audience, formatLabel, kindTabs } from './labels'
import { useSavedPlaces } from './usePlace'
import './library.css'

const ItemDialog = dynamic(() => import('./ItemDialog').then((m) => m.ItemDialog), {
  loading: () => <LoadingOverlay />,
})

export function LibraryPage() {
  return (
    <Frame
      at="library"
      title="Library"
      about="Books, videos and notes that students can open at any time."
      staff={() => <StaffLibrary />}
      learner={(learner) => <LearnerLibrary key={learner.child.id} {...learner} />}
    />
  )
}

function StaffLibrary() {
  const { permissions: p } = useWorkspace().data
  const adds =
    p.manageAcademics ||
    ['Moderator', 'Course Creator', 'Education User'].some((x) => p.profiles.includes(x as never))
  return <Library link={staffLink} adds={adds} />
}
function LearnerLibrary({ child, link }: Learner) {
  return <Library link={link} student={child.id} />
}

const size = 24
const everyClass = 'All classes'
const everySubject = 'all'
const nothing = {
  q: '',
  tab: 'All',
  subject: everySubject,
  grade: everyClass,
  sort: 'new',
  page: 0,
}
type Filters = typeof nothing
type Props = { link: Link; student?: string; adds?: boolean }

// The filters stay as they were when someone comes back from a book.
function Library(props: Props) {
  const id = useSearchParams().get('item')
  const [filters, setFilters] = useState(nothing)
  return id ? (
    <ItemView key={id} id={id} link={props.link} />
  ) : (
    <Shelves {...props} filters={filters} setFilters={setFilters} />
  )
}

function Shelves({
  link,
  student,
  adds,
  filters,
  setFilters,
}: Props & { filters: Filters; setFilters: (filters: Filters) => void }) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const { q, tab, subject, grade, sort, page } = filters
  const search = useSettled(q)
  const places = useSavedPlaces()
  const { data, error, reload, loading } = useQuery<Shelf>(
    'library' +
      toQuery({
        q: search,
        kind: kindTabs[tab],
        shelf: tab === 'Saved' ? 'saved' : undefined,
        subject: subject === everySubject ? undefined : subject,
        grade: classFromTitle(grade),
        student,
        sort,
        page,
        size,
      }),
    places,
  )
  const started = useQuery<Shelf>(
    'library' + toQuery({ shelf: 'started', student, size: 4 }),
    places,
  ).data
  const change = (fields: Partial<Filters>) => setFilters({ ...filters, page: 0, ...fields })
  const { page: _page, sort: _sort, ...chosen } = filters
  const filtered = Object.entries(chosen).some(([key, value]) => value !== nothing[key as 'q'])
  const last = Math.max(0, Math.ceil((data?.total ?? 0) / size) - 1)
  return (
    <>
      {!filtered && !!started?.rows.length && (
        <section aria-label="Continue">
          <h2 className="lms-title">Continue</h2>
          <div className="lms-continue">
            {started.rows.map((x) => (
              <NextLink className="panel" key={x.id} href={link('library', { item: x.id })}>
                <Cover item={x} />
                <span>
                  <strong>{x.title}</strong>
                  <progress value={x.percent} max={100} aria-label={x.title + ': finished'} />
                  <small>{x.percent}% finished</small>
                </span>
              </NextLink>
            ))}
          </div>
        </section>
      )}
      <section className="lms-library" aria-label="Library items" aria-busy={loading}>
        <div className="lms-library-top">
          <Tabs
            values={[...Object.keys(kindTabs), 'Saved']}
            value={tab}
            select={(tab) => change({ tab })}
          />
          {adds && (
            <Button onClick={() => setAdding(true)}>
              <Plus size={17} /> Add to library
            </Button>
          )}
        </div>
        <div className="lms-library-tools">
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search the library"
              placeholder="Search titles and authors…"
              value={q}
              maxLength={140}
              onChange={(event) => change({ q: event.target.value })}
            />
            {q && (
              <button type="button" aria-label="Clear search" onClick={() => change({ q: '' })}>
                <X size={16} />
              </button>
            )}
          </label>
          <Select
            label="Subject"
            value={subject}
            onChange={(subject) => change({ subject })}
            options={[
              { value: everySubject, label: 'All subjects' },
              ...(data?.subjects ?? []).map((x) => ({ value: x.id, label: x.name })),
            ]}
          />
          {!student && (
            <Select
              label="Class"
              value={grade}
              onChange={(grade) => change({ grade })}
              options={[everyClass, ...grades]}
            />
          )}
          <Select
            label="Sort by"
            value={sort}
            onChange={(sort) => change({ sort })}
            options={[
              { value: 'new', label: 'Newest first' },
              { value: 'title', label: 'Title, A to Z' },
            ]}
          />
        </div>
        {error && data && <div role="alert">{error}</div>}
        {!data ? (
          <Pending error={error} reload={reload} label="library" />
        ) : data.rows.length ? (
          <>
            <div className="lms-shelf">
              {data.rows.map((x) => (
                <Card key={x.id} item={x} href={link('library', { item: x.id })} />
              ))}
            </div>
            {last > 0 && (
              <section className="panel">
                <Pagination
                  start={page * size}
                  count={size}
                  total={data.total}
                  page={page}
                  last={last}
                  setPage={(page) => change({ page })}
                />
              </section>
            )}
          </>
        ) : (
          <section className="panel">
            {filtered ? (
              <div className="empty">
                <Search />
                <b>{tab === 'Saved' && !q ? 'Nothing saved yet' : 'Nothing found'}</b>
                <p>
                  {tab === 'Saved' && !q
                    ? 'Open an item and choose Save for later to keep it here.'
                    : 'Try another word or change the filters.'}
                </p>
                <Button variant="secondary" onClick={() => setFilters(nothing)}>
                  Show everything
                </Button>
              </div>
            ) : (
              <p className="finance-empty">
                {adds
                  ? 'The library is empty. Add a book, a video, notes or an article for students to open at any time.'
                  : 'Nothing has been added to the library yet.'}
              </p>
            )}
          </section>
        )}
      </section>
      {adding && (
        <ItemDialog
          close={() => setAdding(false)}
          done={(id) => router.push(link('library', { item: id }))}
        />
      )}
    </>
  )
}

function Card({ item: x, href }: { item: LibraryCard; href: string }) {
  return (
    <NextLink className="lms-shelf-card" href={href}>
      <Cover item={x} />
      <strong>{x.title}</strong>
      {x.creator && <span>{x.creator}</span>}
      <small>{[formatLabel(x), x.subject, audience(x)].filter(Boolean).join(' · ')}</small>
      {x.percent > 0 && (
        <progress value={x.percent} max={100} aria-label={`${x.percent}% finished`} />
      )}
      {(!x.published || x.saved) && (
        <span className="lms-shelf-marks">
          {!x.published && <span className="badge s1">Draft</span>}
          {x.saved && (
            <span className="badge s4">
              <Bookmark size={12} aria-hidden /> Saved
            </span>
          )}
        </span>
      )}
    </NextLink>
  )
}
