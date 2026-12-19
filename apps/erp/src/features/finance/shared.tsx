'use client'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button, Dialog, Form } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import './finance.css'

export const academicLabel = (year: number) =>
  year + '–' + String((year + 1) % 100).padStart(2, '0')

// Loads a finance report and ignores an answer that arrives after a newer request.
export function useReport<T>(path: string) {
  const { token } = useWorkspace()
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const step = useRef(0)
  const reload = useCallback(async () => {
    const current = ++step.current
    try {
      const result = await request<T>(path, token)
      if (current !== step.current) return
      setData(result)
      setError('')
    } catch (err) {
      if (current === step.current) setError((err as Error).message)
    }
  }, [path, token])
  useEffect(() => {
    void reload()
    return () => {
      step.current++
    }
  }, [reload])
  return { data, error, reload }
}

export function useNotice() {
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  const toast = notice && (
    <div className="toast" role="status">
      <Check size={16} aria-hidden />
      {notice}
    </div>
  )
  return { setNotice, toast }
}

// Rupees as typed, converted to whole paise.
export const toPaise = (rupees: FormDataEntryValue | string | null) =>
  Math.round(Number(rupees || 0) * 100)
export const toRupees = (paise: number) => String(paise / 100)
export const rupeeInput = {
  inputMode: 'decimal',
  pattern: '\\d{1,9}(\\.\\d{1,2})?',
  'data-pattern-message': 'Enter an amount in rupees, such as 1500 or 1500.50.',
  autoComplete: 'off',
} as const

export function ActionDialog({
  title,
  action,
  close,
  submit,
  children,
  disabled,
  destructive,
}: {
  title: string
  action: string
  close: () => void
  submit: (form: FormData, requestId: string) => Promise<void>
  children: ReactNode
  disabled?: boolean
  destructive?: boolean
}) {
  // Reusing the ID on a retry stops a lost response from posting twice.
  const [requestId] = useState(() => crypto.randomUUID())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  return (
    <Dialog
      title={title}
      close={() => {
        if (!saving) close()
      }}
    >
      <Form
        onSubmit={async (event) => {
          event.preventDefault()
          if (saving) return
          const form = new FormData(event.currentTarget)
          setSaving(true)
          setError('')
          try {
            await submit(form, requestId)
          } catch (err) {
            setError((err as Error).message)
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid finance-grid">{children}</div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button variant={destructive ? 'destructive' : 'default'} disabled={saving || disabled}>
            {saving ? 'Saving…' : action}
          </Button>
        </footer>
      </Form>
    </Dialog>
  )
}

export function ReasonDialog({
  title,
  action,
  copy,
  path,
  close,
  done,
}: {
  title: string
  action: string
  copy: string
  path: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={title}
      action={action}
      close={close}
      destructive
      submit={async (form, requestId) => {
        await request(path, token, { requestId, reason: form.get('reason') })
        done()
      }}
    >
      <p className="full finance-copy">{copy}</p>
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} />
      </label>
    </ActionDialog>
  )
}
