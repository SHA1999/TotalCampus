import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Check } from './glyphs'
import type { FamilyBill, FamilyBills } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count } from '@campus/workspace/lib/lectures'
import { listed } from '@campus/workspace/lib/child'
import { useFeePaper } from '@campus/workspace/features/fees/useFeePaper'
import { usePayment } from '@campus/workspace/features/payments/usePayment'
import type { openCheckout } from '@campus/workspace/features/payments/checkout'
import { serverNow } from '../start/server'
import { checkoutNews, checkoutPage } from '../web/checkout'
import { WebPage } from '../web/WebPage'
import { color, installed } from '../theme'
import { Button, Heading, Note, Press, Small, Txt } from './basics'
import { daysBetween, firstName, joined, shortDay, usePhone } from './phone'
import { Sheet } from './Sheet'
import { useData, useStore } from './store'
import {
  Card,
  Disclosure,
  Done,
  Empty,
  Icon,
  List,
  Pending,
  Pill,
  Problem,
  Row,
  Screen,
  styles as shared,
} from './ui'

type Opening = Parameters<typeof openCheckout>
type Provider = { page: string; paid: Opening[2]; problem: Opening[3] }

const paidBy = (bill: FamilyBill) => {
  const last = bill.payments[bill.payments.length - 1]
  if (!last) return 'Nothing to pay'
  if (last.kind === 'Concession') return 'Concession on ' + pretty(last.posted)
  return `${last.method === 'Online' ? 'Paid online' : 'Paid by ' + (last.method ?? 'cash').toLowerCase()} on ${pretty(last.posted)}`
}

export function FeesScreen() {
  const { family, child, parent, today } = usePhone()
  const store = useStore()
  const { data, error, reload } = useData<FamilyBills>('portal/bills')
  // The bills of every child, because a parent pays for all of them at once.
  const children = family.children.map((x) => ({
    ...x,
    bills: data?.find((y) => y.id === x.id)?.bills ?? [],
  }))
  const several = parent && children.length > 1
  const bills = children.flatMap((x) => x.bills)
  const payer = children.filter((x) => x.relationship && x.active)
  // The receipt arrives as an alert and Home shows what is left, so everything that is open loads again.
  const [provider, setProvider] = useState<Provider>()
  const pay = usePayment(
    bills,
    (bill) => payer.some((x) => x.bills.includes(bill)),
    store.refresh,
    installed
      ? async (order, about, paid, problem) =>
          setProvider({ page: checkoutPage(order, about), paid, problem })
      : undefined,
  )
  function leaveProvider() {
    setProvider(undefined)
    // A bank's page may not say that it finished. The provider tells the school's server itself, a moment later.
    void store.refresh()
    setTimeout(() => void store.refresh(), 5000)
  }
  const { open, chosen, total, due, checkout, paid } = pay
  const canPay = payer.length > 0 && pay.online
  const settled = children.flatMap((x) =>
    x.bills.filter((bill) => !bill.outstanding).map((bill) => ({ bill, name: firstName(x.name) })),
  )
  // The bills are settled by the time the tick shows, so the names are kept from before.
  const [names, setNames] = useState('')
  const first = open.map((x) => x.due).sort()[0]
  const left = first ? daysBetween(today, first) : 0
  if (!data)
    return (
      <Screen title="Fees">
        <Pending error={error} reload={reload} />
      </Screen>
    )
  return (
    <Screen
      title="Fees"
      sub={
        (several ? 'All children, ' : parent ? firstName(child.name) + ', ' : '') +
        (open.length ? count(open.length, 'bill') + ' to pay' : 'nothing to pay')
      }
    >
      {!bills.length && <Empty icon="fees">No fee bills yet.</Empty>}
      {open.length > 0 && (
        <Card label="To pay">
          <View style={styles.pair}>
            <Small>{left < 0 ? `Was due ${shortDay(first)}` : `Due by ${shortDay(first)}`}</Small>
            <Pill tone={left < 0 ? 'bad' : 'warn'}>
              {left < 0 ? 'Overdue' : left ? count(left, 'day') + ' left' : 'Due today'}
            </Pill>
          </View>
          <Txt size={36} weight={800} style={styles.sum}>
            {exactMoney(due)}
          </Txt>
          <Problem>{pay.error}</Problem>
          {canPay ? (
            <Button
              disabled={!chosen.length || pay.starting}
              onPress={() => {
                setNames(
                  listed(
                    payer
                      .filter((x) => x.bills.some((bill) => chosen.includes(bill)))
                      .map((x) => firstName(x.name)),
                  ),
                )
                void pay.start()
              }}
            >
              {pay.confirming
                ? 'Checking the payment…'
                : pay.starting
                  ? 'Opening payment…'
                  : `Pay ${exactMoney(total)}`}
            </Button>
          ) : (
            <Note>
              {parent
                ? 'Pay at the school office.'
                : 'A parent pays the fees from their own phone.'}
            </Note>
          )}
        </Card>
      )}
      {children.map((x) => {
        const theirs = x.bills.filter((bill) => bill.outstanding > 0)
        const sum = theirs.reduce((all, bill) => all + bill.outstanding, 0)
        if (!theirs.length) return null
        return (
          <Card
            key={x.id}
            title={several ? firstName(x.name) : 'Bills to pay'}
            aside={several && <Txt weight={700}>{exactMoney(sum)}</Txt>}
          >
            {parent && !x.active && <Note>Pay these at the school office.</Note>}
            <List>
              {theirs.map((bill) => (
                <Bill
                  key={bill.id}
                  bill={bill}
                  today={today}
                  chosen={canPay && payer.includes(x) ? chosen.includes(bill) : undefined}
                  choose={(on) => pay.choose(bill.id, on)}
                />
              ))}
            </List>
          </Card>
        )
      })}
      {settled.length > 0 && (
        <Card title="Paid">
          <List>
            {settled.map(({ bill, name }) => (
              <View key={bill.id}>
                <Row
                  start={<Icon name="fees" />}
                  title={bill.label}
                  sub={joined([several && name, paidBy(bill)])}
                  end={<Txt weight={700}>{exactMoney(bill.amount)}</Txt>}
                />
                <Papers bill={bill} />
              </View>
            ))}
          </List>
        </Card>
      )}
      {provider && (
        <WebPage
          title="Pay fees"
          // The provider knows the school by the address of its website.
          source={{ html: provider.page, baseUrl: serverNow() }}
          told={(text) => {
            const news = checkoutNews(text)
            if (!news) return
            if (news.type === 'closed') return leaveProvider()
            setProvider(undefined)
            if (news.type === 'paid')
              provider.paid({ payment: news.payment, signature: news.signature })
            else provider.problem('Could not open the payment page. Try again.')
          }}
          close={leaveProvider}
        />
      )}
      {(checkout || paid !== undefined) && (
        <Sheet
          label={paid === undefined ? 'Payment' : 'Paid'}
          busy={checkout?.busy}
          close={() => {
            pay.setCheckout(undefined)
            pay.setPaid(undefined)
          }}
        >
          {(dismiss) =>
            checkout ? (
              <>
                <Heading size={22} weight={800}>
                  Practice payment
                </Heading>
                <Txt tone={color.muted}>
                  This school is practising with online payments. No money moves.
                </Txt>
                <Txt size={36} weight={800} style={styles.sum}>
                  {exactMoney(checkout.order.amount)}
                </Txt>
                <Problem>{checkout.error}</Problem>
                <Button disabled={checkout.busy} onPress={() => void pay.simulate('success')}>
                  {checkout.busy ? 'Paying…' : 'Pay (test)'}
                </Button>
                <Button soft disabled={checkout.busy} onPress={() => void pay.simulate('failure')}>
                  Make it fail
                </Button>
              </>
            ) : (
              <>
                <Done title={exactMoney(paid ?? 0) + ' paid'}>
                  Fees for {names}. The receipt is in Alerts.
                </Done>
                <Button onPress={() => dismiss()}>Done</Button>
              </>
            )
          }
        </Sheet>
      )}
    </Screen>
  )
}

function Bill({
  bill,
  today,
  chosen,
  choose,
}: {
  bill: FamilyBill
  today: string
  // Undefined when this person cannot pay.
  chosen?: boolean
  choose: (on: boolean) => void
}) {
  const line = (
    <>
      {chosen !== undefined && (
        <View style={[styles.box, chosen && styles.ticked]}>
          {chosen && <Check size={16} strokeWidth={3.5} color={color.white} />}
        </View>
      )}
      <View style={shared.rowText}>
        <Txt weight={600}>{bill.label}</Txt>
        <Small>
          {bill.due < today ? 'Was due ' : 'Due '}
          {shortDay(bill.due)}
          {bill.paid > 0 && `, ${exactMoney(bill.paid)} already paid`}
        </Small>
      </View>
      <Txt weight={700}>{exactMoney(bill.outstanding)}</Txt>
    </>
  )
  const parts = [
    ...bill.items.map((x) => [x.name, exactMoney(x.amount)]),
    ...bill.payments.map((x) => [
      x.kind === 'Payment' ? 'Paid' : 'Concession',
      '−' + exactMoney(x.amount),
    ]),
  ]
  return (
    <View style={{ paddingBottom: 6 }}>
      {chosen === undefined ? (
        <View style={shared.row}>{line}</View>
      ) : (
        <Press
          fade
          role="checkbox"
          state={{ checked: chosen }}
          onPress={() => choose(!chosen)}
          style={shared.row}
        >
          {line}
        </Press>
      )}
      <Disclosure title="What is in this bill">
        {parts.map(([name, amount], i) => (
          <View key={i} style={styles.pair}>
            <Note style={{ flex: 1 }}>{name}</Note>
            <Note>{amount}</Note>
          </View>
        ))}
      </Disclosure>
      <Papers bill={bill} />
    </View>
  )
}

// The bill and each of its receipts as PDF files.
function Papers({ bill }: { bill: FamilyBill }) {
  const { download, working, problem } = useFeePaper()
  const receipts = bill.payments.filter((x) => x.kind === 'Payment')
  const files = [
    { kind: 'bill' as const, id: bill.id, title: 'Download bill' },
    ...receipts.map((x) => ({
      kind: 'receipt' as const,
      id: x.id,
      title: receipts.length > 1 ? `Receipt, ${shortDay(x.posted)}` : 'Download receipt',
    })),
  ]
  return (
    <>
      <View style={styles.papers}>
        {files.map((x) => (
          <Press
            key={x.id}
            fade
            disabled={!!working}
            onPress={() => void download(x.kind, x.id)}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Txt size={14} weight={600} tone={color.green}>
              {working === x.id ? 'Preparing…' : x.title}
            </Txt>
          </Press>
        ))}
      </View>
      <Problem>{problem}</Problem>
    </>
  )
}

const styles = StyleSheet.create({
  pair: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 3,
  },
  papers: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
  sum: { letterSpacing: -0.7 },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderColor: '#9aa6bc',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ticked: { borderColor: color.green, backgroundColor: color.green },
})
