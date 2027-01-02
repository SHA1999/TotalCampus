import { EnquirePage } from '../../../../features/apply/EnquirePage'

export const metadata = { title: 'Send an enquiry' }

export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <EnquirePage school={school} />
}
