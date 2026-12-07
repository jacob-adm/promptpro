import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ES module without type declarations
import { compare, decode, encode } from '../e2e-app/png.mjs'

// The visual baselines pass or fail on these two rules (docs/architecture/visual.md).
const W = 1000, H = 1000
const image = () => ({ width: W, height: H, rgba: Buffer.alloc(W * H * 4, 255) })
const paint = (img: { rgba: Buffer }, n: number, value: number) => {
  for (let i = 0; i < n; i++) img.rgba.fill(value, i * 4 * 7, i * 4 * 7 + 3) // spread out, R G B only
  return img
}

describe('visual compare rules', () => {
  it('allows up to 8 isolated strongly changed pixels, as thin icon edges produce', () => {
    expect(compare(image(), paint(image(), 8, 0)).same).toBe(true)
    expect(compare(image(), paint(image(), 9, 0)).same).toBe(false)
  })

  it('allows 0.2% of pixels to change mildly, not more', () => {
    expect(compare(image(), paint(image(), 2000, 200)).same).toBe(true)
    expect(compare(image(), paint(image(), 2001, 200)).same).toBe(false)
  })

  it('round-trips an image through encode and decode', () => {
    const img = paint(image(), 50, 10)
    expect(decode(encode(img)).rgba.equals(img.rgba)).toBe(true)
  })
})
