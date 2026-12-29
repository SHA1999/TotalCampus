// A fee received at the school office: cash, UPI, cheque or bank transfer.
// It posts a normal fee receipt held in Fee advances (2300), exactly as an online payment is,
// and moves the case on through the same payment.captured event.
import { type OnboardingAction } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { Problem } from '../base'
import { conflict } from '../conflict'
import { checkPostingDate, digest, lockLedger, replayed } from '../ledger'
import { postReceipt } from '../onlineFees'
import { recordHistory, type Instance } from '../workflow'
import { rupees, type CaseRow } from './common'
import { onboardingWorkflow } from './definition'

type Office = Extract<OnboardingAction, { action: 'record_payment' }>

export async function recordOfficePayment(tx: Tx, c: CaseRow, instance: Instance, p: Office) {
  const [finance] = (await tx.execute(sql`SELECT campus.finance_writer() AS ok`)).rows
  if (!finance.ok) throw new Problem(403, 'Recording a payment needs an Accounts role or Admin.')
  const request = { id: p.requestId, hash: digest('onboarding office payment', c.id, p) }
  await lockLedger(tx)
  // The same request sent again, after a lost response, changes nothing.
  if (await replayed(tx, request)) return { ok: true }
  if (p.version !== c.version) throw conflict()
  if (c.state !== 'AwaitingPayment')
    throw new Problem(409, 'This case is not waiting for a payment.')
  if (c.receipt_id) throw new Problem(409, 'A payment is already recorded for this case.')
  const net = Number(c.fee_net ?? 0)
  if (p.amount !== net) throw new Problem(400, `Record the full admission fee of ${rupees(net)}.`)
  await checkPostingDate(tx, p.posted)
  const [paid] = (
    await tx.execute(
      sql`SELECT 1 FROM campus.payment_orders WHERE onboarding_id=${c.id} AND status='Paid'`,
    )
  ).rows
  if (paid) throw new Problem(409, 'The family has already paid online.')
  const [lead] = (
    await tx.execute(sql`SELECT branch_id FROM campus.enquiries WHERE id=${c.lead_id}`)
  ).rows
  const receipt = await postReceipt(tx, {
    method: p.method,
    reference: p.reference,
    posted: p.posted,
    amount: net,
    advance: net,
    advanceBranch: lead?.branch_id as string | null | undefined,
    allocations: [],
    request,
  })
  await tx.execute(sql`UPDATE campus.onboardings SET receipt_id=${receipt.id},version=version+1,updated=now()
    WHERE id=${c.id}`)
  // The online link stops working, so the family cannot pay twice.
  await tx.execute(sql`UPDATE campus.payment_orders SET status='Failed',note='Order expired'
    WHERE onboarding_id=${c.id} AND status='Created'`)
  await recordHistory(
    tx,
    instance,
    'Payment',
    `${rupees(net)} received at the office by ${p.method}${p.reference ? ' (' + p.reference + ')' : ''}`,
    { receipt: receipt.id },
  )
  await tx.execute(sql`SELECT campus.raise_workflow_event(campus.school_ctx(),${onboardingWorkflow},'payment.captured',
    ${c.id}::uuid,${JSON.stringify({ office: true, method: p.method, amount: net })}::jsonb,${'office:' + receipt.id})`)
  return { ok: true }
}
