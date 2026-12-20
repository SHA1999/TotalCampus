import { EnquirePage } from '../../../../features/apply/EnquirePage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <EnquirePage school={school} />
}
