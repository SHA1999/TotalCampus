import { ApplyPage } from '../../../features/apply/ApplyPage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <ApplyPage school={school} />
}
