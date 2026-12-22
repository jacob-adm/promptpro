// The demo library both screenshot suites start from, so the app's and the extension's images agree.
import { writeClipboard } from './app.mjs'

const sleep = ms => new Promise(r => setTimeout(r, ms))

/** A demo library: prompts in several contexts and categories, a favourite, a hotkey, a library, an
 * A/B test with two versions, pins, a scratchpad and a few captured clips. Nothing from a real user. */
export async function seed(app) {
  const tick = () => sleep(1100) // one-second timestamps decide the order of lists
  const general = (await app.ipc('get_contexts')).ok[0].id
  const work = (await app.ipc('create_context', { input: { name: 'Work' } })).ok.id
  const writing = (await app.ipc('create_context', { input: { name: 'Writing' } })).ok.id
  const prompts = [
    ['Code review\n\nReview this pull request for bugs, unclear names and missing tests. List the problems by severity.\n\n{{clipboard}}', 'Code review', work],
    ['Explain an error\n\nExplain this error message in plain words and suggest the most likely fix:\n\n{{clipboard}}', 'Debugging', work],
    ['Unit tests\n\nWrite unit tests for this function. Cover the edge cases first, then the normal path.\n\n{{clipboard}}', 'Code review', work],
    ['Summary for a busy reader\n\nSummarise the text below in five bullet points for {{audience}}:\n\n{{clipboard}}', 'Writing', writing],
    ['Polite follow-up\n\nWrite a short, friendly follow-up email to {{name}} about {{topic}}. Keep it under 120 words.', 'Email', writing],
    ['Meeting notes to actions\n\nTurn these meeting notes into a list of action items with an owner and a due date for each:\n\n{{clipboard}}', 'Planning', general],
    ['Commit message\n\nWrite a one-line commit message in the imperative mood for this diff:\n\n{{clipboard}}', 'Code review', work],
    ['Rewrite plainly\n\nRewrite this paragraph in plain English for a general audience. Keep every fact.\n\n{{clipboard}}', 'Writing', writing],
  ]
  const made = []
  for (const [text, category, contextId] of prompts) { made.push((await app.ipc('create_prompt', { input: { text, category, contextId } })).ok); await tick() }
  for (const i of [0, 3, 4]) await app.ipc('toggle_favorite', { promptId: made[i].id })
  await app.ipc('set_prompt_hotkey', { promptId: made[4].id, accelerator: 'Ctrl+Alt+F' })
  const kit = (await app.ipc('create_library', { input: { name: 'Code review kit', description: 'Prompts for reviewing pull requests' } })).ok
  for (const i of [0, 2, 6]) await app.ipc('add_prompt_to_library', { libraryId: kit.id, promptId: made[i].id })
  const desk = (await app.ipc('create_library', { input: { name: 'Writing desk', description: 'Summaries, rewrites and emails' } })).ok
  for (const i of [3, 4, 7]) await app.ipc('add_prompt_to_library', { libraryId: desk.id, promptId: made[i].id })
  const ab = (await app.ipc('create_experiment', { input: { name: 'Shorter review prompt', description: 'Does a two-line version catch as many bugs?' } })).ok
  await app.ipc('add_variant_to_experiment', { experimentId: ab.id, text: prompts[0][0] })
  await app.ipc('add_variant_to_experiment', { experimentId: ab.id, text: 'Find the bugs in this diff. One line each.\n\n{{clipboard}}' })
  await app.ipc('set_scratchpad', { text: 'Release checklist: tests, build, tag, push.' })
  await tick(); await app.ipc('pin_text', { text: 'git push origin main' }); await tick()
  for (const clip of ['TypeError: Cannot read properties of undefined (reading "map")', 'https://github.com/jacob-adm/promptpro/releases',
    'SELECT id, title FROM prompts ORDER BY updated_at DESC;', 'Thanks for the quick turnaround on the review.']) {
    writeClipboard(clip)
    await sleep(1500)
  }
  return made
}
