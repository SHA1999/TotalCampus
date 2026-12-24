import { gstRates } from '@campus/contracts'
import { Select } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

// Only a school with a GST number may charge the tax, so others never see the rate.
export const useGst = () => !!useWorkspace().data.letterhead.gstin

export function GstSelect({
  label = 'GST in the price',
  value,
  onChange,
  ...field
}: {
  label?: string
  name?: string
  value?: number
  defaultValue?: number
  onChange?: (rate: number) => void
}) {
  // A rate saved earlier stays in the list.
  const saved = value ?? field.defaultValue ?? 0
  const rates = [...new Set<number>([...gstRates, saved])].sort((a, b) => a - b)
  return (
    <Select
      name={field.name}
      label={label}
      options={rates.map((rate) => ({ value: String(rate), label: rate ? `${rate}%` : 'No GST' }))}
      {...(onChange
        ? { value: String(saved), onChange: (rate: string) => onChange(Number(rate)) }
        : { defaultValue: String(saved) })}
    />
  )
}
