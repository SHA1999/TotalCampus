import { OnboardPage } from '../../../../features/apply/OnboardPage'

export const metadata = { title: 'Complete your admission' }

export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <OnboardPage school={school} />
}
