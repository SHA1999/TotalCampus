import { z } from 'zod'

// A workflow definition: states, transitions with conditions, entry actions, checkpoints and SLAs.
// Stored as JSON per school and version, validated here before it is saved or used.
export type Condition =
  | {
      fact: string
      op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'truthy' | 'falsy'
      value?: unknown
    }
  | { all: Condition[] }
  | { any: Condition[] }
export const condition: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.strictObject({
      fact: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,60}$/),
      op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'truthy', 'falsy']),
      value: z.unknown().optional(),
    }),
    z.strictObject({ all: z.array(condition).min(1).max(10) }),
    z.strictObject({ any: z.array(condition).min(1).max(10) }),
  ]),
)
const actionName = z
  .string()
  .regex(/^[a-z]+\.[a-zA-Z.]+$/)
  .max(60)
const stateName = z.string().regex(/^[A-Z][A-Za-z]{1,39}$/)
const roles = z.array(z.string().min(2).max(40)).min(1).max(10)
export const actionRef = z.strictObject({
  action: actionName,
  args: z.record(z.string(), z.unknown()).optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
})
export type ActionRef = z.infer<typeof actionRef>
export const workflowState = z.strictObject({
  label: z.string().min(2).max(60),
  // Waiting states wait for a person or an outside event. Terminal states end the instance.
  kind: z.enum(['Automatic', 'Waiting', 'Checkpoint', 'Completed', 'Cancelled']),
  onEnter: z.array(actionRef).max(10).optional(),
  task: z
    .strictObject({
      title: z.string().min(3).max(160),
      roles,
      dueHours: z.number().positive().max(2000).optional(),
    })
    .optional(),
  sla: z
    .strictObject({
      hours: z.number().positive().max(2000),
      escalateTo: roles,
      action: actionName.optional(),
    })
    .optional(),
})
export type WorkflowState = z.infer<typeof workflowState>
export const workflowTransition = z.strictObject({
  from: z.union([stateName, z.literal('*')]),
  on: z.string().regex(/^[a-z]+\.[a-z.]+$/),
  // Without a target the actions run and the state stays the same.
  to: stateName.optional(),
  when: condition.optional(),
  actions: z.array(actionRef).max(5).optional(),
  // Copies event payload fields into the instance facts, for later conditions.
  facts: z.record(z.string(), z.string()).optional(),
})
export type WorkflowTransition = z.infer<typeof workflowTransition>
export const workflowDefinition = z
  .strictObject({
    key: z.string().regex(/^[a-z][a-z0-9-]{2,40}$/),
    name: z.string().min(2).max(80),
    subject: z.string().min(2).max(40),
    start: z.string().regex(/^[a-z]+\.[a-z.]+$/),
    initial: stateName,
    readers: roles,
    managers: roles,
    states: z.record(stateName, workflowState),
    transitions: z.array(workflowTransition).min(1).max(100),
  })
  .superRefine((d, ctx) => {
    const names = new Set(Object.keys(d.states))
    if (!names.has(d.initial))
      ctx.addIssue({ code: 'custom', message: 'The initial state is not defined.' })
    for (const t of d.transitions)
      for (const s of [t.from, t.to])
        if (s && s !== '*' && !names.has(s))
          ctx.addIssue({ code: 'custom', message: `Transition uses an unknown state ${s}.` })
  })
export type WorkflowDefinition = z.infer<typeof workflowDefinition>

export const instanceStatuses = [
  'Running',
  'Waiting',
  'Paused',
  'Failed',
  'Completed',
  'Cancelled',
] as const
export type InstanceStatus = (typeof instanceStatuses)[number]
export const historyKinds = [
  'Transition',
  'Action',
  'Message',
  'Check',
  'Decision',
  'Payment',
  'Error',
  'Manual',
  'Timer',
  'Escalation',
] as const
export type HistoryKind = (typeof historyKinds)[number]
export type HistoryEntry = {
  id: number
  at: string
  kind: HistoryKind
  state: string
  toState: string | null
  actor: string | null
  actorName: string | null
  summary: string
  detail: Record<string, unknown>
}
export type WorkflowTask = {
  id: string
  state: string
  kind: 'Approval' | 'Escalation' | 'Intervention'
  title: string
  roles: string[]
  due: string | null
  status: 'Open' | 'Done' | 'Cancelled'
  outcome: string
}
