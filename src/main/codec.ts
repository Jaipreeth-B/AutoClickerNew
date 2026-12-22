import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

/**
 * Encrypts macros so that only this app can read them, and rejects any that were altered.
 *
 * The key ships inside the app, so this keeps out casual readers, not someone who takes the
 * app or its source apart. Changing the key makes every existing file and shared code unreadable;
 * if that is ever needed, add a new prefix and keep reading the old one.
 */
const KEY = Buffer.from('d2eabe8bf408262e90bcfae8c09879770cad43399b6e6bf3606a91f3a9e4ef06', 'hex')
const PREFIX = 'ACM1.'
const IV_BYTES = 12
const TAG_BYTES = 16
const MAX_JSON_BYTES = 20_000_000

export type Kind = 'settings' | 'library' | 'macro'

export function encode(kind: Kind, data: unknown): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', KEY, iv, { authTagLength: TAG_BYTES })
  // Binding the kind stops one sort of file from being passed off as another.
  cipher.setAAD(Buffer.from(PREFIX + kind))
  const body = Buffer.concat([cipher.update(deflateRawSync(JSON.stringify(data))), cipher.final()])
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
}

/** Throws if the text is not from this app or was changed. */
export function decode(kind: Kind, text: string): unknown {
  // Chat apps like to wrap long lines.
  const compact = text.replace(/\s+/g, '')
  if (!compact.startsWith(PREFIX)) throw new Error('This is not an AutoClicker macro code.')
  const bytes = Buffer.from(compact.slice(PREFIX.length), 'base64url')
  try {
    const decipher = createDecipheriv('aes-256-gcm', KEY, bytes.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
    decipher.setAAD(Buffer.from(PREFIX + kind))
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
    const body = Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()])
    return JSON.parse(inflateRawSync(body, { maxOutputLength: MAX_JSON_BYTES }).toString('utf8'))
  } catch {
    throw new Error('This macro code is incomplete or was changed. Ask for it again and copy all of it.')
  }
}
