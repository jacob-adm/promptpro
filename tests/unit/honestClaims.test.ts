import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// The UI must not promise what the app does not do: the database is plain
// SQLite and nothing is ever sent to other people.
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path)
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : []
  })
}

// The extension ships to users too, so its pages and scripts are held to the same rule.
function extensionSources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return extensionSources(path)
    return /\.(js|html)$/.test(name) ? [path] : []
  })
}

const FALSE_CLAIMS = [/AES/, /encrypted at rest/i, /Shield Active/, /Zero Telemetry/, /share_library/, /Share Library/]

describe('honest claims', () => {
  it.each(FALSE_CLAIMS.map(re => [re.source, re] as const))('no UI source claims %s', (_, re) => {
    const hits = [...sources('src'), ...extensionSources('chrome-extension')].filter(f => re.test(readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
})
