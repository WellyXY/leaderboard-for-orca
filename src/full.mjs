// The full page. Orca opens a plugin's page in a tab only for a file, so there is one small file in the
// plugin's own folder. Orca lists that folder in the sidebar; that row is hidden once, and stays if shown again.
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = 'Leaderboard', BIN = '/Applications/Orca.app/Contents/Resources/bin'
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ORCA_') || k === 'ORCA_USER_DATA_PATH')), PATH: [process.env.PATH, BIN].filter(Boolean).join(path.delimiter) }
const orcaCli = args => new Promise((ok, no) => execFile('orca', [...args, '--json'], { env, timeout: 15e3, killSignal: 'SIGKILL', maxBuffer: 1 << 26 }, (err, out, errText) => {
  let r = null; try { r = JSON.parse(out) } catch {}
  if (r?.ok) return ok(r.result)
  no(new Error(r?.error?.message ?? (errText?.trim().split('\n')[0] || err?.message || 'no answer')))
}))

/** The key this copy is installed under: `local.` from a folder, else the owner of its repository. Orca keeps a plugin in a folder named after its key. */
const keyOf = async (run, here) => {
  const { plugins } = await run(['plugin', 'list', '--environment', 'local']), mine = plugins.map(p => p.pluginKey).filter(k => k.endsWith('.leaderboard'))
  const key = mine.find(k => here.split(/[\\/]/).includes(k)) ?? (mine.length === 1 ? mine[0] : null)
  if (!key) throw new Error('this plugin wasn’t found in Orca’s list')
  return key
}

export const makeFull = ({ dir, log = () => {}, run = orcaCli, here = fileURLToPath(import.meta.url) }) => {
  const folder = path.join(dir, NAME), file = path.join(folder, `${NAME}.orcaboard`), done = path.join(dir, 'sidebar-row')
  const real = p => fs.realpath(p).catch(() => p)
  const tidy = async () => {
    const { repos = [] } = await run(['repo', 'list', '--environment', 'local']), here = await real(folder)
    for (const r of repos) if ((r.executionHostId ?? 'local') === 'local' && !r.connectionId && await real(r.path) === here) {
      if (await fs.readFile(done, 'utf8').catch(() => '') === r.id) return
      if (!r.hiddenAt) await run(['repo', 'hide', '--repo', `id:${r.id}`, '--host', 'local'])
      return fs.writeFile(done, r.id, { mode: 0o600 })
    }
  }
  return { open: async () => {
    try {
      const key = await keyOf(run, here)
      await fs.mkdir(folder, { recursive: true, mode: 0o700 })
      await fs.writeFile(file, 'This file only opens the Leaderboard page in Orca. There is no data in it.\n', { flag: 'wx', mode: 0o600 }).catch(e => { if (e.code !== 'EEXIST') throw e })
      await run(['plugin', 'open', key, '--editor', file, '--environment', 'local'])
    } catch (e) { return { ok: false, error: e.message } }
    await tidy().catch(e => log(`the sidebar row was not hidden: ${e.message}`))
    return { ok: true }
  } }
}
