import { type Command } from '@campus/contracts'

export type Modal = {
  kind:
    | 'contact'
    | 'org'
    | 'deal'
    | 'task'
    | 'rule'
    | 'stageTask'
    | 'away'
    | 'reassign'
    | 'hours'
    | 'merge'
    | 'capture'
    | 'bulkStage'
    | 'broadcast'
    | 'campaign'
    | 'sequence'
    | 'visit'
    | 'field'
    | 'template'
    | 'staff'
    | 'preference'
    | 'messaging'
    | 'messageRule'
    | 'testMessage'
  key?: string
  lead?: string
  // Several leads, for reassigning a selection.
  leads?: string[]
}
export type Send = (cmd: Command, msg?: string | ((result: unknown) => string)) => Promise<boolean>
