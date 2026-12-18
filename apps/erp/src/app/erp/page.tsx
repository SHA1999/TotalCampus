'use client'
import { AppHome } from '@campus/workspace/AppHome'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
export default function Page() {
  const p = useWorkspace().data.permissions
  const samples: [string, string][] = []
  if (p.roster) samples.push(['Class 5 · Section A', '24 students'])
  if (p.fees) samples.push(['Transport fees', '12 invoices'])

  return <AppHome app="ERP" title="School operations" samples={samples}></AppHome>
}
