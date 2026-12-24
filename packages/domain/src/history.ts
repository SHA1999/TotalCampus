import { sql } from '@campus/database'

// Work the system does by itself is recorded under the school's own login. True for such a row of campus.events e.
export const byAutomation = sql`(e.actor='staff-'||e.school_id AND (e.action LIKE 'Lead captured · %'
  OR e.action LIKE 'Enquired again · %' OR e.action='Online application received' OR e.action LIKE 'Sequence “%'
  OR e.action LIKE 'Moved to % after a missed first response' OR e.action LIKE '% · received'
  OR e.action='Incoming Twilio call'))`
