import { useEffect, useRef, useState } from 'react'
import { AppState, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUp } from './glyphs'
import {
  requestProgress,
  type Conversation,
  type MessageCommand,
  type MessageContact,
  type Messages,
  type ThreadCommand,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { when } from '@campus/workspace/lib/format'
import { color, fonts, lifted } from '../theme'
import { Button, Field, Fill, Heading, Press, Small, Txt } from './basics'
import { firstName, joined, usePhone } from './phone'
import { Sheet } from './Sheet'
import { useData, useToken } from './store'
import {
  Card,
  Chips,
  Empty,
  Initial,
  List,
  Pending,
  Pill,
  Problem,
  Row,
  Screen,
  useAction,
} from './ui'

const office = 'office'

export function MessagesScreen() {
  const { family, child, parent, go } = usePhone()
  const several = parent && family.children.length > 1
  const { data, error, reload } = useData<Messages>('messages')
  const [writing, setWriting] = useState(false)
  const threads = data?.threads ?? []
  return (
    <Screen title="Messages" sub={'About ' + (several ? 'your children' : firstName(child.name))}>
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          {threads.length ? (
            <Card label="Conversations">
              <List>
                {threads.map((x) => (
                  <Row
                    key={x.id}
                    start={<Initial name={x.staffName} />}
                    title={x.subject}
                    sub={joined(
                      [
                        joined([
                          requestProgress(x),
                          x.staffName,
                          several && 'about ' + firstName(x.student),
                        ]),
                        x.last,
                      ],
                      ': ',
                    )}
                    end={
                      x.unread ? (
                        <Pill tone="solid">New</Pill>
                      ) : (
                        <Small size={12.5} style={{ alignSelf: 'flex-start' }}>
                          {when(x.updated).split(',')[0]}
                        </Small>
                      )
                    }
                    open={() => go('chat', x.id)}
                  />
                ))}
              </List>
            </Card>
          ) : (
            <Empty icon="messages">
              {parent ? 'No messages yet.' : 'Messages are between the school and parents.'}
            </Empty>
          )}
          {parent && <Button onPress={() => setWriting(true)}>New message</Button>}
        </>
      )}
      {writing && <NewMessage close={() => setWriting(false)} />}
    </Screen>
  )
}

function NewMessage({ close }: { close: () => void }) {
  const { family, child: shown, go, toast } = usePhone()
  const children = family.children.filter((x) => x.active || x.id === shown.id)
  const [about, setAbout] = useState(shown.id)
  const child = children.find((x) => x.id === about) ?? shown
  const token = useToken()
  const { data: contacts } = useData<MessageContact[]>(`portal/students/${child.id}/contacts`)
  const threads = useData<Messages>('messages')
  const [ids] = useState(() => ({ id: crypto.randomUUID(), messageId: crypto.randomUUID() }))
  const [to, setTo] = useState(office)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const { busy, problem, setProblem, run } = useAction()
  const people = [
    { login: office, name: 'School office', subjects: '' },
    ...(contacts ?? []).map((x) => ({ login: x.login, name: x.name, subjects: x.subjects })),
  ]
  const send = (dismiss: (then: () => void) => void) => {
    if (subject.trim().length < 3) return setProblem('Enter a subject, in 3 letters or more.')
    if (!body.trim()) return setProblem('Write your message.')
    void run(async () => {
      await request('messages', token, {
        ...ids,
        studentId: child.id,
        guardianId: null,
        staff: to === office ? null : to,
        subject,
        body,
      } satisfies ThreadCommand)
      await threads.reload()
      dismiss(() => {
        toast('Message sent')
        go('chat', ids.id)
      })
    })
  }
  return (
    <Sheet
      label="New message"
      close={close}
      busy={busy}
      unsaved={!!(subject.trim() || body.trim()) && 'this message'}
    >
      {(dismiss) => (
        <>
          <Heading size={22} weight={800}>
            New message
          </Heading>
          {children.length > 1 && (
            <View role="group" aria-label="About" style={{ gap: 6 }}>
              <Txt size={13.5} weight={600} tone={color.muted}>
                About
              </Txt>
              <Chips
                value={child.id}
                choose={(id) => {
                  setAbout(id)
                  // Another child has other teachers.
                  setTo(office)
                }}
                options={children.map((x) => ({ value: x.id, label: firstName(x.name) }))}
              />
            </View>
          )}
          <View role="radiogroup" aria-label="To" style={{ gap: 6 }}>
            <Txt size={13.5} weight={600} tone={color.muted}>
              To
            </Txt>
            {people.map((x) => {
              const on = x.login === to
              const label = joined([x.name, x.subjects])
              return (
                <Press
                  key={x.login}
                  fade
                  role="radio"
                  aria-label={label}
                  state={{ checked: on }}
                  onPress={() => setTo(x.login)}
                  style={[styles.person, on && styles.chosen]}
                >
                  <Txt weight={on ? 700 : 500} style={{ flex: 1 }}>
                    {label}
                  </Txt>
                  <View style={[styles.radio, on && styles.radioOn]} />
                </Press>
              )
            })}
          </View>
          <Field label="Subject" maxLength={120} value={subject} onChangeText={setSubject} />
          <Field label="Message" multiline maxLength={2000} value={body} onChangeText={setBody} />
          <Problem>{problem}</Problem>
          <Button disabled={busy} onPress={() => send(dismiss)}>
            {busy ? 'Sending…' : 'Send message'}
          </Button>
        </>
      )}
    </Sheet>
  )
}

const refresh = 20000
export function ChatScreen() {
  const { id: threadId, parent } = usePhone()
  const token = useToken()
  const path = 'messages/' + encodeURIComponent(threadId ?? '')
  const threads = useData<Messages>('messages')
  const { data, error, reload } = useData<Conversation>(path)
  const [draft, setDraft] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const { busy, problem, run } = useAction()
  const { bottom } = useSafeAreaInsets()
  const scroller = useRef<ScrollViewInstance>(null)
  const seen = useRef(0)
  const thread = threads.data?.threads.find((x) => x.id === threadId)
  const total = data?.messages.length ?? 0
  // Opening a conversation marks it read, so the list needs its new state.
  useEffect(() => {
    if (total) void threads.reload()
  }, [total])
  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void reload()
    }, refresh)
    return () => clearInterval(timer)
  }, [reload])
  // The newest message is at the bottom.
  const grown = () => {
    if (!total || total === seen.current) return
    scroller.current?.scrollToEnd({ animated: seen.current > 0 })
    seen.current = total
  }
  const send = () => {
    if (!draft.trim()) return
    void run(async () => {
      await request(path, token, { id, body: draft } satisfies MessageCommand)
      setDraft('')
      // A retry keeps the same ID, so a reply cannot post twice.
      setId(crypto.randomUUID())
      await reload()
    })
  }
  return (
    <Screen
      title={thread?.subject ?? 'Conversation'}
      sub={
        thread &&
        joined([`${thread.staffName}, about ${firstName(thread.student)}`, requestProgress(thread)])
      }
      scroller={scroller}
      onGrow={grown}
      foot={
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 + bottom, gap: 8 }}>
          {parent && (
            <>
              <Problem>{problem}</Problem>
              <View style={styles.reply}>
                <TextInput
                  aria-label="Write a reply"
                  placeholder="Write a reply"
                  placeholderTextColor="#5f6c85"
                  selectionColor={color.green}
                  multiline
                  maxLength={2000}
                  value={draft}
                  onChangeText={setDraft}
                  style={styles.draft}
                />
                <Press
                  aria-label="Send"
                  disabled={busy || !draft.trim()}
                  onPress={send}
                  style={styles.send}
                >
                  <Fill />
                  <ArrowUp size={20} strokeWidth={2.6} color={color.white} />
                </Press>
              </View>
            </>
          )}
        </View>
      }
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <View role="list" aria-label="Messages" style={styles.chat}>
          {data.messages.map((x) => (
            <View
              key={x.id}
              role="listitem"
              style={[styles.message, x.mine && { alignSelf: 'flex-end', alignItems: 'flex-end' }]}
            >
              <View style={[styles.bubble, x.mine && styles.mine]}>
                <Txt tone={x.mine ? color.white : color.text}>{x.body}</Txt>
              </View>
              <Small size={12.5} style={{ paddingHorizontal: 6 }}>
                {x.mine ? '' : x.author + ', '}
                {when(x.created)}
              </Small>
            </View>
          ))}
        </View>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  person: {
    minHeight: 48,
    paddingHorizontal: 15,
    gap: 10,
    borderWidth: 1,
    borderColor: color.field,
    borderRadius: 18,
  },
  chosen: { borderColor: color.green, backgroundColor: color.tint },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#9aa6bc' },
  radioOn: { borderWidth: 6, borderColor: color.green, backgroundColor: color.white },
  chat: { gap: 12, paddingTop: 52 },
  message: { maxWidth: '84%', alignSelf: 'flex-start', alignItems: 'flex-start', gap: 4 },
  bubble: {
    paddingVertical: 11,
    paddingHorizontal: 15,
    borderRadius: 20,
    borderBottomLeftRadius: 5,
    backgroundColor: color.white,
    boxShadow: '0px 6px 18px rgba(15, 27, 51, 0.06)',
  },
  mine: { borderBottomLeftRadius: 20, borderBottomRightRadius: 5, backgroundColor: color.green },
  reply: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 6,
    paddingLeft: 18,
    borderRadius: 30,
    backgroundColor: color.white,
    boxShadow: lifted,
  },
  draft: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    paddingVertical: 12,
    color: color.text,
    fontFamily: fonts[400],
    fontSize: 16,
    outlineWidth: 0,
  },
  send: { width: 48, height: 48, borderRadius: 24 },
})
