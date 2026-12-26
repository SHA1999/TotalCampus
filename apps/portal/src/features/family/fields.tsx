import type { CodeSent } from '@campus/contracts'

export const WhoField = ({ value, change }: { value: string; change: (value: string) => void }) => (
  <label>
    Mobile number, email or Student ID
    <input
      name="who"
      required
      minLength={2}
      maxLength={200}
      value={value}
      onChange={(event) => change(event.target.value)}
      autoComplete="username"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
    />
  </label>
)
export const CodeField = ({ sent }: { sent: CodeSent }) => (
  <>
    <p role="status">{sent.message}</p>
    {sent.preview && (
      <p className="family-sandbox" role="status">
        <strong>Sandbox message</strong> {sent.preview}
      </p>
    )}
    <label>
      Code
      <input
        name="code"
        required
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        data-pattern-message="Enter the six-digit code."
      />
    </label>
  </>
)
