import { type Interaction } from '@campus/contracts'
import { Props } from './types'
import { FileItem } from './FileItem'
import { Upload } from './Upload'

export function Recording({
  item,
  data,
  send,
  token,
}: Omit<Props, 'edit'> & { item: Interaction }) {
  const file = data.crm.media.find((x) => x.call_id === item.id)
  if (file)
    return <FileItem file={file} token={token} send={send} admin={data.permissions.crmAdmin} />
  if (
    item.status === 'Completed' &&
    data.crm.role !== 'Viewer' &&
    data.crm.contacts.find((c) => c.lead === item.lead)?.consent
  )
    return <Upload lead={item.lead} call={item.id} send={send} />
  return null
}
