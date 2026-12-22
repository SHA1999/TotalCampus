import type { CRMData } from '../records'
import { Modal, Send } from '../editor/types'

export type Props = { data: CRMData; token: string; send: Send; edit: (m: Modal) => void }
