import { dealStages } from '@campus/contracts'
import { day } from '@/lib/format'
import type { EditorModel } from '@/features/crm/editor/useEditor'

export function PipelineFields({ model }: { model: EditorModel }) {
  const { kind, data, deal, task, dealStage, setDealStage, lead, agents, options } = model
  return (
    <>
      {(kind === 'task' || kind === 'deal') && (
        <>
          <label className="full">
            Enquiry
            <select name="lead" required disabled={!!lead} defaultValue={lead || ''}>
              <option value="" disabled>
                Choose a student
              </option>
              {data.enquiries.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.student} · Class {e.grade} · {e.guardian}
                </option>
              ))}
            </select>
          </label>
          <label className="full">
            {kind === 'deal' ? 'Deal name' : 'Task title'}
            <input name="title" required defaultValue={deal?.title || task?.title} />
          </label>
          <label>
            {kind === 'deal' ? 'Expected close' : 'Due date'}
            <input required type="date" name="due" defaultValue={deal?.due || task?.due || day()} />
          </label>
        </>
      )}
      {kind === 'task' && (
        <>
          {agents}
          <label>
            Priority
            <select name="priority" defaultValue={task?.priority || 'Normal'}>
              {options(['High', 'Normal', 'Low'])}
            </select>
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
            <select value={dealStage} onChange={(e) => setDealStage(e.target.value)}>
              {options(dealStages)}
            </select>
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
