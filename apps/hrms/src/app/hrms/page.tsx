'use client'
import { AppHome } from '@campus/workspace/AppHome'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
export default function Page() {
  const p = useWorkspace().data.permissions
  const samples: [string, string][] = []
  const has = (...roles: string[]) => p.schoolAdmin || p.profiles.some((r) => roles.includes(r))
  if (has('HR Manager', 'HR User'))
    samples.push(['Staff directory', '48 employees'], ['Attendance', '45 present'])
  if (has('HR Manager', 'Leave Approver')) samples.push(['Leave requests', '3 awaiting approval'])
  if (has('HR Manager')) samples.push(['Payroll', 'Draft'])
  if (has('Employee'))
    samples.push(['My leave', '8 days available'], ['My attendance', 'Checked in'])

  return <AppHome app="HRMS" title="Human resources" samples={samples}></AppHome>
}
