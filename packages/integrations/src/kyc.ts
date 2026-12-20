// Identity and document verification providers. The sandbox stands in for an authorised provider
// (for example a DigiLocker partner) and answers deterministically, so checks can be tested.
export type KycRequest = {
  kind: string
  identityNumber: string
  name: string
  birthDate: string
  sha256: string
}
export type KycResult = { result: 'Pass' | 'Fail' | 'Review'; detail: string; reference: string }
export type KycProvider = { name: string; verify(request: KycRequest): Promise<KycResult> }

export function sandboxKyc(): KycProvider {
  return {
    name: 'Sandbox',
    async verify(r) {
      const reference = 'kyc_sbx_' + r.sha256.slice(0, 12)
      if (!r.identityNumber)
        return {
          result: 'Review',
          detail: 'No identity number was given to match the document.',
          reference,
        }
      if (r.identityNumber.endsWith('0000'))
        return {
          result: 'Fail',
          detail: 'The provider could not match the identity number.',
          reference,
        }
      if (r.identityNumber.endsWith('9999'))
        throw Error('The verification provider did not answer.')
      return { result: 'Pass', detail: 'Matched by the sandbox provider.', reference }
    },
  }
}
