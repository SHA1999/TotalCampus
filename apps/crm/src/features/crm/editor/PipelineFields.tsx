import { LeadPicker } from './LeadPicker'
import { Select, DatePicker } from '@campus/ui'
import { classLabel, dealStages } from '@campus/contracts'
import { day } from '@campus/workspace/lib/format'
import type { EditorModel } from './useEditor'

export function PipelineFields({ model }: { model: EditorModel }) {
  const { kind, data, deal, task, dealStage, setDealStage, lead, agents } = model
  const enquiry = data.enquiries.find((e) => e.id === lead)
  return (
    <>
      {(kind === 'task' || kind === 'deal') && (
        <>
          <LeadPicker lead={enquiry} free={kind === 'deal'} />
          <label className="full">
            {kind === 'deal' ? 'Deal name' : 'Task title'}
            <input
              name="title"
              required
              maxLength={160}
              defaultValue={
                deal?.title ||
                task?.title ||
                (kind === 'deal' && enquiry
                  ? `${enquiry.student}, ${classLabel(enquiry.grade)} admission`
                  : undefined)
              }
            />
          </label>
          <DatePicker
            label={kind === 'deal' ? 'Expected close' : 'Due date'}
            today={day()}
            required
            name="due"
            defaultValue={deal?.due || task?.due || day()}
          />
        </>
      )}
      {kind === 'task' && (
        <>
          {agents}
          <label>
            Priority
            <Select
              name="priority"
              defaultValue={task?.priority || 'Normal'}
              options={['High', 'Normal', 'Low']}
            />
          </label>
        </>
      )}
      {kind === 'deal' && (
        <>
          <label>
            Value (₹)
            <input
              type="number"
              name="amount"
              min="0"
              step="0.01"
              required
              defaultValue={deal ? deal.amount / 100 : undefined}
            />
          </label>
          <label>
            Deal stage
            <Select value={dealStage} onChange={setDealStage} options={dealStages} />
          </label>
          <label>
            Probability (%)
            <input
              type="number"
              name="probability"
              min="0"
              max="100"
              required
              defaultValue={deal?.probability ?? 50}
            />
          </label>
          {dealStage === 'Lost' && (
            <label className="full">
              Reason for loss
              <input name="reason" required defaultValue={deal?.reason} />
              <small>The lead is closed as Lost with this reason.</small>
            </label>
          )}
        </>
      )}
    </>
  )
}
