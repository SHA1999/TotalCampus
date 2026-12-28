import { useRef, useState } from 'react'
import { View, type TextInputInstance } from 'react-native'
import { request } from '@campus/api-client'
import type { AppSettings, SchoolEntry, SignInResult } from '@campus/contracts'
import { Button, Field, Note, Small, TextButton, Txt } from '../screens/basics'
import { Card, Initial, Problem, styles } from '../screens/ui'
import { installed } from '../theme'
import { WebPage } from '../web/WebPage'
import { returned, type ShowSignIn } from './device'
import { OtherSchools } from './SchoolsCard'
import { signInHere } from './server'
import { Welcome } from './Welcome'

export function SignIn({
  school,
  settings,
  notice,
  setNotice,
  begin,
  enter,
  change,
  others,
  openSchool,
}: {
  school: SchoolEntry
  settings: AppSettings
  notice: string
  setNotice: (text: string) => void
  // Opens the school's sign-in page.
  begin: (show?: ShowSignIn) => Promise<void>
  enter: (token: string) => Promise<void>
  change: () => Promise<void>
  others: SchoolEntry[]
  openSchool: (code: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [page, setPage] = useState<{ url: string; done: (address?: string) => void }>()
  const second = useRef<TextInputInstance>(null)
  async function attempt(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      await work()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const show: ShowSignIn = (url) =>
    new Promise((resolve) =>
      setPage({
        url,
        done: (address) => {
          setPage(undefined)
          resolve(address)
        },
      }),
    )
  // The built-in sign-in of a demo on this computer.
  function submit() {
    if (!login.trim() || !password) return setNotice('Enter your username and password.')
    void attempt(async () => {
      const result = await request<SignInResult>('login', undefined, {
        code: school.code,
        login: login.trim(),
        password,
        ...(installed && { app: true }),
      })
      if (!('token' in result))
        throw Error('This demo account uses two-step sign-in. Open it on the website.')
      await enter(result.token)
    })
  }
  return (
    <Welcome title={school.name} sub="Sign in with your school account">
      <Card label="Sign in" style={{ gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Initial name={school.name} />
          <View style={styles.rowText}>
            <Txt weight={600}>{school.name}</Txt>
            <Small>Code {school.code}</Small>
          </View>
          <TextButton style={{ alignSelf: 'center' }} onPress={() => void change()}>
            Change
          </TextButton>
        </View>
        {settings.signIn === 'local' ? (
          <>
            <Field
              start
              label="Username, mobile number or email"
              value={login}
              onChangeText={setLogin}
              onSubmitEditing={() => second.current?.focus()}
              submitBehavior="submit"
              enterKeyHint="next"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
            />
            <Field
              start
              ref={second}
              label="Password"
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={submit}
              enterKeyHint="go"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
            />
            <Problem>{notice}</Problem>
            <Button disabled={busy} onPress={submit}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </>
        ) : (
          <>
            <Txt size={15.5}>
              {signInHere
                ? 'Your school’s sign-in page opens next. It brings you back here.'
                : 'Your school’s sign-in page opens in the browser. It brings you back here.'}
            </Txt>
            <Problem>{notice}</Problem>
            <Button
              disabled={busy}
              onPress={() => void attempt(() => begin(signInHere ? show : undefined))}
            >
              Sign in
            </Button>
          </>
        )}
      </Card>
      <OtherSchools {...{ others, openSchool }} />
      <Note style={[styles.center, { paddingHorizontal: 14 }]}>
        {settings.signIn === 'local'
          ? 'Forgot your password or have no sign-in? Ask the school office.'
          : 'Students and parents can sign in with a mobile number, email or Student ID. No sign-in yet? Ask the school office.'}
      </Note>
      {page && (
        <WebPage
          title="Sign in"
          source={{ uri: page.url }}
          leave={(url) => {
            if (!returned(url)) return false
            page.done(url)
            return true
          }}
          close={() => page.done()}
        />
      )}
    </Welcome>
  )
}
