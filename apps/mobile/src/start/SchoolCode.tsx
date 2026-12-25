import { useState } from 'react'
import { Platform, View } from 'react-native'
import { schoolCode, type SchoolEntry } from '@campus/contracts'
import { Button, Field, Note, TextButton } from '../screens/basics'
import { Card, Disclosure, Problem, styles, useAction } from '../screens/ui'
import { fonts } from '../theme'
import { findSchool, testBuild } from './server'
import { OtherSchools } from './SchoolsCard'
import { Welcome } from './Welcome'

export function SchoolCode({
  home,
  setHome,
  choose,
  others,
  openSchool,
  back,
}: {
  home: string
  setHome: (address: string) => void
  choose: (school: SchoolEntry) => Promise<void>
  others: SchoolEntry[]
  openSchool: (code: string) => Promise<void>
  // Back to the school that is open, while someone adds another.
  back?: () => void
}) {
  const [text, setText] = useState('')
  const { busy, problem, setProblem, run } = useAction()
  const submit = () => {
    const code = schoolCode.safeParse(text)
    if (!code.success) return setProblem(code.error.issues[0].message)
    void run(async () => choose(await findSchool(code.data, home)))
  }
  return (
    <Welcome
      title={back ? 'Add another school' : 'Find your school'}
      sub="Enter the code from your school"
    >
      <Card label="Your school" style={{ gap: 16 }}>
        <Field
          start
          label="School code"
          value={text}
          onChangeText={setText}
          onSubmitEditing={submit}
          maxLength={10}
          placeholder="MAPLE"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect={false}
          spellCheck={false}
          enterKeyHint="go"
          style={{
            minHeight: 64,
            fontFamily: fonts[700],
            fontSize: 26,
            letterSpacing: 3.6,
            textAlign: 'center',
            // Android repeats typed letters in a field with textTransform. Its keyboard gives capitals.
            textTransform: Platform.OS === 'web' ? 'uppercase' : 'none',
          }}
        />
        <Problem>{problem}</Problem>
        <Button disabled={busy} onPress={submit}>
          {busy ? 'Looking…' : 'Continue'}
        </Button>
        {back && (
          <TextButton style={{ alignSelf: 'center' }} onPress={back}>
            Cancel
          </TextButton>
        )}
      </Card>
      <OtherSchools {...{ others, openSchool }} />
      <Note style={[styles.center, { paddingHorizontal: 14 }]}>
        The school office gives you the code. You enter it once on each phone.
      </Note>
      {testBuild && <TestServer home={home} setHome={setHome} />}
    </Welcome>
  )
}

// Only in test builds, so one test file works with any server.
function TestServer({ home, setHome }: { home: string; setHome: (address: string) => void }) {
  const [typed, setTyped] = useState(home)
  const [problem, setProblem] = useState('')
  const change = () => {
    const text = typed.trim().replace(/\/+$/, '')
    const address = /^https?:/i.test(text) ? text : 'https://' + text
    // Phones refuse other plain http addresses.
    if (!/^(https:\/\/[^/\s]+|http:\/\/127\.0\.0\.1(:\d+)?)$/i.test(address))
      return setProblem('Enter an https address, or http://127.0.0.1:3000 over USB.')
    setProblem('')
    setHome(address)
  }
  return (
    <Card label="Test build">
      <Disclosure title="Test build: change the server">
        <View style={{ gap: 14, marginTop: 10 }}>
          <Field
            start
            label="Server address"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect={false}
            value={typed}
            onChangeText={setTyped}
          />
          <Problem>{problem}</Problem>
          <Button soft onPress={change}>
            Use this server
          </Button>
          <Note role="status">Now using {home}</Note>
        </View>
      </Disclosure>
    </Card>
  )
}
