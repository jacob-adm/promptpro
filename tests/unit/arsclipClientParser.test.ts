import { describe, it, expect } from 'vitest'

function parseVariableSpec(raw: string) {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null

  let basePart = trimmed
  let filterPart: string | null = null
  const pipeIdx = trimmed.indexOf(' | ')
  if (pipeIdx !== -1) {
    basePart = trimmed.substring(0, pipeIdx).trim()
    filterPart = trimmed.substring(pipeIdx + 3).trim() || null
  }

  // 0. ArsClip [PROMPT="name" ...] or [PROMPTOPTIONS="name" OPTIONS="a|b"] syntax
  const upper = basePart.toUpperCase()
  if (upper.startsWith('PROMPT=') || upper.startsWith('PROMPTOPTIONS=')) {
    const isOpts = upper.startsWith('PROMPTOPTIONS=')
    const afterPrefix = isOpts ? basePart.substring(14) : basePart.substring(7)
    let name = ''
    let rest = afterPrefix.trim()
    if (rest.startsWith('"')) {
      const endQuote = rest.indexOf('"', 1)
      if (endQuote !== -1) {
        name = rest.substring(1, endQuote)
        rest = rest.substring(endQuote + 1).trim()
      }
    }
    if (!name) {
      const spaceIdx = rest.indexOf(' ')
      if (spaceIdx !== -1) {
        name = rest.substring(0, spaceIdx).trim()
        rest = rest.substring(spaceIdx + 1).trim()
      } else {
        name = rest.trim()
        rest = ''
      }
    }

    let options: string[] = []
    const restUpper = rest.toUpperCase()
    const optIdx = restUpper.indexOf('OPTIONS=')
    if (optIdx !== -1) {
      const afterOpt = rest.substring(optIdx + 8).trim()
      let optStr = afterOpt
      if (afterOpt.startsWith('"')) {
        const endQ = afterOpt.indexOf('"', 1)
        if (endQ !== -1) {
          optStr = afterOpt.substring(1, endQ)
        } else {
          optStr = afterOpt.replace(/^"/, '').replace(/"$/, '')
        }
      }
      options = optStr.split('|').map(s => s.trim()).filter(Boolean)
    }

    const defVal = options.length > 0 ? options[0] : null
    return {
      raw,
      name,
      defaultValue: defVal,
      options,
      isInclude: false,
      filter: filterPart
    }
  }

  if (basePart.startsWith('include:')) {
    return {
      raw,
      name: basePart.substring(8).trim(),
      defaultValue: null,
      options: [],
      isInclude: true,
      filter: filterPart
    }
  }

  if (basePart.toLowerCase().startsWith('clip:')) {
    return {
      raw,
      name: basePart.toLowerCase(),
      defaultValue: null,
      options: [],
      isInclude: false,
      filter: filterPart
    }
  }

  const colonIdx = basePart.indexOf(':')
  if (colonIdx !== -1) {
    const name = basePart.substring(0, colonIdx).trim()
    const optsRaw = basePart.substring(colonIdx + 1).trim()
    let opts = optsRaw
    let defVal = null
    const eqIdx = optsRaw.indexOf('=')
    if (eqIdx !== -1) {
      opts = optsRaw.substring(0, eqIdx).trim()
      defVal = optsRaw.substring(eqIdx + 1).trim() || null
    }
    const options = opts.split('|').map(s => s.trim()).filter(Boolean)
    return {
      raw,
      name,
      defaultValue: defVal,
      options,
      isInclude: false,
      filter: filterPart
    }
  }

  const eqIdx = basePart.indexOf('=')
  if (eqIdx !== -1) {
    const name = basePart.substring(0, eqIdx).trim()
    const defVal = basePart.substring(eqIdx + 1).trim() || null
    return {
      raw,
      name,
      defaultValue: defVal,
      options: [],
      isInclude: false,
      filter: filterPart
    }
  }

  return {
    raw,
    name: basePart,
    defaultValue: null,
    options: [],
    isInclude: false,
    filter: filterPart
  }
}

function isSysVar(n: string) {
  const lower = (n || '').toLowerCase()
  return (
    lower === 'popclip' ||
    lower.startsWith('clip:') ||
    (lower.startsWith('clipboard(') && lower.endsWith(')')) ||
    ['clipboard', 'selection', 'date', 'time', 'datetime', 'uuid', 'date_utc'].includes(lower)
  )
}

function extractVariableSpecs(text: string) {
  if (!text) return []
  const specs: ReturnType<typeof parseVariableSpec>[] = []
  const seen = new Set<string>()

  const regex1 = /{{([^}]+)}}/g
  let match: RegExpExecArray | null
  while ((match = regex1.exec(text)) !== null) {
    const spec = parseVariableSpec(match[1])
    if (spec && !seen.has(spec.name) && !isSysVar(spec.name)) {
      seen.add(spec.name)
      specs.push(spec)
    }
  }
  const regex2 = /\[PROMPT:([^\]]+)\]/gi
  while ((match = regex2.exec(text)) !== null) {
    const spec = parseVariableSpec(match[1])
    if (spec && !seen.has(spec.name) && !isSysVar(spec.name)) {
      seen.add(spec.name)
      specs.push(spec)
    }
  }
  const regex3 = /\[(PROMPT(?:OPTIONS)?=[^\]]+)\]/gi
  while ((match = regex3.exec(text)) !== null) {
    const spec = parseVariableSpec(match[1])
    if (spec && !seen.has(spec.name) && !isSysVar(spec.name)) {
      seen.add(spec.name)
      specs.push(spec)
    }
  }
  return specs
}

describe('ArsClip Client Variable Parsing', () => {
  it('parses [PROMPT="..."] freeform prompt title', () => {
    const spec = parseVariableSpec('PROMPT="Target Audience"')
    expect(spec).toBeDefined()
    expect(spec?.name).toBe('Target Audience')
    expect(spec?.options).toEqual([])
    expect(spec?.defaultValue).toBeNull()
  })

  it('parses [PROMPTOPTIONS="Tone" OPTIONS="Concise|Detailed|Academic"]', () => {
    const spec = parseVariableSpec('PROMPTOPTIONS="Tone" OPTIONS="Concise|Detailed|Academic"')
    expect(spec).toBeDefined()
    expect(spec?.name).toBe('Tone')
    expect(spec?.options).toEqual(['Concise', 'Detailed', 'Academic'])
    expect(spec?.defaultValue).toBe('Concise')
  })

  it('extracts both Mustache and ArsClip tokens from mixed template text', () => {
    const text = 'Subject: {{subject}}, Audience: [PROMPT="Target Audience"], Tone: [PROMPTOPTIONS="Tone" OPTIONS="Warm|Direct"]'
    const specs = extractVariableSpecs(text)
    expect(specs.length).toBe(3)
    expect(specs.map(s => s?.name)).toEqual(['subject', 'Target Audience', 'Tone'])
  })

  it('filters out system variables including multi-clip queue and popclip', () => {
    const text = 'Clips: {{clip:0}}, {{clip:1}}, {{popclip}}, [POPCLIP], {{clipboard}}, {{selection}}, Prompt: {{customVar}}'
    const specs = extractVariableSpecs(text)
    expect(specs.length).toBe(1)
    expect(specs[0]?.name).toBe('customVar')
  })
})
