// A release file: the text that was signed and its signature. Everything that reads one uses this file.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'

const version = /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/
const image = /^[a-z0-9][a-z0-9.:/_-]*@sha256:[0-9a-f]{64}$/

export function signRelease(manifest, privateKey) {
  const text = JSON.stringify(manifest)
  const signature = sign(null, Buffer.from(text), createPrivateKey(privateKey))
  return { manifest: text, signature: signature.toString('base64url') }
}
// A school gets the image without the owner portal. Only a server with the owner portal, or with every app, takes
// the other one. Older releases have one image for both.
export const imageOf = (release, apps) =>
  (!apps?.length || apps.includes('Platform')) && release.company ? release.company : release.image

// Returns what the release says, but only when the company's key signed exactly this text.
export function readRelease({ manifest, signature }, publicKey) {
  const key = createPublicKey(publicKey)
  if (key.asymmetricKeyType !== 'ed25519') throw Error('The release key is not an Ed25519 key.')
  if (!verify(null, Buffer.from(manifest), key, Buffer.from(signature, 'base64url')))
    throw Error('The release is not signed with the release key of this server.')
  const said = JSON.parse(manifest)
  const whole = (n) => Number.isInteger(n) && n > 0
  if (
    !version.test(said.version) ||
    !image.test(said.image) ||
    (said.company !== undefined && !image.test(said.company)) ||
    !whole(said.migration) ||
    !whole(said.oldest) ||
    said.oldest > said.migration
  )
    throw Error('The release file is not complete.')
  return said
}
