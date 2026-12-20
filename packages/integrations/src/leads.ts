import { fetchFixed, type Account } from './http'

// Reads one Facebook lead ad submission. Uses the school's Meta app token, which needs leads_retrieval.
export async function facebookLead(c: Account, leadgenId: string) {
  if (!/^\d{1,30}$/.test(leadgenId)) throw Error('Invalid lead id')
  const url =
    'https://graph.facebook.com/' +
    c.version +
    '/' +
    leadgenId +
    '?fields=field_data,campaign_name,ad_name,form_id'
  const r = await fetchFixed(url, { headers: { Authorization: 'Bearer ' + c.token } })
  return (await r.json()) as {
    field_data?: { name: string; values?: string[] }[]
    campaign_name?: string
  }
}
