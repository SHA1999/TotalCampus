import { StartPage } from '../../../../features/apply/StartPage'

export const metadata = { title: 'Apply for admission' }

export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <StartPage school={school} />
}
