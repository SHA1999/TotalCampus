import { availableLeads } from '../format'
import { Select, DatePicker } from '@campus/ui'
import { classLabel, dealStages } from '@campus/contracts'
import { day } from '@campus/workspace/lib/format'
import type { EditorModel } from './useEditor'

export function PipelineFields({ model }: { model: EditorModel }) {
  const { kind, data, deal, task, dealStage, setDealStage, lead, agents } = model
  return (
    <>
      {(kind === 'task' || kind === 'deal') && (
        <>
          <label className="full">
            Lead
            <Select
              name="lead"
              required
              disabled={!!lead}
              defaultValue={lead}
              placeholder="Choose a student"
              options={(kind === 'deal' && !lead ? availableLeads(data) : data.enquiries).map(
                (e) => ({
                  value: e.id,
                  label: e.student + ' · ' + classLabel(e.grade) + ' · ' + e.guardian,
                }),
              )}
            />
          </label>
          <label className="full">
            {kind === 'deal' ? 'Deal name' : 'Task title'}
            <input name="title" required defaultValue={deal?.title || task?.title} />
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
            </label>
          )}
        </>
      )}
    </>
  )
}
