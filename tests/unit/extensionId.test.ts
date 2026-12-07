import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Chrome derives an unpacked extension's ID from the manifest key: the first 32 hex digits of
// the key's SHA-256, written with a-p. The app registers its native host for that ID only.
const key = JSON.parse(readFileSync('chrome-extension/manifest.json', 'utf8')).key as string
const id = [...createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)]
  .map(d => String.fromCharCode(97 + parseInt(d, 16)))
  .join('')

describe('extension ID', () => {
  it('matches the ID the app allows in its native host manifest', () => {
    const rust = readFileSync('src-tauri/src/native_host.rs', 'utf8')
    expect(rust).toContain(`pub const EXTENSION_ID: &str = "${id}";`)
  })
  it('names the same Firefox ID the app allows in its Firefox manifest', () => {
    const gecko = JSON.parse(readFileSync('chrome-extension/manifest.json', 'utf8')).browser_specific_settings.gecko.id as string
    const rust = readFileSync('src-tauri/src/native_host.rs', 'utf8')
    expect(rust).toContain(`pub const FIREFOX_EXTENSION_ID: &str = "${gecko}";`)
  })
})
