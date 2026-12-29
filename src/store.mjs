// Keeps what was read in one folder, decides when to read again, and works out the board from it.
import fs from 'node:fs/promises'
import path from 'node:path'
import { addDays, boards, day, dayStart, iso } from './board.mjs'
import { GitHubError, viaGh, viaPublic } from './github.mjs'

const HOUR = 36e5, FRESH = 4 * HOUR, RETRY = 10 * 60e3, LAP = 15 * 60e3
/** How far a reading is, and the seconds left at the speed it has really had so far. */
export const progress = (run, t) => {
  const { step, read: done, total, begun } = run, share = k => Math.min(1, done[k] / Math.max(1, total[k]))
  if (!total) return { step, part: 0, left: null }
  if (!run.login || total.time) { // without a login: 10 requests a minute at most, so never faster than 6 seconds each
    const part = share('time'), each = Math.max(6, (t - begun) / 1e3 / Math.max(1, run.used.requests))
    return { step, part, done: done.prs, total: null, left: part ? Math.round(run.used.requests / part * (1 - part) * each) : null }
  }
  const prs = total.prs, votes = total.votes, at = share('prs') * prs + share('votes') * votes, spent = (t - begun) / 1e3
  return { step, part: at / Math.max(1, prs + votes) * .98, done: Math.min(done[step], total[step]), total: total[step], left: at ? Math.round((prs + votes - at) * spent / at) : null }
}
const blank = () => ({ v: 1, gh: null, public: null, tried: 0, error: null, unsigned: null, usage: [] })

export const makeStore = ({ dir, settings, now = Date.now, changed = () => {}, log = () => {}, gh = viaGh, pub = viaPublic }) => {
  const file = path.join(dir, 'data.json')
  let data = null, running = null, writing = Promise.resolve()
  const load = async () => {
    if (data) return data
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    try { const d = JSON.parse(await fs.readFile(file, 'utf8')); data = d.v === 1 ? d : null } catch {}
    return data ??= blank()
  }
  const save = () => writing = writing.catch(() => {}).then(async () => { const t = file + '.new'; await fs.writeFile(t, JSON.stringify(data), { mode: 0o600 }); await fs.rename(t, file) })
  /** Today, the six days before it, and one more to see how places moved. */
  const since = t => dayStart(addDays(day(t), -7))
  const last = part => part?.asOf ? Date.parse(part.asOf) : 0

  const readGh = async (t, run) => {
    const api = gh({ log }), from = since(t), old = data.gh, begun = Date.now(), one = new AbortController(), signal = AbortSignal.any([run.signal, one.signal])
    try {
      data.me = await api.me?.({ signal }) ?? null
      // A finished board covers everything up to its own time; only later merges are new.
      const have = old && Date.parse(old.from) <= from, start = have ? Math.max(from, last(old) - LAP) : from
      const plan = await api.plan(start, t, { signal }), tell = k => n => { run.read[k] = n; changed() }
      run.total = { prs: plan.prs, votes: plan.votes }; run.begun = Date.now()
      const [p, v] = await Promise.all([
        api.merged(start, { signal, tell: tell('prs') }).then(r => { run.read.prs = plan.prs; run.step = 'votes'; return r }),
        api.voted(from, { work: plan.work, signal, tell: tell('votes') })
      ])
      // Once more over the newest page: a merge while the pages were being turned moves the others along.
      const q = await api.merged(Math.max(start, t - LAP), { signal })
      const seen = new Map(); for (const x of [...(have ? old.prs : []), ...p.prs, ...q.prs]) if (Date.parse(x.at) >= from && Date.parse(x.at) <= t) seen.set(x.n, x)
      const votes = new Map(); for (const x of v.votes) if (Date.parse(x.at) <= t) votes.set(`${x.n} ${x.by}`, x)
      const people = {}, all = { ...(old?.people ?? {}), ...p.people, ...v.people, ...q.people }
      for (const x of [...seen.values(), ...votes.values()]) people[x.who] = all[x.who] ?? { name: null, pic: null }
      data.gh = { asOf: iso(t), from: iso(from), prs: [...seen.values()], votes: [...votes.values()], people }
    } catch (e) { one.abort(e); throw e } // the other half stops too
    finally { note('gh', api.used, begun) }
  }
  const readPublic = async (t, run) => {
    const api = pub({ log, now }), from = since(t), begun = Date.now()
    let old = data.public; if (!old || Date.parse(old.from) > from) old = data.gh && Date.parse(data.gh.from) <= from ? { asOf: null, from: data.gh.from, to: data.gh.asOf, prs: data.gh.prs, people: data.gh.people } : { asOf: null, from: iso(from), to: null, prs: [], people: {} }
    const start = Math.max(from, old.to ? Date.parse(old.to) - LAP : from); Object.assign(run, { step: 'prs', begun, used: api.used, total: { time: t - start || 1 }, read: { time: 0, prs: old.prs.length } })
    try {
      await api.merged(start, t, { signal: run.signal, tell: e => { run.read.time = e - start; run.read.prs = old.prs.length; changed() }, done: ({ prs, people, to }) => {
        const seen = new Map(); for (const x of [...old.prs, ...prs]) if (Date.parse(x.at) >= from) seen.set(x.n, x)
        const all = { ...old.people, ...people }, kept = {}; for (const x of seen.values()) kept[x.who] = all[x.who]
        old = { ...old, from: iso(from), to: iso(to), prs: [...seen.values()], people: kept }
        data.public = { ...old, asOf: data.public?.asOf ?? null, partial: true }; save().catch(() => {})
      } })
      data.public = { ...old, asOf: iso(t), to: iso(t), partial: false }
    } finally { note('public', api.used, begun) }
  }
  const note = (way, u, begun) => {
    data.usage = [...data.usage, { way, at: iso(begun), seconds: Math.round((Date.now() - begun) / 1e3), requests: u.requests, points: u.points, remaining: u.remaining, waited: Math.round((u.waited ?? 0) / 1e3) }].slice(-30)
  }

  const update = async (force = false) => {
    await load()
    if (running) return
    const t = now(), login = (await settings.get('useGitHubLogin')) === true, way = login ? 'gh' : 'public'
    if (running) return
    if (!force && login && data.unsigned && t - data.tried < RETRY) return
    if (!force && data.error?.way === way && t - data.tried < RETRY) return
    if (!force && data.error?.way !== way && !(login && (data.unsigned || data.me === undefined)) && t - last(data[way]) < FRESH) return
    if (force && !data.error && t - last(data[way]) < 60e3) return
    const stop = new AbortController()
    const run = { login, step: 'prs', read: { prs: 0, votes: 0 }, total: null, signal: stop.signal, stop }
    data.tried = t; running = run
    run.done = (async () => {
      try {
        let signed = login
        if (login) try { await readGh(t, run); data.unsigned = null } catch (e) { if (e.kind === 'limit') data.unsigned = null; if (e.kind !== 'login') throw e; data.unsigned = e.message; signed = false }
        // No login to use: merged pull requests can still be read, so those are shown and the votes are said to be missing.
        if (!signed && (!login || force || t - last(data.public) >= FRESH)) await readPublic(t, run)
        data.error = null
      }
      catch (e) { data.error = e.kind === 'stopped' ? null : { way, kind: e.kind ?? 'other', text: e instanceof GitHubError ? e.message : `Something in the plugin failed: ${e.message}`, at: iso(now()) }; log(`update failed: ${e.message}`) }
      finally { running = null; await save().catch(e => log(`could not save: ${e.message}`)); changed() }
    })()
    changed()
    return run.done
  }

  const view = async () => {
    await load()
    const login = (await settings.get('useGitHubLogin')) === true, typed = String(await settings.get('me') || '').trim().replace(/^@/, ''), me = typed || (login && data.me) || ''
    // Without votes the pull requests still make an honest board. The newer of the two readings is used.
    const full = login && !data.unsigned && data.gh?.asOf, pr = data.public?.asOf && last(data.public) >= last(data.gh) ? data.public : data.gh?.asOf ? data.gh : null
    const src = full ? data.gh : pr, t = now(), way = login ? 'gh' : 'public'
    const board = src ? boards({ prs: src.prs, votes: full ? src.votes : null, people: src.people, me, cut: src.asOf }) : null
    return {
      board, me, login, unsigned: login ? data.unsigned ?? null : null, now: iso(t), stale: !!board && board.today !== day(t),
      updating: running ? progress(running, Date.now()) : null,
      error: data.error?.way === way ? data.error : null
    }
  }
  const pic = async login => { await load(); if (!/^[A-Za-z0-9-]+$/.test(login)) return null; return data.gh?.people[login]?.pic ?? data.public?.people[login]?.pic ?? null }
  const stop = () => { running?.stop.abort(new GitHubError('Stopped.', 'stopped')); return running?.done }
  /** The login was turned on or off, or the name changed: what runs now is for the old choice. */
  const switched = async () => {
    const login = (await settings.get('useGitHubLogin')) === true
    if (running && running.login !== login) await stop()
    changed()
  }
  // Whether an update starts is known once the settings are read, so the first answer can already say so.
  const begun = async () => { await load(); await settings.get('useGitHubLogin'); await new Promise(setImmediate) }
  return { load, update, view, pic, stop, switched, begun, busy: () => !!running, usage: async () => (await load()).usage }
}
