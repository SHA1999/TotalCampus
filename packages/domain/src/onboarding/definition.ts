import type { WorkflowDefinition } from '@campus/contracts'

export const onboardingWorkflow = 'student-onboarding'
const staff = ['Admin', 'CRM Admin', 'CRM Manager', 'CRM User', 'Counsellor']
const managers = ['Admin', 'CRM Admin', 'CRM Manager']
const feeDue = { fact: 'feeNet', op: 'gt' as const, value: 0 }

// The default onboarding workflow, stored per school as version 1 on first use.
// Timers that depend on settings (reminders, link and payment expiry) are scheduled by the actions.
export const onboardingDefinition: WorkflowDefinition = {
  key: onboardingWorkflow,
  name: 'Student onboarding',
  subject: 'onboarding',
  start: 'lead.won',
  initial: 'Invited',
  readers: [...staff, 'Viewer'],
  managers,
  states: {
    Invited: {
      label: 'Link sent',
      kind: 'Waiting',
      onEnter: [{ action: 'onboarding.open', maxAttempts: 3 }],
      sla: { hours: 168, escalateTo: managers, action: 'onboarding.escalate' },
    },
    Collecting: {
      label: 'Family filling in',
      kind: 'Waiting',
      sla: { hours: 168, escalateTo: managers, action: 'onboarding.escalate' },
    },
    Verifying: {
      label: 'Automated checks',
      kind: 'Automatic',
      onEnter: [{ action: 'onboarding.quote' }, { action: 'onboarding.verify' }],
    },
    Review: {
      label: 'Staff review',
      kind: 'Checkpoint',
      task: { title: 'Review documents and checks', roles: staff, dueHours: 48 },
      sla: { hours: 48, escalateTo: managers, action: 'onboarding.escalate' },
    },
    Corrections: {
      label: 'Corrections requested',
      kind: 'Waiting',
      onEnter: [{ action: 'onboarding.message', args: { purpose: 'Corrections' } }],
      sla: { hours: 168, escalateTo: managers, action: 'onboarding.escalate' },
    },
    AwaitingPayment: {
      label: 'Awaiting payment',
      kind: 'Waiting',
      onEnter: [{ action: 'onboarding.requestPayment' }],
      sla: { hours: 168, escalateTo: managers, action: 'onboarding.escalate' },
    },
    CreatingStudent: {
      label: 'Creating the student',
      kind: 'Automatic',
      onEnter: [{ action: 'onboarding.createStudent' }],
    },
    Activating: {
      label: 'Activating accounts',
      kind: 'Automatic',
      onEnter: [{ action: 'onboarding.activate' }],
    },
    Completed: { label: 'Admitted', kind: 'Completed', onEnter: [{ action: 'onboarding.close' }] },
    Cancelled: { label: 'Cancelled', kind: 'Cancelled', onEnter: [{ action: 'onboarding.close' }] },
    Rejected: {
      label: 'Rejected',
      kind: 'Cancelled',
      onEnter: [
        { action: 'onboarding.close' },
        { action: 'onboarding.message', args: { purpose: 'Cancelled' } },
      ],
    },
  },
  transitions: [
    { from: 'Invited', on: 'link.opened', to: 'Collecting' },
    { from: 'Invited', on: 'application.saved', to: 'Collecting' },
    { from: 'Invited', on: 'application.submitted', to: 'Verifying' },
    { from: 'Collecting', on: 'application.submitted', to: 'Verifying' },
    { from: 'Corrections', on: 'application.submitted', to: 'Verifying' },
    // Conditional branching: a person reviews when checks raise exceptions or the school asks for it,
    // and payment is skipped when nothing is due.
    {
      from: 'Verifying',
      on: 'verification.passed',
      to: 'Review',
      when: { fact: 'alwaysReview', op: 'truthy' },
    },
    { from: 'Verifying', on: 'verification.passed', to: 'AwaitingPayment', when: feeDue },
    { from: 'Verifying', on: 'verification.passed', to: 'CreatingStudent' },
    { from: 'Verifying', on: 'verification.exceptions', to: 'Review' },
    { from: 'Review', on: 'review.approved', to: 'AwaitingPayment', when: feeDue },
    { from: 'Review', on: 'review.approved', to: 'CreatingStudent' },
    { from: 'Review', on: 'review.corrections', to: 'Corrections' },
    { from: 'Review', on: 'review.rejected', to: 'Rejected' },
    { from: 'AwaitingPayment', on: 'payment.captured', to: 'CreatingStudent' },
    {
      from: 'AwaitingPayment',
      on: 'payment.failed',
      // Tell the family and prepare a fresh order for the next attempt.
      actions: [
        { action: 'onboarding.message', args: { purpose: 'Payment failed' } },
        { action: 'onboarding.requestPayment' },
      ],
    },
    { from: 'AwaitingPayment', on: 'payment.refunded', to: 'Cancelled' },
    {
      from: '*',
      on: 'payment.captured',
      actions: [
        {
          action: 'onboarding.note',
          args: { text: 'Payment received outside the payment step. Check the case.' },
        },
      ],
    },
    {
      from: '*',
      on: 'payment.refunded',
      actions: [{ action: 'onboarding.note', args: { text: 'A payment was refunded.' } }],
    },
    { from: 'CreatingStudent', on: 'student.created', to: 'Activating' },
    { from: 'Activating', on: 'accounts.activated', to: 'Completed' },
    { from: '*', on: 'onboarding.cancelled', to: 'Cancelled' },
  ],
}
