'use client'
import { useEffect, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button, Dialog, Form, type DialogSize } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { useQuery } from '../../lib/useQuery'
import './finance.css'

export const academicLabel = (year: number) =>
  year + '–' + String((year + 1) % 100).padStart(2, '0')

export const useReport = <T,>(path: string) => useQuery<T>(path)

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
  side,
  size,
  disabled,
  destructive,
}: {
  title: string
  action: string
  close: () => void
  submit: (form: FormData, requestId: string) => Promise<void>
  children: ReactNode
  // Settings that sit beside the content in a large dialog, and below it in any other.
  side?: ReactNode
  size?: DialogSize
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
      size={size}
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
          {side ? (
            // The same elements at every size, so a dialog that grows keeps what was typed.
            <div className="grid finance-grid dialog-panes">
              <div className="dialog-main">{children}</div>
              <div className="dialog-side">{side}</div>
            </div>
          ) : (
            <div className="grid finance-grid">{children}</div>
          )}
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
