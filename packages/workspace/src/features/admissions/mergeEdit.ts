import type { Edit, Enquiry } from '@campus/contracts'

type Fields = Omit<Edit, 'version' | 'contactRevision'>
const names: Record<string, string> = {
  email: 'guardian email',
  student: 'student name',
  guardian: 'guardian name',
  grade: 'class',
  phone: 'phone number',
  source: 'source',
  branchId: 'branch',
  followUp: 'follow-up date',
  note: 'notes',
  referredBy: 'referred by',
  stage: 'stage',
  lostReason: 'reason for loss',
  birthDate: 'date of birth',
  previousSchool: 'previous school',
  academicYear: 'academic year',
  relationship: 'relationship',
  alternatePhone: 'alternate mobile',
  address: 'address',
  city: 'city',
  campaign: 'campaign',
  interests: 'programme interests',
  temperature: 'temperature',
}
const blank = (key: string, value: unknown) =>
  value ??
  (key === 'followUp' || key === 'grade' || key === 'branchId'
    ? null
    : key === 'temperature'
      ? 'Unrated'
      : '')

// Two people edited one lead. Fields this person left alone take the latest value; the rest keep
// what they typed. "both" names the fields that the two of them changed to different values.
export function mergeEdit(mine: Fields, opened: Enquiry, latest: Enquiry) {
  const both: string[] = []
  const pick = (
    typed: Record<string, unknown>,
    before: Record<string, unknown>,
    now: Record<string, unknown>,
  ) =>
    Object.fromEntries(
      Object.entries(typed).map(([key, value]) => {
        const was = blank(key, before[key])
        const is = blank(key, now[key])
        if (blank(key, value) === was) return [key, is]
        if (is !== was && is !== value) both.push(names[key] ?? key)
        return [key, value]
      }),
    )
  const { profile, ...rest } = mine
  const merged = {
    ...pick(rest, opened as never, latest as never),
    ...(profile && {
      profile: pick(profile, (opened.profile ?? {}) as never, (latest.profile ?? {}) as never),
    }),
  } as Fields
  if (merged.stage !== 'Lost') merged.lostReason = ''
  return { merged, both }
}
