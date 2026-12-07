// Minimal PNG decode/encode and a pixel comparison, so the visual tests need no image library.
// Handles what WebDriver screenshots are: 8-bit RGB or RGBA, not interlaced.
import { deflateSync, inflateSync } from 'node:zlib'

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** Decodes a PNG into { width, height, rgba } (rgba: 4 bytes per pixel). */
export function decode(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG')
  let pos = 8, width, height, depth, type, interlace
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), kind = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      depth = data[8]; type = data[9]; interlace = data[12]
    } else if (kind === 'IDAT') idat.push(data)
    else if (kind === 'IEND') break
    pos += 12 + len
  }
  if (depth !== 8 || ![2, 6].includes(type) || interlace) throw new Error(`unsupported PNG: depth ${depth}, colour type ${type}, interlace ${interlace}`)
  const bpp = type === 6 ? 4 : 3, stride = width * bpp
  const raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const row = out.subarray(y * stride, (y + 1) * stride), up = y ? out.subarray((y - 1) * stride, y * stride) : null
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0, b = up ? up[x] : 0, c = up && x >= bpp ? up[x - bpp] : 0
      let p
      if (f === 0) p = 0
      else if (f === 1) p = a
      else if (f === 2) p = b
      else if (f === 3) p = (a + b) >> 1
      else { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      row[x] = (src[x] + p) & 255
    }
  }
  if (bpp === 4) return { width, height, rgba: out }
  const rgba = Buffer.alloc(width * height * 4)
  for (let i = 0, j = 0; i < out.length; i += 3, j += 4) { rgba[j] = out[i]; rgba[j + 1] = out[i + 1]; rgba[j + 2] = out[i + 2]; rgba[j + 3] = 255 }
  return { width, height, rgba }
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
function chunk(kind, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(kind, 'ascii'), data])
  let c = -1; for (const byte of body) c = CRC[(c ^ byte) & 255] ^ (c >>> 8)
  const crc = Buffer.alloc(4); crc.writeInt32BE(~c)
  return Buffer.concat([len, body, crc])
}

/** Encodes { width, height, rgba } as a PNG. */
export function encode({ width, height, rgba }) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/**
 * Compares two decoded images with two rules, measured on the Linux e2e image:
 * - strong: at most `strongAllowed` pixels may change by more than `strong` (0-255, largest channel).
 *   Text that changes, appears or moves changes hundreds of stroke pixels by well over 150.
 * - mild: at most `mildAllowed` of the pixels may change by more than `mild`. A recoloured button or
 *   panel changes thousands of pixels this much.
 * Between two identical runs WebKitGTK still smooths SVG icon edges slightly differently: at most 298
 * pixels of a 1280x800 screen changed by more than 32; a few isolated pixels on the edges of thin
 * icons (the white close icon on the dark clip queue) changed by up to 179.
 * Returns { same, changed, total, diff }: changed counts mild pixels; the diff image shows them red.
 */
export function compare(a, b, { strong = 144, strongAllowed = 8, mild = 32, mildAllowed = 0.002 } = {}) {
  if (a.width !== b.width || a.height !== b.height) return { same: false, changed: -1, total: a.width * a.height, reason: `size ${b.width}x${b.height}, baseline ${a.width}x${a.height}` }
  const total = a.width * a.height, diff = Buffer.alloc(total * 4)
  let changed = 0, strongCount = 0
  for (let i = 0; i < total * 4; i += 4) {
    const d = Math.max(Math.abs(a.rgba[i] - b.rgba[i]), Math.abs(a.rgba[i + 1] - b.rgba[i + 1]), Math.abs(a.rgba[i + 2] - b.rgba[i + 2]))
    if (d > strong) strongCount++
    if (d > mild) { changed++; diff[i] = 255; diff[i + 1] = 0; diff[i + 2] = 0; diff[i + 3] = 255 }
    else { const g = (b.rgba[i] + b.rgba[i + 1] + b.rgba[i + 2]) / 3; diff[i] = diff[i + 1] = diff[i + 2] = 200 + g / 5; diff[i + 3] = 255 }
  }
  const same = strongCount <= strongAllowed && changed / total <= mildAllowed
  return { same, changed, total, diff: { width: a.width, height: a.height, rgba: diff },
    reason: same ? undefined : `${strongCount} pixels changed strongly, ${changed} of ${total} changed` }
}
