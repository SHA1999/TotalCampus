import { StatusPage } from '../../../../features/apply/StatusPage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <StatusPage school={school} />
}
