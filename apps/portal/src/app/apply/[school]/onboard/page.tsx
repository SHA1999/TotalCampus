import { OnboardPage } from '../../../../features/apply/OnboardPage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <OnboardPage school={school} />
}
