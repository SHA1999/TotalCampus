import { isEveryClass, type AssignmentRule, type Availability } from '@campus/contracts'

// Mirrors campus.pick_owner so admins can check their rules. The database decides for real leads.
export function previewAssignment(
  rules: AssignmentRule[],
  team: Availability[],
  lead: { source: string; grade: number | null; campaign: string },
  now = new Date(),
) {
  const local = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }))
  const weekday = ((local.getDay() + 6) % 7) + 1,
    hour = local.getHours()
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const rule = [...rules]
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
    .find(
      (r) =>
        r.active &&
        (!r.sources.length || r.sources.includes(lead.source)) &&
        // A lead with no class matches only rules for every class.
        (lead.grade
          ? lead.grade >= r.gradeFrom && lead.grade <= r.gradeTo
          : isEveryClass(r.gradeFrom, r.gradeTo)) &&
        (!r.campaign || lead.campaign.toLowerCase().includes(r.campaign.toLowerCase())) &&
        (!r.days.length || r.days.includes(weekday)) &&
        hour >= r.hourFrom &&
        hour < r.hourTo,
    )
  if (!rule) return { rule: undefined, owner: undefined, why: 'No rule matches' }
  const ready = (login: string) => {
    const m = team.find((t) => t.login === login)
    return !!m && !m.onLeave && !(m.awayUntil && m.awayUntil >= today)
  }
  const load = (login: string) => team.find((t) => t.login === login)?.openLeads ?? 0
  const pool = rule.pool.filter((l) => ready(l) && (rule.cap == null || load(l) < rule.cap))
  let owner: string | undefined
  if (rule.method === 'Fixed') owner = pool[0]
  else if (rule.method === 'Load balanced')
    owner = [...pool].sort(
      (a, b) => load(a) - load(b) || rule.pool.indexOf(a) - rule.pool.indexOf(b),
    )[0]
  else {
    const last = rule.lastAssigned ? rule.pool.indexOf(rule.lastAssigned) : -1
    owner = [...pool].sort(
      (a, b) =>
        ((rule.pool.indexOf(a) - last - 1 + rule.pool.length) % rule.pool.length) -
        ((rule.pool.indexOf(b) - last - 1 + rule.pool.length) % rule.pool.length),
    )[0]
  }
  if (owner) return { rule, owner, why: rule.method }
  if (rule.fallback && ready(rule.fallback))
    return {
      rule,
      owner: rule.fallback,
      why: 'Everyone in the pool is unavailable, so the backup owner',
    }
  return { rule, owner: undefined, why: 'Everyone is unavailable, so the school administrator' }
}
