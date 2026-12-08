import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

// macOS draws a menu bar "template" image from its transparency alone. The full-colour app icon is an
// opaque rounded square, so as a template it shows as a solid square. The macOS build therefore uses
// its own image: the mark in black on a transparent background.
const base = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).tauri.systemTray
const mac = JSON.parse(readFileSync('src-tauri/tauri.macos.conf.json', 'utf8')).tauri.systemTray

/** The alpha value of every pixel of an 8-bit RGBA, non-interlaced PNG. */
function alphas(path: string) {
  const png = readFileSync(path)
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
  expect([png[24], png[25], png[28]], '8-bit RGBA, not interlaced').toEqual([8, 6, 0])
  const data: Buffer[] = []
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at)
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(data))
  const out: number[] = []
  for (let y = 0; y < height; y++) {
    expect(raw[y * (width * 4 + 1)], 'rows are stored unfiltered').toBe(0)
    for (let x = 0; x < width; x++) out.push(raw[y * (width * 4 + 1) + 1 + x * 4 + 3])
  }
  return { width, height, alpha: out }
}

describe('the macOS menu bar icon', () => {
  it('is its own template image on macOS, and the app icon elsewhere', () => {
    expect(mac).toEqual({ iconPath: 'icons/tray-template.png', iconAsTemplate: true })
    expect(base.iconPath).toBe('icons/icon.png')
  })

  it('is a mark on a transparent background, not a filled square', () => {
    const { width, height, alpha } = alphas(`src-tauri/${mac.iconPath}`)
    expect(width).toBe(height)
    const at = (x: number, y: number) => alpha[y * width + x]
    for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) expect(at(x, y)).toBe(0)
    const solid = alpha.filter(a => a === 255).length / alpha.length
    const clear = alpha.filter(a => a === 0).length / alpha.length
    expect(solid, 'enough ink to see').toBeGreaterThan(0.1)
    expect(clear, 'mostly background').toBeGreaterThan(0.5)
  })
})
