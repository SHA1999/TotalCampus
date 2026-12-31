import { useState } from 'react'
import {
  inIndia,
  keepChoices,
  storeKind,
  storeKinds,
  storeNames,
  type ServerBackup,
  type StoreCommand,
  type StoreKind,
} from '@campus/contracts'
import { Select } from '@campus/ui'

type Known = Pick<ServerBackup, 'kind' | 'region' | 'account' | 'endpoint' | 'bucket'>
const other = 'other-region'

// Where something is kept, at any provider that speaks the S3 protocol. `name` keeps two of these on one form
// apart, and `what` says in the labels what it is for.
export function StoreFields({ name, what, known }: { name: string; what: string; known?: Known }) {
  const [kind, setKind] = useState<StoreKind>(known?.kind ?? 'aws')
  const regionsOf = (k: StoreKind) => storeKind(k).regions
  const [region, setRegion] = useState(
    known
      ? regionsOf(known.kind).some((r) => r.value === known.region)
        ? known.region
        : other
      : regionsOf('aws')[0].value,
  )
  const { account, regions } = storeKind(kind)
  const same = known?.kind === kind
  const label = (text: string) => `${text} for the ${what}`
  const typed = !regions.length ? kind === 'other' : region === other
  return (
    <>
      <label>
        {label('Provider')}
        <Select
          label={label('Provider')}
          value={kind}
          onChange={(next) => {
            setKind(next as StoreKind)
            setRegion(regionsOf(next as StoreKind)[0]?.value ?? '')
          }}
          options={storeNames.map((value) => ({ value, label: storeKinds[value].name }))}
        />
        <input type="hidden" name={name + '-kind'} value={kind} />
        <small>
          {inIndia({ kind, region })
            ? 'The data stays in India.'
            : kind === 'cloudflare'
              ? 'Cloudflare does not promise that the data stays in India.'
              : kind === 'other' || region === other
                ? 'Ask the provider where the data is.'
                : 'The data leaves India.'}
        </small>
      </label>
      {regions.length > 0 && (
        <label>
          {label('Region')}
          <Select
            label={label('Region')}
            value={region}
            onChange={setRegion}
            options={[
              ...regions.map((r) => ({ value: r.value, label: `${r.label} (${r.value})` })),
              { value: other, label: 'Another region' },
            ]}
          />
          {region !== other && <input type="hidden" name={name + '-region'} value={region} />}
        </label>
      )}
      {kind === 'other' && (
        <label>
          {label('Store address')}
          <input
            name={name + '-endpoint'}
            type="url"
            required
            maxLength={200}
            placeholder="https://s3.example.com"
            defaultValue={same ? known.endpoint : ''}
            autoComplete="off"
          />
        </label>
      )}
      {typed && (
        <label>
          {label(kind === 'other' ? 'Region, if it has one,' : 'Region code')}
          <input
            name={name + '-region'}
            required={kind !== 'other'}
            maxLength={40}
            pattern="[a-z0-9\-]*"
            data-pattern-message="Enter the region as the provider writes it, such as ap-south-1."
            placeholder={kind === 'other' ? 'us-east-1' : undefined}
            defaultValue={same ? known.region : ''}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      )}
      {account && (
        <label>
          {label(account.label)}
          <input
            key={kind}
            name={name + '-account'}
            required
            pattern={account.pattern}
            data-pattern-message={account.hint}
            defaultValue={same ? known.account : ''}
            autoComplete="off"
            spellCheck={false}
          />
          <small>{account.hint}</small>
        </label>
      )}
      <label>
        {label('Bucket')}
        <input
          name={name + '-bucket'}
          required
          maxLength={63}
          pattern="[a-z0-9][a-z0-9.\-]{1,61}[a-z0-9]"
          data-pattern-message="A bucket name has 3 to 63 small letters, digits and dashes."
          defaultValue={known?.bucket}
          autoComplete="off"
          spellCheck={false}
        />
        <small>Make a private one first, only for this school.</small>
      </label>
      <label>
        {label('Access key')}
        <input
          name={name + '-access'}
          required={!known}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
        />
        {known && <small>Leave both keys empty to keep the ones it has.</small>}
      </label>
      <label>
        {label('Secret key')}
        <input
          name={name + '-secret'}
          type="password"
          required={!known}
          maxLength={200}
          autoComplete="off"
        />
      </label>
    </>
  )
}
export function KeepDays({ days = 30 }: { days?: number }) {
  const [keep, setKeep] = useState(String(days))
  return (
    <label>
      Go back as far as
      <Select
        label="Go back as far as"
        value={keep}
        onChange={setKeep}
        options={keepChoices.map((n) => ({
          value: String(n),
          label: n === 365 ? 'A year' : `${n} days`,
        }))}
      />
      <input type="hidden" name="keepDays" value={keep} />
    </label>
  )
}
export function storeFrom(form: FormData, name: string): StoreCommand {
  const field = (key: string) => String(form.get(`${name}-${key}`) ?? '').trim()
  return {
    kind: field('kind') as StoreKind,
    region: field('region'),
    account: field('account'),
    endpoint: field('endpoint'),
    bucket: field('bucket'),
    accessKey: field('access'),
    secretKey: field('secret'),
  }
}
export const backupFrom = (form: FormData) => ({
  ...storeFrom(form, 'backups'),
  keepDays: Number(form.get('keepDays')),
})
