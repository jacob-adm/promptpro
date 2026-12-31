import { describe, it, expect, beforeAll } from 'vitest'
import { spawn, ChildProcess } from 'child_process'
import path from 'path'
import fs from 'fs'
import os from 'os'

const HOST_BINARY_PATH = path.resolve(__dirname, '../../src-tauri/target/debug/promptpro-host')

interface HostResponsePayload<T = unknown> {
  status: string
  error?: string
  data?: T
}

function sendNativeMessage<T = unknown>(proc: ChildProcess, message: Record<string, unknown>): Promise<HostResponsePayload<T>> {
  return new Promise((resolve, reject) => {
    const jsonBuffer = Buffer.from(JSON.stringify(message), 'utf8')
    const lengthBuffer = Buffer.alloc(4)
    lengthBuffer.writeUInt32LE(jsonBuffer.length, 0)

    let responseBuffer = Buffer.alloc(0)

    const onData = (chunk: Buffer) => {
      responseBuffer = Buffer.concat([responseBuffer, chunk])
      if (responseBuffer.length >= 4) {
        const length = responseBuffer.readUInt32LE(0)
        if (responseBuffer.length >= 4 + length) {
          const payload = responseBuffer.subarray(4, 4 + length)
          proc.stdout?.off('data', onData)
          proc.off('error', onError)
          try {
            const parsed = JSON.parse(payload.toString('utf8'))
            resolve(parsed)
          } catch (err) {
            reject(err)
          }
        }
      }
    }

    const onError = (err: Error) => {
      proc.stdout?.off('data', onData)
      proc.off('error', onError)
      reject(err)
    }

    proc.stdout?.on('data', onData)
    proc.on('error', onError)

    proc.stdin?.write(lengthBuffer)
    proc.stdin?.write(jsonBuffer)
  })
}

describe('PromptPro Native Messaging Host IPC Protocol', () => {
  let hostProc: ChildProcess
  let tempDbDir: string

  beforeAll(() => {
    expect(fs.existsSync(HOST_BINARY_PATH)).toBe(true)
    tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'promptpro-test-db-'))
    const tempDbPath = path.join(tempDbDir, 'promptpro_test.db')

    hostProc = spawn(HOST_BINARY_PATH, [], {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: {
        ...process.env,
        PROMPTPRO_DB_PATH: tempDbPath
      }
    })

    return () => {
      if (hostProc && !hostProc.killed) {
        hostProc.kill()
      }
      try {
        fs.rmSync(tempDbDir, { recursive: true, force: true })
      } catch { /* best-effort: non-fatal */ }
    }
  })

  it('should handshake with ping and return valid metadata', async () => {
    const response = await sendNativeMessage(hostProc, { type: 'ping' })
    expect(response).toBeDefined()
    expect(response.status).toBe('ok')
    expect(response.data).toBeDefined()
    expect(response.data.app).toBe('PromptPro Native Host')
    expect(response.data.version).toBe('1.0.0')
    expect(typeof response.data.pid).toBe('number')
  })

  it('should resolve template variables and identify missing variables', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Analyze {{language}} code:\n{{selection}}\nContext: {{context}}',
      variables: {
        language: 'TypeScript',
      },
      selection: 'const a = 42;'
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toContain('Analyze TypeScript code:')
    expect(response.data.resolved).toContain('const a = 42;')
    expect(response.data.resolved).toContain('Context: {{context}}')
    expect(response.data.missing_variables).toEqual(['context'])
  })

  it('should parse and resolve ArsClip [PROMPT="..."] and [PROMPTOPTIONS="..."] tokens', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Review [PROMPT="Service"] with mode [PROMPTOPTIONS="Mode" OPTIONS="Fast|Careful"]:\n[SELECTION]',
      variables: {
        Service: 'Payment Gateway'
      },
      selection: 'process_charge()'
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe('Review Payment Gateway with mode Fast:\nprocess_charge()')
    expect(response.data.variable_specs).toHaveLength(2)
    expect(response.data.variable_specs[0].name).toBe('Service')
    expect(response.data.variable_specs[1].name).toBe('Mode')
    expect(response.data.variable_specs[1].options).toEqual(['Fast', 'Careful'])
  })

  it('should support prompt CRUD cycle through stdio IPC', async () => {
    const uniqueText = `Test prompt template ${Date.now()}: {{input}}`
    
    // 1. Create prompt
    const saveResp = await sendNativeMessage(hostProc, {
      type: 'save_prompt',
      text: uniqueText,
      category: 'Testing'
    })
    expect(saveResp.status).toBe('ok')
    const promptId = saveResp.data.id
    expect(promptId).toBeDefined()
    expect(saveResp.data.category).toBe('Testing')
    expect(saveResp.data.variables).toEqual(['input'])
    // The extension's export file needs these to say which copy of a prompt is newer.
    expect(saveResp.data.context_id).toBe('default')
    expect(Date.now() - Date.parse(saveResp.data.updated_at)).toBeLessThan(60000)
    expect(Date.parse(saveResp.data.created_at)).not.toBeNaN()

    // 2. Query prompts and find the created prompt
    const listResp = await sendNativeMessage(hostProc, {
      type: 'list_prompts',
      category: 'Testing'
    })
    expect(listResp.status).toBe('ok')
    const promptsList = listResp.data as Array<{ id: string; text: string }>
    const found = promptsList.find((p) => p.id === promptId)
    expect(found).toBeDefined()
    expect(found.text).toBe(uniqueText)

    // 3. Toggle favorite
    const favResp = await sendNativeMessage(hostProc, {
      type: 'toggle_favorite',
      id: promptId
    })
    expect(favResp.status).toBe('ok')

    // 4. Delete prompt
    const delResp = await sendNativeMessage(hostProc, {
      type: 'delete_prompt',
      id: promptId
    })
    expect(delResp.status).toBe('ok')
    expect(delResp.data.deleted).toBe(promptId)
  })

  it('should parse variable choices, defaults and variable_specs in resolve_template', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Tone: {{tone:Concise|Detailed=Concise}}, Role: {{role=Architect}}, Target: {{target}}',
      variables: {
        target: 'Production'
      }
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe('Tone: Concise, Role: Architect, Target: Production')
    expect(response.data.missing_variables).toEqual([])
    expect(response.data.variable_specs).toBeDefined()
    expect(response.data.variable_specs.length).toBe(3)

    const toneSpec = response.data.variable_specs.find((s: { name: string }) => s.name === 'tone')
    expect(toneSpec).toBeDefined()
    expect(toneSpec.options).toEqual(['Concise', 'Detailed'])
    expect(toneSpec.default_value).toBe('Concise')

    const roleSpec = response.data.variable_specs.find((s: { name: string }) => s.name === 'role')
    expect(roleSpec).toBeDefined()
    expect(roleSpec.default_value).toBe('Architect')
    expect(roleSpec.options || []).toEqual([])
  })

  it('should apply pipe filter transformations in templates', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Code:\n{{selection | codeblock:rust}}\nHeading: {{title | upper}}\nFlattened: {{notes | single_line}}',
      selection: 'fn add(a: i32, b: i32) -> i32 { a + b }',
      variables: {
        title: 'rust implementation',
        notes: 'line 1\nline 2\nline 3'
      }
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toContain('```rust\nfn add(a: i32, b: i32) -> i32 { a + b }\n```')
    expect(response.data.resolved).toContain('Heading: RUST IMPLEMENTATION')
    expect(response.data.resolved).toContain('Flattened: line 1 line 2 line 3')
  })

  it('should support sub-prompt inclusion via {{include:...}}', async () => {
    const uniquePrefix = `SubModule_${Date.now()}`
    const saveResp = await sendNativeMessage(hostProc, {
      type: 'save_prompt',
      text: `${uniquePrefix}: Operational safety guidelines verified.`,
      category: 'Submodules'
    })
    expect(saveResp.status).toBe('ok')
    const subPromptId = saveResp.data.id

    const resolveResp = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: `Context Header\n{{include:${uniquePrefix}}}\nContext Footer`
    })

    expect(resolveResp.status).toBe('ok')
    expect(resolveResp.data.resolved).toContain('Context Header')
    expect(resolveResp.data.resolved).toContain(`${uniquePrefix}: Operational safety guidelines verified.`)
    expect(resolveResp.data.resolved).toContain('Context Footer')

    // Clean up
    await sendNativeMessage(hostProc, {
      type: 'delete_prompt',
      id: subPromptId
    })
  })

  it('should support ArsClip [PROMPT="..."] and [PROMPTOPTIONS="..."] tokens', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Analyze [PROMPT="System Component"] with style [PROMPTOPTIONS="Tone" OPTIONS="Concise|Explanatory|Formal"].',
      variables: {
        'System Component': 'Kernel IPC Channel'
      }
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe('Analyze Kernel IPC Channel with style Concise.')
    expect(response.data.missing_variables).toEqual([])
    expect(response.data.variable_specs).toBeDefined()
    expect(response.data.variable_specs.length).toBe(2)

    const compSpec = response.data.variable_specs.find((s: { name: string }) => s.name === 'System Component')
    expect(compSpec).toBeDefined()
    expect(compSpec.options || []).toEqual([])

    const toneSpec = response.data.variable_specs.find((s: { name: string }) => s.name === 'Tone')
    expect(toneSpec).toBeDefined()
    expect(toneSpec.options).toEqual(['Concise', 'Explanatory', 'Formal'])
    expect(toneSpec.default_value).toBe('Concise')
  })

  it('should support multi-clip queue indexing and sequential popping via IPC', async () => {
    const queue = ['First Clip', 'Second Clip', 'Third Clip']
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Indexed: {{clip:0}}, {{clip:1}}, [CLIPBOARD(2)] | Sequential: {{popclip}} -> {{popclip}} -> [POPCLIP]',
      clip_queue: queue
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe(
      'Indexed: First Clip, Second Clip, Third Clip | Sequential: First Clip -> Second Clip -> Third Clip'
    )
    expect(response.data.missing_variables).toEqual([])
  })

  it('should detect [AUTOSUBMIT], not send until it is allowed in the app, and normalize [ENTER] and [WAIT]', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Query database [ENTER] Check indexing [WAIT=150] [AUTOSUBMIT]'
    })

    expect(response.status).toBe('ok')
    expect(response.data.needs_permission).toBe(true)
    expect(response.data.auto_submit).toBe(false)
    expect(response.data.resolved).toBe('Query database \n Check indexing  ')
  })

  it('should support advanced pipe filters (replace, regex, reverse, truncate, capwords)', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Replaced: {{text | replace:broken:fixed}}, RegEx: {{code | regex:\\d+:ID}}, Rev: {{rev | reverse}}, Trunc: {{long | truncate:8}}, Cap: {{title | capwords}}',
      variables: {
        text: 'status is broken',
        code: 'user_42 and account_99',
        rev: 'abcdef',
        long: 'supercalifragilistic',
        title: 'software architecture doctrine'
      }
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe(
      'Replaced: status is fixed, RegEx: user_ID and account_ID, Rev: fedcba, Trunc: supercal…, Cap: Software Architecture Doctrine'
    )
  })

  it('should support clipboard split loops (both ArsClip and Handlebars syntax)', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[CLIPBOARDSPLIT SEPARATOR=","][SPLITLOOP]Line [INDEX]: [ITEM]\n[/SPLITLOOP]--- Loop 2 ---\n{{#split clipboard separator=","}}- {{index}}: {{item}}\n{{/split}}',
      clip_queue: ['apple, banana, cherry']
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toContain('Line 1: apple\nLine 2: banana\nLine 3: cherry\n')
    expect(response.data.resolved).toContain('- 1: apple\n- 2: banana\n- 3: cherry\n')
  })

  it('should support ArsClip [CLIPBOARDFIND="..." REPLACE="..."] token', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[CLIPBOARDFIND="vulnerability" REPLACE="hardened security control"][CLIPBOARD]',
      clip_queue: ['Identified potential vulnerability in IPC endpoint.']
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe('Identified potential hardened security control in IPC endpoint.')
  })

  it('Cluster 1: should resolve browser tab, page context, random numbers and GUID tokens', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Title: [PAGETITLE] | URL: [URL] | Domain: [DOMAIN] | Random: [RANDOM:100:200] | UUID: [GUID]',
      page_url: 'https://docs.rs/serde/latest/serde/',
      page_title: 'serde - Rust',
      active_domain: 'docs.rs'
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toContain('Title: serde - Rust')
    expect(response.data.resolved).toContain('URL: https://docs.rs/serde/latest/serde/')
    expect(response.data.resolved).toContain('Domain: docs.rs')

    const randMatch = /Random: (\d+)/.exec(response.data.resolved)
    expect(randMatch).not.toBeNull()
    const randVal = parseInt(randMatch![1], 10)
    expect(randVal).toBeGreaterThanOrEqual(100)
    expect(randVal).toBeLessThanOrEqual(200)

    const uuidMatch = /UUID: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(response.data.resolved)
    expect(uuidMatch).not.toBeNull()
  })

  it('Cluster 2: should parse macro control flags [CLIPBOARDONLY] and [DISABLEMONITORING]', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[CLIPBOARDONLY][DISABLEMONITORING][ENDOFMACRO]Drafting response for: {{selection}}',
      selection: 'Customer incident #404'
    })

    expect(response.status).toBe('ok')
    expect(response.data.clipboard_only).toBe(true)
    expect(response.data.disable_monitoring).toBe(true)
    expect(response.data.resolved).toBe('Drafting response for: Customer incident #404')
  })

  it('Cluster 3: should apply text cleaning pipeline filters (strip_html, clean_spaces, dedup, sort, unescape, inverse, counts)', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'HTML: {{html | strip_html}}\nDedup: {{dups | dedup_lines}}\nSort: {{fruits | sort}}\nEntities: {{enc | unescape}}\nInverse: {{title | inverse}}\nWords: {{words | word_count}}\nBracketUpper: [CLIPBOARDUPPER][CLIPBOARD]',
      variables: {
        html: '<p>Paragraph 1</p><br/>Line 2 &amp; &lt;tag&gt;',
        dups: 'alpha\nbeta\nalpha\ngamma',
        fruits: 'orange\napple\nbanana',
        enc: '&#65;&#66;&#67; &quot;quoted&quot;',
        title: 'Hello World',
        words: 'five distinct words right here'
      },
      clip_queue: ['lowercase clip']
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toContain('HTML: Paragraph 1\n\nLine 2 & <tag>')
    expect(response.data.resolved).toContain('Dedup: alpha\nbeta\ngamma')
    expect(response.data.resolved).toContain('Sort: apple\nbanana\norange')
    expect(response.data.resolved).toContain('Entities: ABC "quoted"')
    expect(response.data.resolved).toContain('Inverse: hELLO wORLD')
    expect(response.data.resolved).toContain('Words: 5')
    expect(response.data.resolved).toContain('BracketUpper: LOWERCASE CLIP')
  })

  it('Cluster 4: should resolve modular sub-prompts via [RUNCLIP] and [INLINECLIP]', async () => {
    const prefixId = `Module_Prefix_${Date.now()}`
    const suffixId = `Module_Suffix_${Date.now()}`

    // 1. Save sub-prompt clips
    await sendNativeMessage(hostProc, {
      type: 'save_prompt',
      text: `${prefixId}: [POLICY: Zero external data exfiltration]`,
      category: 'Snippets'
    })
    await sendNativeMessage(hostProc, {
      type: 'save_prompt',
      text: `${suffixId}: [FORMAT: Deliver response as concise bullet points]`,
      category: 'Snippets'
    })

    // 2. Resolve template with [RUNCLIP] before & after
    const runclipResp = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: `[RUNCLIP NAME="${prefixId}" POSITION="before"][RUNCLIP NAME="${suffixId}" POSITION="after"]Core Task: Review architecture`
    })

    expect(runclipResp.status).toBe('ok')
    const fullText = runclipResp.data.resolved
    expect(fullText).toContain('[POLICY: Zero external data exfiltration]')
    expect(fullText).toContain('Core Task: Review architecture')
    expect(fullText).toContain('[FORMAT: Deliver response as concise bullet points]')
    expect(fullText.indexOf('[POLICY')).toBeLessThan(fullText.indexOf('Core Task'))
    expect(fullText.indexOf('Core Task')).toBeLessThan(fullText.indexOf('[FORMAT'))

    // 3. Resolve template with [INLINECLIP]
    const inlineResp = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: `Header -> [INLINECLIP NAME="${prefixId}"] <- Footer`
    })
    expect(inlineResp.status).toBe('ok')
    expect(inlineResp.data.resolved).toBe(`Header -> ${prefixId}: [POLICY: Zero external data exfiltration] <- Footer`)
  })

  it('Phase 2: should parse [MIMIC] and [MIMIC DELAY="..."] and normalize keystroke chords [KEYS="..."]', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[MIMIC DELAY="35"][KEYS="Tab|Space|Enter"]Hello[TAB][SPACE][BACK]World',
      variables: {}
    })

    expect(response.status).toBe('ok')
    // Typed text can press Enter, so it is not typed out until the person allowed the prompt in the app.
    expect(response.data.needs_permission).toBe(true)
    expect(response.data.mimic).toBe(false)
    expect(response.data.mimic_delay_ms).toBe(35)
    expect(response.data.resolved).toBe('\t \nHello\t \bWorld')
  })

  it('Phase 2: should handle case-sensitive find & replace [CLIPBOARDFINDCASE="..." REPLACE="..."]', async () => {
    // 1. Case sensitive: only replaces exact case "Bug"
    const caseResp = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[CLIPBOARDFINDCASE="Bug" REPLACE="Defect"][CLIPBOARD]',
      clip_queue: ['Identified Bug in system. Another bug in subsystem.']
    })

    expect(caseResp.status).toBe('ok')
    expect(caseResp.data.resolved).toBe('Identified Defect in system. Another bug in subsystem.')

    // 2. Case insensitive: replaces all instances of "bug" regardless of casing
    const ciResp = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[CLIPBOARDFIND="bug" REPLACE="issue"][CLIPBOARD]',
      clip_queue: ['Identified Bug in system. Another bug in subsystem.']
    })

    expect(ciResp.status).toBe('ok')
    expect(ciResp.data.resolved).toBe('Identified issue in system. Another issue in subsystem.')
  })

  it('Phase 2: reads and writes no file for [CLIPBOARDFROMFILE], {{file:...}} and [TOTEXTFILE] until the prompt is allowed in the app', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'promptpro-ipc-test-'))
    const inputFile = path.join(tempDir, 'source.txt')
    const outputFile = path.join(tempDir, 'output.txt')

    try {
      fs.writeFileSync(inputFile, 'Pre-configured system payload', 'utf8')

      // 1. [CLIPBOARDFROMFILE] + [TOTEXTFILE]
      const fileResp = await sendNativeMessage(hostProc, {
        type: 'resolve_template',
        text: `[CLIPBOARDFROMFILE FILENAME="${inputFile}"]Result: [CLIPBOARD] [TOTEXTFILE FILENAME="${outputFile}"]`
      })

      expect(fileResp.status).toBe('ok')
      expect(fileResp.data.needs_permission).toBe(true)
      expect(fileResp.data.resolved).not.toContain('Pre-configured system payload')
      expect(fileResp.data.file_reads).toEqual([inputFile])
      expect(fileResp.data.file_writes).toEqual([outputFile])
      expect(fs.existsSync(outputFile)).toBe(false)

      // 2. Inline {{file:...}} directive
      const inlineFileResp = await sendNativeMessage(hostProc, {
        type: 'resolve_template',
        text: `Inline payload: {{file:${inputFile}}}`
      })

      expect(inlineFileResp.status).toBe('ok')
      expect(inlineFileResp.data.needs_permission).toBe(true)
      expect(inlineFileResp.data.resolved).toBe(`Inline payload: [file: ${inputFile}]`)
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('Phase 2: should enforce domain security ignore rules for sensitive domains', async () => {
    const sensitiveDomains = [
      'vault.bitwarden.com',
      'my.1password.com',
      'accounts.google.com',
      'login.microsoftonline.com',
      'chase.com',
      'app.okta.com'
    ]

    for (const domain of sensitiveDomains) {
      const response = await sendNativeMessage(hostProc, {
        type: 'resolve_template',
        text: 'Template for {{selection}}',
        selection: 'Sensitive master password',
        active_domain: domain
      })

      expect(response.status).toBe('ok')
      expect(response.data.disable_monitoring).toBe(true)
      expect(response.data.resolved).toBe('Template for Sensitive master password')
    }

    // Normal non-sensitive domains should not disable monitoring automatically
    const normalResp = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: 'Template for {{selection}}',
      selection: 'Code snippet',
      active_domain: 'github.com'
    })

    expect(normalResp.status).toBe('ok')
    expect(normalResp.data.disable_monitoring).toBe(false)
    expect(normalResp.data.resolved).toBe('Template for Code snippet')
  })

  it('Phase 2: should decode escape sequences in find and replace and evaluate CLIPBOARDTRIM', async () => {
    const response = await sendNativeMessage(hostProc, {
      type: 'resolve_template',
      text: '[CLIPBOARDFIND="\\n\\n" REPLACE="\\n"][CLIPBOARDFIND="\\t" REPLACE=" "][CLIPBOARDTRIM][CLIPBOARD]',
      clipboard: '  Row 1\n\nRow 2\tColumn B  '
    })

    expect(response.status).toBe('ok')
    expect(response.data.resolved).toBe('Row 1\nRow 2 Column B')
  })
})

