import { z } from 'zod'
import { gradeNumber } from './classes'
import type { FileRef } from './learning'

export const libraryKinds = ['Book', 'Document', 'Video', 'Audio', 'Article'] as const
export type LibraryKind = (typeof libraryKinds)[number]

// The file types each kind can hold. An article is typed in, so it has none.
export const libraryFiles: Record<LibraryKind, readonly string[]> = {
  Book: ['pdf', 'epub'],
  Document: ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'png', 'jpg', 'jpeg'],
  Video: ['mp4', 'webm'],
  Audio: ['mp3', 'wav'],
  Article: [],
}

const id = z.uuid().toLowerCase()
const grade = gradeNumber
export const libraryCommand = z
  .strictObject({
    id,
    kind: z.enum(libraryKinds),
    title: z.string().trim().min(2).max(160),
    creator: z.string().trim().max(120),
    summary: z.string().trim().max(2000),
    subjectId: id.nullable(),
    firstGrade: grade,
    lastGrade: grade,
    fileId: id.nullable(),
    link: z
      .string()
      .trim()
      .max(500)
      .refine((value) => !value || /^https:\/\/[^\s/]+\.[^\s]+$/i.test(value)),
    body: z.string().trim().max(50000),
    coverId: id.nullable(),
    published: z.boolean(),
    // Version 0 creates the item.
    version: z.number().int().nonnegative(),
  })
  .refine((x) => x.firstGrade <= x.lastGrade)
  .refine((x) => [x.fileId, x.link, x.body].filter(Boolean).length === 1, {
    message: 'Add a file, a link or some text.',
  })
  .refine((x) => (x.kind === 'Article') === !!x.body)
export type LibraryCommand = z.input<typeof libraryCommand>

export const libraryRemoveCommand = z.strictObject({ version: z.number().int().positive() })
export const libraryPlaceCommand = z.strictObject({
  place: z.string().max(40),
  percent: z.number().int().min(0).max(100),
})
export const librarySaveCommand = z.strictObject({ saved: z.boolean() })

export const libraryQuery = z.strictObject({
  q: z.string().trim().max(140).default(''),
  kind: z.enum(libraryKinds).optional(),
  subject: z.guid().optional(),
  grade: z.coerce.number().pipe(gradeNumber).optional(),
  // Shows only what this child's class can use. A parent can have several children.
  student: z.guid().optional(),
  // What this person saved, or has started and not finished.
  shelf: z.enum(['saved', 'started']).optional(),
  sort: z.enum(['new', 'title']).default('new'),
  page: z.coerce.number().int().min(0).max(100_000).default(0),
  size: z.coerce.number().int().min(1).max(60).default(24),
})

export type LibraryCard = {
  id: string
  kind: LibraryKind
  title: string
  creator: string
  summary: string
  subject: string | null
  firstGrade: number
  lastGrade: number
  // The type of the file, or null for a link or an article.
  fileKind: string | null
  // The address of the picture on the card, below /api/.
  cover: string | null
  percent: number
  saved: boolean
  published: boolean
  // This person may change it.
  edits: boolean
}
export type LibraryPage = {
  rows: LibraryCard[]
  total: number
  subjects: { id: string; name: string }[]
}
export type LibraryItem = LibraryCard & {
  subjectId: string | null
  file: FileRef | null
  link: string
  body: string
  coverId: string | null
  place: string
  addedBy: string
  created: string
  version: number
}
