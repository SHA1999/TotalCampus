import { type Interaction } from '@campus/contracts'
import { Props } from '@/features/crm/inbox/types'
import { FileItem } from '@/features/crm/inbox/FileItem'
import { Upload } from '@/features/crm/inbox/Upload'

export function Recording({
  item,
  data,
  send,
  token,
}: Omit<Props, 'edit'> & { item: Interaction }) {
  const file = data.crm.media.find((x) => x.call_id === item.id)
  if (file)
    return <FileItem file={file} token={token} send={send} admin={data.crm.role === 'Admin'} />
  if (
    item.status === 'Completed' &&
    data.crm.role !== 'Viewer' &&
    data.crm.contacts.find((c) => c.lead === item.lead)?.consent
  )
    return <Upload lead={item.lead} call={item.id} send={send} />
  return null
}
