import { useEffect, useMemo } from 'react'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { Store, StoreContext, useData } from '../screens/store'
import { startAlerts } from '../alerts/push'
import { useOpening } from '../start/Opening'
import { DriverApp } from './DriverApp'
import { StaffApp } from './StaffApp'

// The phone app for people who work at the school. A driver runs trips. Others follow the buses.
export function WorkApp() {
  const { token, data } = useWorkspace()
  const store = useMemo(() => new Store(token), [token])
  // Staff with a child at the school still hear about the bus while they look at their work.
  const { family } = data.permissions
  useEffect(() => (family ? startAlerts(token) : undefined), [family, token])
  return (
    <StoreContext.Provider value={store}>
      {data.permissions.driver ? (
        <>
          <Ready path="driver/buses" />
          <DriverApp />
        </>
      ) : (
        <>
          <Ready path="transport/buses" />
          <StaffApp />
        </>
      )}
    </StoreContext.Provider>
  )
}
// Takes the opening screen away once the first page has something to show.
function Ready({ path }: { path: string }) {
  const { data, error } = useData(path)
  const { loaded } = useOpening()
  const settled = !!data || !!error
  useEffect(() => {
    if (settled) loaded()
  }, [settled, loaded])
  return null
}
