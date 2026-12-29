import os from 'node:os'
import path from 'node:path'
import { makeFull } from './full.mjs'
import { makePics } from './pics.mjs'
import { makeStore } from './store.mjs'

const ROOM = 800e3 // an answer to a panel may hold 1 MB
let store = null

export default function activate(orca) {
  const dir = path.join(os.homedir(), '.orca-leaderboard'), log = m => orca.log(m)
  let told = 0
  const changed = () => { if (Date.now() - told > 1500 || !store?.busy()) { told = Date.now(); orca.panels.post('board.changed', { at: told }) } }
  store = makeStore({ dir, settings: orca.settings, log, changed })
  const pic = makePics({ dir, urlOf: store.pic }), full = makeFull({ dir, log })

  orca.panels.handle('board.get', async input => {
    void store.update(input?.force === true).catch(e => log(`update: ${e.message}`))
    await store.begun()
    return store.view()
  })
  orca.panels.handle('pics.get', async input => {
    const size = input?.size === 460 ? 460 : 168, logins = (Array.isArray(input?.logins) ? input.logins : []).filter(l => typeof l === 'string' && l.length < 60).slice(0, 24)
    const got = await Promise.all(logins.map(l => pic(l, size))), pics = {}; let used = 0
    logins.forEach((l, i) => { const n = got[i]?.length ?? 0; if (used && used + n > ROOM) return; used += n; pics[l] = got[i] })
    return { pics }
  })
  orca.panels.handle('full.open', () => full.open())
  orca.settings.onDidChange?.(() => { void store.switched().catch(e => log(`settings: ${e.message}`)) })
}

export async function deactivate() { await store?.stop() }
