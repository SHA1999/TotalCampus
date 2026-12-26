import { DetailsPage } from '../../../../features/family/DetailsPage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <DetailsPage school={school} />
}
