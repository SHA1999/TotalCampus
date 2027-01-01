'use client'
import * as Modal from '@radix-ui/react-dialog'
import * as Alert from '@radix-ui/react-alert-dialog'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from './Button'

// Editors mount on demand, without a Radix Trigger to receive focus on close.
function useReturnFocus() {
  // A field with autoFocus takes the focus before Radix looks, and then it does not call onOpenAutoFocus.
  // So what had the focus is already noted while the dialog renders.
  const [before] = useState(() => (typeof document === 'undefined' ? null : document.activeElement))
  const target = useRef(before)
  return {
    onOpenAutoFocus: () => {
      target.current = document.activeElement
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      if (target.current instanceof HTMLElement) target.current.focus({ preventScroll: true })
    },
  }
}

// The usual dialog holds a short form in 550px. Wide is for tables of lines, records and forms that
// would scroll at that size. Large is for writing or reviewing beside its settings.
export type DialogSize = 'wide' | 'large'

export function Dialog({
  children,
  close,
  title,
  size,
}: {
  children: ReactNode
  close: () => void
  title: string
  size?: DialogSize
}) {
  const focus = useReturnFocus()
  return (
    <Modal.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Modal.Portal>
        <Modal.Overlay className="modal-overlay" />
        <Modal.Content
          className={size ? `modal ${size}` : 'modal'}
          aria-describedby={undefined}
          {...focus}
        >
          <header>
            <Modal.Title>{title}</Modal.Title>
            <Modal.Close className="icon" aria-label="Close">
              <X size={18} />
            </Modal.Close>
          </header>
          {children}
        </Modal.Content>
      </Modal.Portal>
    </Modal.Root>
  )
}

type Question = { title: string; description: string; action: string; destructive?: boolean }

export function useConfirmation() {
  const [question, setQuestion] = useState<Question>()
  const resolve = useRef<((answer: boolean) => void) | null>(null)
  const focus = useReturnFocus()
  useEffect(
    () => () => {
      resolve.current?.(false)
    },
    [],
  )
  function ask(next: Question) {
    return new Promise<boolean>((finish) => {
      resolve.current?.(false)
      resolve.current = finish
      setQuestion(next)
    })
  }
  function finish(answer: boolean) {
    resolve.current?.(answer)
    resolve.current = null
    setQuestion(undefined)
  }
  const confirmation = question && (
    <Alert.Root
      open
      onOpenChange={(open) => {
        if (!open) finish(false)
      }}
    >
      <Alert.Portal>
        <Alert.Overlay className="modal-overlay" />
        <Alert.Content className="modal confirmation" {...focus}>
          <Alert.Title>{question.title}</Alert.Title>
          <Alert.Description>{question.description}</Alert.Description>
          <footer>
            <Alert.Cancel asChild>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Alert.Cancel>
            <Alert.Action asChild>
              <Button
                type="button"
                variant={question.destructive ? 'destructive' : 'default'}
                onClick={() => finish(true)}
              >
                {question.action}
              </Button>
            </Alert.Action>
          </footer>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  )
  return { ask, confirmation }
}
