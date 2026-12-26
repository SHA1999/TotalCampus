'use client'
import { useEffect, useState } from 'react'
import { Button, Form } from '@campus/ui'
import { request as send } from '@campus/api-client'
import { FamilyFrame, staffLink } from './FamilyFrame'
import { useSubmit } from './useSubmit'
import { rememberedSchool } from './school'

// Keycloak serves every school at one address, so a family that comes from there says which one is theirs.
export function FindSchoolPage() {
  const [request, setRequest] = useState('')
  const { busy, error, submit } = useSubmit()
  const open = (school: string, asked: string) =>
    window.location.replace(
      '/family/' + school + (asked ? '?' + new URLSearchParams({ request: asked }) : ''),
    )
  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    const asked = query.get('request') ?? ''
    setRequest(asked)
    const known = rememberedSchool()
    if (known && !query.has('change')) open(known, asked)
  }, [])
  return (
    <FamilyFrame title="Which school?">
      <Form
        onSubmit={submit(async (field) => {
          const code = encodeURIComponent(field('code').trim())
          const { school } = await send<{ school: string }>('public/family/find/' + code)
          open(school, request)
        })}
      >
        <div className="family-fields">
          <label>
            School code
            <input name="code" required autoFocus autoCapitalize="characters" maxLength={20} />
            <small>The school gives you this code, for example on a letter or a message.</small>
          </label>
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button disabled={busy}>{busy ? 'Finding…' : 'Continue'}</Button>
        </footer>
      </Form>
      {request && (
        <p className="family-foot">
          <a href={staffLink(request)}>I work at a school</a>
        </p>
      )}
    </FamilyFrame>
  )
}
