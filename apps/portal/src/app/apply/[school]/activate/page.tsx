import { ActivatePage } from '../../../../features/apply/ActivatePage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <ActivatePage school={school} />
}
