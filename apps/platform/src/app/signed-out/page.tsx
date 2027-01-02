import { SignedOut } from '@campus/workspace/SignedOut'

export const metadata = { title: 'Signed out' }

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>
}) {
  return <SignedOut company reason={(await searchParams).reason} />
}
