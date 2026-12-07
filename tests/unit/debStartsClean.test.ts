import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The app loads libxdo (simulated keys) when it starts. Tauri does not add it to the package's dependencies, so
// without this entry the installed app fails to start on a system that does not happen to have the library.
describe('the Linux package', () => {
  it('depends on libxdo3', () => {
    const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
    expect(conf.tauri.bundle.deb.depends).toContain('libxdo3')
  })

  it('is installed and started on a clean system by the Linux gate, after the build, before the gate passes', () => {
    const text = readFileSync('ci/linux/run.sh', 'utf8')
    const clean = text.indexOf('docker run --rm -v promptpro-ci-target:/target:ro ubuntu:22.04')
    expect(clean).toBeGreaterThan(text.indexOf('npx tauri build --bundles deb'))
    expect(text.indexOf('apt-get install -y -qq xvfb dbus-x11 "$deb"')).toBeGreaterThan(clean)
    expect(text).toContain('echo "the installed app did not start" >&2; exit 1')
    expect(text.match(/ALL PASSED/g)).toHaveLength(1)
    expect(text.indexOf('ALL PASSED')).toBeGreaterThan(text.indexOf('the installed app did not start'))
  })
})
