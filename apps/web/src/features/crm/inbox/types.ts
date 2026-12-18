import { type Workspace } from '@campus/contracts'
import { Modal, Send } from '@/features/crm/editor/types'

export type Props = { data: Workspace; token: string; send: Send; edit: (m: Modal) => void }
