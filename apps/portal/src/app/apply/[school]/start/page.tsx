import { StartPage } from '../../../../features/apply/StartPage'
export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <StartPage school={school} />
}
