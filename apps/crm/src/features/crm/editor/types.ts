import { type Command } from '@campus/contracts'

export type Modal = {
  kind: 'contact' | 'org' | 'deal' | 'task' | 'rule' | 'field' | 'template' | 'staff' | 'preference'
  key?: string
  lead?: string
}
export type Send = (cmd: Command, msg?: string) => Promise<boolean>
