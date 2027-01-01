import { FamilySignInPage } from '../../../features/family/FamilySignInPage'

export const metadata = { title: 'Family sign-in' }

export default async function Page({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await params
  return <FamilySignInPage school={school} />
}
