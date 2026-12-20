import { SignedOut } from '@campus/workspace/SignedOut'
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>
}) {
  return <SignedOut reason={(await searchParams).reason} />
}
