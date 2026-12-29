import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { boards, day, dayStart, rank } from '../src/board.mjs'
import { GitHubError, viaGh, viaPublic } from '../src/github.mjs'
import { makeFull } from '../src/full.mjs'
import { makePics } from '../src/pics.mjs'
import { makeStore, progress } from '../src/store.mjs'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'lb-'))
const noon = Date.parse('2026-12-28T20:00:00Z')
const nowait = async () => {}

test('days are Pacific, through both clock changes', () => {
  assert.equal(day('2026-12-28T07:59:59Z'), '2026-12-27'); assert.equal(day('2026-12-28T08:00:00Z'), '2026-12-28')
  assert.equal(new Date(dayStart('2026-03-08')).toISOString(), '2026-03-08T08:00:00.000Z')
  assert.equal(new Date(dayStart('2026-03-09')).toISOString(), '2026-03-09T07:00:00.000Z')
  assert.equal(new Date(dayStart('2026-11-02')).toISOString(), '2026-11-02T08:00:00.000Z')
})
test('same score, same place, and the next place is skipped', () => {
  const p = (who, n) => Array.from({ length: n }, () => ({ who, at: '2026-12-28T10:00:00Z' }))
  const r = rank([...p('a', 5), ...p('b', 2), ...p('c', 3), ...p('d', 1)], p('b', 1), '2026-12-28', '2026-12-28', '2026-12-28T20:00:00Z')
  assert.deepEqual(r.map(x => [x.login, x.rank, x.merged, x.votes]), [['a', 1, 5, 0], ['c', 2, 3, 0], ['b', 2, 2, 1], ['d', 4, 1, 0]])
})
test('seven days include today, and the move is against the end of yesterday', () => {
  const prs = [{ who: 'me', at: '2026-12-28T10:00:00Z' }, { who: 'x', at: '2026-12-22T08:00:00Z' }, { who: 'x', at: '2026-12-22T07:59:59Z' }, { who: 'me', at: '2026-12-22T09:00:00Z' }]
  const b = boards({ prs, votes: null, people: {}, me: 'ME', cut: '2026-12-28T20:00:00Z' })
  assert.deepEqual(b.week.map(r => [r[0], r[1], r[3], r[5]]), [[1, 'me', 2, 1], [2, 'x', 1, 0]])
  assert.equal(b.change, 1); assert.equal(b.votes, false); assert.equal(b.day.length, 1)
})

const limit = { cost: 1, remaining: 4000, resetAt: '2026-12-28T21:00:00Z' }
const person = (login, type = 'User') => ({ __typename: type, login, name: null, avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4' })
const answer = data => ({ out: JSON.stringify({ data: { rateLimit: limit, ...data } }), err: '' })
test('gh: only fixed queries that read; bots, own votes and other branches are left out', async () => {
  const seen = []; let asked
  const run = async args => {
    seen.push(args); const q = args[3]
    if (q.includes('pullRequests(')) return answer({ repository: { pullRequests: { pageInfo: { hasNextPage: false }, nodes: [
      { number: 1, baseRefName: 'main', mergedAt: '2026-12-28T10:00:00Z', updatedAt: '2026-12-28T10:00:00Z', author: person('a') },
      { number: 2, baseRefName: 'dev', mergedAt: '2026-12-28T10:00:00Z', updatedAt: '2026-12-28T10:00:00Z', author: person('a') },
      { number: 3, baseRefName: 'main', mergedAt: '2026-12-28T10:00:00Z', updatedAt: '2026-12-28T10:00:00Z', author: person('bot', 'Bot') }] } } })
    if (q.includes('c0:')) return answer(Object.fromEntries([...q.matchAll(/c(\d+):/g)].map(m => [`c${m[1]}`, { issueCount: m[1] === '0' ? 1 : 0 }])))
    const v = (login, createdAt = '2026-12-28T10:00:00Z') => ({ createdAt, user: login && { login } }), item = (id, createdAt) => ({ id, reactions: { nodes: [{ createdAt }] } })
    if (q.includes('search(')) return answer({ search: { pageInfo: { hasNextPage: false }, nodes: [item('new', '2026-12-28T10:00:00Z'), item('old', '2026-12-21T07:59:59Z'), item('edge', '2026-12-21T08:00:00Z')] } })
    const all = { new: { number: 9, author: person('a'), reactions: { totalCount: 5, nodes: [v('c', '2026-01-01T00:00:00Z'), v('a'), v('z[bot]'), v(null), v('b')] } }, edge: { number: 8, author: person('a'), reactions: { totalCount: 1, nodes: [v('d', '2026-12-21T08:00:00Z')] } } }
    asked = args.filter(a => a.startsWith('ids[]=')).map(a => a.slice(6)); return answer({ nodes: asked.map(i => all[i]) })
  }
  const api = viaGh({ run, wait: nowait }), from = Date.parse('2026-12-21T08:00:00Z')
  assert.deepEqual((await api.merged(from)).prs, [{ n: 1, who: 'a', at: '2026-12-28T10:00:00Z' }])
  assert.deepEqual((await api.voted(from, { work: (await api.plan(from, noon)).work })).votes, [{ n: 9, who: 'a', by: 'b', at: '2026-12-28T10:00:00Z' }, { n: 8, who: 'a', by: 'd', at: '2026-12-21T08:00:00Z' }])
  assert.deepEqual(asked, ['new', 'edge']) // an old last vote is not looked into
  for (const a of seen) { assert.deepEqual(a.slice(0, 3), ['api', 'graphql', '-f']); assert.match(a[3], /^query=query\(/); assert.doesNotMatch(a.join(' '), /mutation|auth token/) }
})
test('gh: says why, and stops while requests are left for other tools', async () => {
  const say = async r => { try { await viaGh({ run: async () => r, wait: nowait }).merged(0) } catch (e) { return e } }
  assert.equal((await say({ code: 'ENOENT', out: '', err: '' })).kind, 'login')
  assert.equal((await say({ code: 4, out: '', err: 'To get started with GitHub CLI, please run:  gh auth login' })).kind, 'login')
  const ip = await say({ code: 1, out: '', err: 'gh: API rate limit exceeded for 203.0.113.7. (HTTP 403)' }); assert.equal(ip.kind, 'login'); assert.doesNotMatch(ip.message, /203/)
  assert.equal((await say({ code: 1, out: '', err: 'error connecting to api.github.com' })).kind, 'offline')
  const low = await say({ out: JSON.stringify({ data: { rateLimit: { ...limit, remaining: 1499 } } }), err: '' }); assert.equal(low.kind, 'limit'); assert.match(low.message, /refill/)
})
const page = (items, left = 5) => ({ ok: true, status: 200, headers: new Headers({ 'x-ratelimit-remaining': left, 'x-ratelimit-reset': noon / 1e3 }), json: async () => ({ total_count: items.length, items }) })
test('without a login: waits at the limit, then goes on; nothing personal is sent', async () => {
  let n = 0; const waits = [], got = [], sent = []
  const get = async (u, o) => { sent.push([u, o.headers]); return ++n === 1 ? { ok: false, status: 403, headers: new Headers({ 'x-ratelimit-remaining': 0, 'x-ratelimit-reset': (noon + 30e3) / 1e3 }) } : page([{ number: 5, user: { login: 'a', type: 'User', avatar_url: 'x' }, pull_request: { merged_at: '2026-12-28T10:00:00Z' } }]) }
  await viaPublic({ get, now: () => noon, wait: async ms => { waits.push(ms) } }).merged(noon - 36e5, noon, { done: r => got.push(...r.prs) })
  assert.equal(got.length, 1); assert.deepEqual(waits, [31500]); assert.doesNotMatch(JSON.stringify(sent), /authorization|@/i)
})

const settings = o => ({ get: async k => o[k] })
const good = votes => () => ({ used: { requests: 1, points: 1, remaining: 4000 }, plan: async () => ({ prs: 1, votes: 1, work: [] }), merged: async () => ({ prs: [{ n: 1, who: 'a', at: '2026-12-28T10:00:00Z' }], people: { a: { name: 'Ann', pic: 'x' } } }), voted: async () => ({ votes, people: {} }) })
const vote = [{ n: 1, who: 'a', by: 'b', at: '2026-12-28T11:00:00Z' }]
test('a failure keeps the earlier ranking and its time, and gives the reason', async () => {
  const dir = await tmp(); let t = noon, bad = false
  const s = makeStore({ dir, settings: settings({ useGitHubLogin: true, me: 'a' }), now: () => t, gh: () => bad ? { used: {}, plan: async () => ({ prs: 1, votes: 1, work: [] }), voted: async () => ({ votes: [], people: {} }), merged: async () => { throw new GitHubError('No way out.', 'offline') } } : good(vote)() })
  await s.update(); let v = await s.view(); assert.deepEqual(v.board.week, [[1, 'a', 'Ann', 1, 1, 1]]); assert.equal(v.error, null)
  bad = true; t += 5 * 36e5; await s.update(); v = await s.view()
  assert.equal(v.error.text, 'No way out.'); assert.equal(v.board.asOf, '2026-12-28T20:00:00Z'); assert.equal(v.board.week.length, 1)
  assert.doesNotMatch(await fs.readFile(path.join(dir, 'data.json'), 'utf8'), /token|gho_/i)
})
test('a fresh ranking is used again instead of asking GitHub', async () => {
  let calls = 0, t = noon; const s = makeStore({ dir: await tmp(), settings: settings({ useGitHubLogin: true, me: 'a' }), now: () => t, gh: () => { calls++; return good([])() } })
  await s.update(); t += 36e5; await s.update(); assert.equal(calls, 1); t += 4 * 36e5 - 36e5 + 1; await s.update(); assert.equal(calls, 2)
})
test('login off: gh is never run, and votes are said to be unread, not zero', async () => {
  const o = { useGitHubLogin: true, me: 'a' }, s = makeStore({ dir: await tmp(), settings: settings(o), now: () => noon, gh: good(vote), pub: () => ({ used: {}, merged: async (a, b, { done }) => done({ prs: [{ n: 1, who: 'a', at: '2026-12-28T10:00:00Z' }], people: { a: { name: null, pic: 'x' } }, to: b }) }) })
  await s.update(); assert.equal((await s.view()).board.votes, true)
  o.useGitHubLogin = false; await s.update(); const v = await s.view(); assert.equal(v.board.votes, false); assert.equal(v.board.week[0][4], 0)
  const never = makeStore({ dir: await tmp(), settings: settings({ useGitHubLogin: false, me: 'a' }), now: () => noon, gh: () => assert.fail('gh was used'), pub: () => ({ used: {}, merged: async () => {} }) }); await never.update()
  assert.equal((await never.view()).error, null)
})
test('pictures come only from GitHub’s picture server, and only once', async () => {
  let n = 0; const png = Buffer.from([0x89, 0x50, 1, 2]), urls = { a: 'https://avatars.githubusercontent.com/u/1?v=4', b: 'https://example.com/x.png' }
  const pic = makePics({ dir: await tmp(), urlOf: async l => urls[l], get: async u => { n++; assert.equal(u.searchParams.get('s'), '168'); return { ok: true, status: 200, arrayBuffer: async () => png } } })
  assert.match(await pic('a', 168), /^data:image\/png;base64,/); await pic('a', 168); assert.equal(await pic('b', 168), null); assert.equal(await pic('nobody', 168), null); assert.equal(n, 1)
})
test('login on but gh not signed in: merged pull requests only, and it says why', async () => {
  let n = 0; const s = makeStore({ dir: await tmp(), settings: settings({ useGitHubLogin: true, me: 'a' }), now: () => noon, gh: () => ({ used: {}, plan: async () => ({ prs: 1, votes: 1, work: [] }), voted: async () => ({ votes: [], people: {} }), merged: async () => { throw new GitHubError('gh isn’t signed in.', 'login') } }), pub: () => ({ used: {}, merged: async (a, b, { done }) => { n++; done({ prs: [{ n: 1, who: 'a', at: '2026-12-28T10:00:00Z' }], people: { a: { name: null, pic: 'x' } }, to: b }) } }) })
  await s.update(); const v = await s.view(); assert.equal(v.board.votes, false); assert.equal(v.board.week.length, 1); assert.equal(v.unsigned, 'gh isn’t signed in.'); assert.equal(v.error, null)
  await s.update(); assert.equal(n, 1)
})
test('signed in again: the login is tried after ten minutes, and too few requests no longer reads as signed out', async () => {
  let t = noon, mode = 'ok'; const ok = good(vote)
  const s = makeStore({ dir: await tmp(), settings: settings({ useGitHubLogin: true, me: 'a' }), now: () => t, pub: () => ({ used: {}, merged: async () => {} }),
    gh: (...a) => mode === 'ok' ? ok(...a) : { used: {}, plan: async () => ({ prs: 1, votes: 1, work: [] }), voted: async () => ({ votes: [], people: {} }), merged: async () => { throw new GitHubError(mode, mode) } } })
  await s.update(); mode = 'login'; t += 5 * 60e3; await s.update(true); assert.equal((await s.view()).unsigned, 'login')
  mode = 'limit'; t += 11 * 60e3; await s.update(); const v = await s.view()
  assert.equal(v.error.kind, 'limit'); assert.equal(v.unsigned, null); assert.equal(v.board.votes, true)
})
test('time left follows the real speed, and an unknown time is not guessed', () => {
  const run = { login: true, step: 'prs', total: null, read: { prs: 0, votes: 0 }, begun: 0 }
  assert.equal(progress(run, 5e3).left, null)
  run.total = { prs: 1000, votes: 0 }; assert.equal(progress(run, 5e3).left, null)
  run.read.prs = 250; assert.equal(progress(run, 10e3).left, 30); assert.equal(progress(run, 20e3).left, 60)
  run.read.prs = 5000; assert.equal(progress(run, 40e3).left, 0) // more than was counted
  const open = { login: false, step: 'prs', begun: 0, used: { requests: 10 }, total: { time: 100 }, read: { time: 25, prs: 900 } }
  assert.equal(progress(open, 5e3).left, 180); assert.equal(progress(open, 100e3).left, 300)
})
test('while the first reading runs, the panel is told what is read and how far it is', async () => {
  let go; const held = new Promise(ok => { go = ok }), told = []
  const s = makeStore({ dir: await tmp(), settings: settings({ useGitHubLogin: true, me: 'a' }), now: () => noon, gh: () => ({ used: {}, plan: async () => ({ prs: 400, votes: 100, work: [] }),
    merged: async (from, { tell }) => { tell?.(200); await held; return { prs: [], people: {} } }, voted: async (from, { tell }) => { tell(50); told.push((await s.view()).updating); return { votes: [], people: {} } } }) })
  const end = s.update(); await s.begun(); await new Promise(ok => setTimeout(ok, 20))
  const u = (await s.view()).updating; assert.deepEqual([u.step, u.done, u.total], ['prs', 200, 400]); assert.ok(u.part > .45 && u.part < .5); assert.equal(typeof u.left, 'number')
  go(); await end; assert.equal(told[0].step, 'prs'); assert.equal((await s.view()).updating, null)
})
test('your own place: the GitHub login of this computer, unless a name is typed', async () => {
  const o = { useGitHubLogin: true, me: '' }, two = { ...good(vote)(), me: async () => 'A' }
  const s = makeStore({ dir: await tmp(), settings: settings(o), now: () => noon, gh: () => two }); await s.update()
  let v = await s.view(); assert.equal(v.me, 'A'); assert.equal(v.board.week.find(r => r[5])[1], 'a')
  o.me = '@b'; assert.equal((await s.view()).me, 'b')
  o.me = ''; o.useGitHubLogin = false; v = await s.view(); assert.equal(v.me, ''); assert.ok(v.board.week.every(r => !r[5]))
})
test('the first opening has no board yet, and says it is reading', async () => {
  let go; const held = new Promise(ok => { go = ok })
  const s = makeStore({ dir: await tmp(), settings: settings({ useGitHubLogin: true, me: '' }), now: () => noon, gh: () => ({ used: {}, me: () => held, plan: async () => ({ prs: 0, votes: 0, work: [] }), merged: async () => ({ prs: [], people: {} }), voted: async () => ({ votes: [], people: {} }) }) })
  const end = s.update(); await s.begun(); const v = await s.view(); assert.equal(v.board, null); assert.ok(v.updating); go('a'); await end
})
test('the full page opens under the key this copy is installed with', async () => {
  const dir = await tmp(), open = async (keys, here) => { const ran = [], r = await makeFull({ dir, here, run: async a => { ran.push(a); return a[1] === 'list' ? { plugins: keys.map(pluginKey => ({ pluginKey })) } : {} } }).open(); return r.ok && ran[1][2] }
  assert.equal(await open(['a.leaderboard', 'b.leaderboard', 'b.other'], '/x/plugins/b.leaderboard/1f/src/full.mjs'), 'b.leaderboard')
  assert.equal(await open(['a.leaderboard', 'b.other'], '/some/folder/src/full.mjs'), 'a.leaderboard')
  assert.equal(await open(['a.leaderboard', 'b.leaderboard'], '/some/folder/src/full.mjs'), false); assert.equal(await open([], '/x'), false)
})
