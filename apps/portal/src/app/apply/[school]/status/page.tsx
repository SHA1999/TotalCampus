import { StatusPage } from '../../../../features/apply/StatusPage'

export const metadata = { title: 'Application status' }

export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <StatusPage school={school} />
}
