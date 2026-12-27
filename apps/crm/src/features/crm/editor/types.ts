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
    | 'support'
    | 'merge'
    | 'capture'
    | 'bulkStage'
    | 'broadcast'
    | 'campaign'
    | 'sequence'
    | 'visit'
    | 'field'
    | 'template'
    | 'answer'
    | 'staff'
    | 'preference'
    | 'messaging'
    | 'messageRule'
  key?: string
  lead?: string
  // Several leads, for reassigning a selection.
  leads?: string[]
  // The topic of a new answer.
  topic?: string
}
export type Send = (cmd: Command, msg?: string | ((result: unknown) => string)) => Promise<boolean>
