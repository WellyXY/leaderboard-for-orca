// Everything asked of GitHub is here, and all of it only reads. Two ways:
//   gh      the queries below, through `gh api graphql`; the login stays inside gh
//   public  GitHub's search without a login: 10 requests a minute, and no way to see who voted when
import { execFile } from 'node:child_process'
import path from 'node:path'
import { iso } from './board.mjs'

export const REPO = 'stablyai/orca', KEEP = 1500 // requests an hour always left for your other tools
const BORN = Date.parse('2026-03-01T00:00:00Z'), MIN = 60e3
export class GitHubError extends Error { constructor(message, kind = 'other') { super(message); this.kind = kind } }

export const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const sleep = (ms, signal) => new Promise((ok, no) => {
  if (signal?.aborted) return no(signal.reason)
  const stop = () => { clearTimeout(timer); no(signal.reason) }, timer = setTimeout(() => { signal?.removeEventListener('abort', stop); ok() }, ms)
  signal?.addEventListener('abort', stop, { once: true })
})
/** Words for a connection that failed, with the system's own code so it can be looked up. */
export const offline = code => new GitHubError(`This computer can’t reach GitHub. Check the internet connection${code ? ` (${code})` : ''}.`, 'offline')

const PERSON = '__typename login avatarUrl(size:168) ... on User{name}'
const Q = {
  prs: `query($after:String){rateLimit{cost remaining resetAt} repository(owner:"stablyai",name:"orca"){pullRequests(states:MERGED,first:100,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{number baseRefName mergedAt updatedAt author{${PERSON}}}}}}`,
  last: `query($q:String!,$after:String){rateLimit{cost remaining resetAt} search(type:ISSUE,first:100,query:$q,after:$after){pageInfo{hasNextPage endCursor} nodes{...on Issue{id reactions(content:THUMBS_UP,last:1){nodes{createdAt}}} ...on PullRequest{id reactions(content:THUMBS_UP,last:1){nodes{createdAt}}}}}}`,
  votes: `query($ids:[ID!]!){rateLimit{cost remaining resetAt} nodes(ids:$ids){...on Issue{number author{${PERSON}} reactions(content:THUMBS_UP,last:20){totalCount nodes{createdAt user{login}}}} ...on PullRequest{number author{${PERSON}} reactions(content:THUMBS_UP,last:20){totalCount nodes{createdAt user{login}}}}}}`,
  more: `query($n:Int!,$before:String){rateLimit{cost remaining resetAt} repository(owner:"stablyai",name:"orca"){issueOrPullRequest(number:$n){...on Issue{reactions(content:THUMBS_UP,last:100,before:$before){pageInfo{hasPreviousPage startCursor} nodes{createdAt user{login}}}} ...on PullRequest{reactions(content:THUMBS_UP,last:100,before:$before){pageInfo{hasPreviousPage startCursor} nodes{createdAt user{login}}}}}}}`,
  me: 'query{rateLimit{cost remaining resetAt} viewer{login}}',
  counts: n => `query(${Array.from({ length: n }, (_, i) => `$q${i}:String!`).join(',')}){rateLimit{cost remaining resetAt} ${Array.from({ length: n }, (_, i) => `c${i}:search(type:ISSUE,query:$q${i}){issueCount}`).join(' ')}}`
}

const runGh = (args, signal) => new Promise((ok, no) => {
  const env = { ...process.env, PATH: [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(path.delimiter), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }
  delete env.GH_DEBUG
  execFile('gh', args, { env, signal, timeout: 60e3, killSignal: 'SIGKILL', maxBuffer: 1 << 26 }, (err, out, errText) => {
    if (signal?.aborted) return no(signal.reason)
    ok({ out, err: errText ?? '', code: err?.code, killed: !!err?.killed })
  })
})

export const viaGh = ({ run = runGh, wait = sleep, log = () => {} } = {}) => {
  const used = { requests: 0, points: 0, remaining: null, resetAt: null }
  const ask = async (query, vars, signal) => {
    const args = ['api', 'graphql', '-f', `query=${query}`]
    for (const [k, v] of Object.entries(vars)) if (Array.isArray(v)) for (const x of v) args.push('-f', `${k}[]=${x}`)
    else if (v !== null && v !== undefined) args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`)
    for (let turn = 0; ; turn++) {
      const r = await run(args, signal); used.requests++
      if (r.code === 'ENOENT') throw new GitHubError('Votes need the gh command, which isn’t on this computer.', 'login')
      let d = null; try { d = JSON.parse(r.out) } catch {}
      if (d?.data?.rateLimit && !d.errors) {
        const l = d.data.rateLimit; used.points += l.cost; used.remaining = l.remaining; used.resetAt = l.resetAt
        if (l.remaining < KEEP) throw new GitHubError(`Paused, to leave GitHub requests for your other tools. They refill at ${clock(l.resetAt)}.`, 'limit')
        return d.data
      }
      const said = `${r.err} ${d?.message ?? ''} ${d?.errors?.map(e => `${e.type ?? ''} ${e.message}`).join(' ') ?? ''}`
      // Without a readable login gh still asks, and GitHub refuses it by the computer's address.
      if (r.code === 4 || /gh auth login|HTTP 401|Bad credentials|limit exceeded for \d+\.\d+/i.test(said)) throw new GitHubError('Votes need a GitHub sign-in on this computer.', 'login')
      if (/error connecting|dial tcp|no such host|network is unreachable|could not resolve|connection refused/i.test(said)) throw offline(/no such host|could not resolve/i.test(said) ? 'no such host' : '')
      const slow = /secondary rate|abuse/i.test(said)
      if (!slow && /rate limit|RATE_LIMITED/i.test(said)) throw new GitHubError('GitHub’s hourly limit for your login is used up.', 'limit')
      if (turn >= 3) throw new GitHubError(slow ? 'GitHub asked for a pause. Try again in a few minutes.' : r.killed ? 'GitHub took too long to answer.' : `GitHub answered with an error: ${said.trim().slice(0, 140) || 'no reason given'}`)
      log(`retry ${turn + 1}: ${said.trim().slice(0, 200)}`)
      await wait(slow ? MIN * (turn + 1) : 2e3 * 2 ** turn, signal)
    }
  }
  /** Everything merged since `from`. Newest update first: a merge is an update, so none can be missed. */
  const merged = async (from, { signal, tell = () => {}, prs = [], people = {} } = {}) => {
    let after = null, seen = 0
    for (;;) {
      const p = (await ask(Q.prs, { after }, signal)).repository.pullRequests
      for (const n of p.nodes) if (n.author?.__typename === 'User' && n.baseRefName === 'main' && Date.parse(n.mergedAt) >= from) {
        prs.push({ n: n.number, who: n.author.login, at: n.mergedAt }); people[n.author.login] = { name: n.author.name || null, pic: n.author.avatarUrl }
      }
      const last = p.nodes.at(-1); tell(seen += p.nodes.length)
      if (!p.pageInfo.hasNextPage || !last || Date.parse(last.updatedAt) < from) return { prs, people }
      after = p.pageInfo.endCursor
    }
  }
  const find = (s, e) => `repo:${REPO} reactions:>=1 created:${iso(s)}..${iso(e)}`
  // GitHub's search gives at most 1,000 results, so the time is cut until each piece holds fewer.
  const pieces = async (to, signal) => {
    let open = [], out = []
    for (let t = BORN; t <= to; t += 14 * 864e5) open.push([t, Math.min(t + 14 * 864e5 - 1e3, to)])
    while (open.length) {
      const next = []
      for (let i = 0; i < open.length; i += 30) {
        const some = open.slice(i, i + 30), d = await ask(Q.counts(some.length), Object.fromEntries(some.map(([s, e], j) => [`q${j}`, find(s, e)])), signal)
        some.forEach(([s, e], j) => {
          const n = d[`c${j}`].issueCount
          if (n > 900 && e - s > 2e3) { const k = Math.ceil(n / 700), step = Math.ceil((e - s) / k / 1e3) * 1e3; for (let t = s; t <= e; t += step) next.push([t, Math.min(t + step - 1e3, e)]) }
          else if (n) out.push([s, e, n])
        })
      }
      open = next
    }
    return out
  }
  /** How much there is to read, asked first so the time left can be worked out: `prs` pull requests, and the pieces that hold the votes. */
  const plan = async (from, now, { signal } = {}) => {
    const prs = (await ask(Q.counts(1), { q0: `repo:${REPO} is:pr is:merged updated:>=${iso(from)}` }, signal)).c0.issueCount, work = await pieces(now, signal)
    return { prs, work, votes: work.reduce((a, w) => a + w[2], 0) }
  }
  /** Every 👍 given since `from`, on any issue or pull request. A vote does not mark the page as updated, so the time of
   *  the last vote is looked up on all of them, and the votes themselves only where that one is new: a third of the time. */
  const voted = async (from, { work: all, signal, tell = () => {}, votes = [], people = {} }) => {
    const work = [...all], ids = [], deep = []; let seen = 0
    const keep = (item, nodes) => {
      const who = item.author?.__typename === 'User' ? item.author : null
      if (who) for (const v of nodes) if (v.user && !v.user.login.endsWith('[bot]') && v.user.login !== who.login && Date.parse(v.createdAt) >= from) {
        votes.push({ n: item.number, who: who.login, by: v.user.login, at: v.createdAt }); people[who.login] = { name: who.name || null, pic: who.avatarUrl }
      }
    }
    const one = async ([s, e]) => {
      for (let after = null; ;) {
        const p = (await ask(Q.last, { q: find(s, e), after }, signal)).search
        for (const i of p.nodes) if (Date.parse(i?.reactions?.nodes[0]?.createdAt) >= from) ids.push(i.id)
        tell(seen += p.nodes.length)
        if (!p.pageInfo.hasNextPage) return
        after = p.pageInfo.endCursor
      }
    }
    const read = async some => {
      for (const i of (await ask(Q.votes, { ids: some }, signal)).nodes) if (i) {
        const v = i.reactions.nodes
        i.reactions.totalCount > v.length && v.length && Date.parse(v[0].createdAt) >= from ? deep.push(i) : keep(i, v)
      }
    }
    // Three at a time, with the pull requests as a fourth: GitHub blocked six.
    const three = (list, f) => Promise.all([1, 2, 3].map(async () => { while (list.length) await f(list.shift()) }))
    await three(work, one)
    const lots = [], fresh = [...new Set(ids)]; while (fresh.length) lots.push(fresh.splice(0, 50))
    await three(lots, read)
    for (const i of deep) for (let before = null; ;) {
      const r = (await ask(Q.more, { n: i.number, before }, signal)).repository.issueOrPullRequest.reactions
      keep(i, r.nodes)
      if (!r.pageInfo.hasPreviousPage || Date.parse(r.nodes[0].createdAt) < from) break
      before = r.pageInfo.startCursor
    }
    return { votes, people }
  }
  /** Whose login this is, for the "You" card. */
  const me = async ({ signal } = {}) => (await ask(Q.me, {}, signal)).viewer.login
  return { used, me, plan, merged, voted }
}

export const viaPublic = ({ get = fetch, wait = sleep, now = Date.now, log = () => {} } = {}) => {
  const used = { requests: 0, points: 0, remaining: null, resetAt: null, waited: 0 }
  const page = async (s, e, n, signal) => {
    const q = `repo:${REPO} is:pr is:merged base:main merged:${iso(s)}..${iso(e)}`
    for (let turn = 0; ; turn++) {
      let r
      try { r = await get(`https://api.github.com/search/issues?per_page=100&page=${n}&q=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'leaderboard-reader', accept: 'application/vnd.github+json' }, signal: AbortSignal.any([AbortSignal.timeout(30e3), ...signal ? [signal] : []]) }) } catch (x) {
        if (signal?.aborted) throw signal.reason
        if (turn < 1) { await wait(2e3, signal); continue }
        throw offline(x.name === 'TimeoutError' ? 'no answer in 30 seconds' : x.cause?.code ?? x.message)
      }
      used.requests++; used.remaining = Number(r.headers.get('x-ratelimit-remaining') ?? 1); used.resetAt = r.headers.get('x-ratelimit-reset') * 1e3
      const pause = async least => { const ms = Math.max(least, used.resetAt - now() + 1500); used.waited += ms; await wait(Math.min(ms, 2 * MIN), signal) }
      if (r.status === 403 || r.status === 429) { if (turn >= 4) throw new GitHubError(`GitHub’s limit without a login is used up. It resets at ${clock(used.resetAt)}.`, 'limit'); log(`limit ${r.status}`); await pause(Number(r.headers.get('retry-after') ?? 5) * 1e3); continue }
      if (!r.ok) { if (turn >= 3 || r.status < 500) throw new GitHubError(`GitHub answered with error ${r.status}.`); await wait(3e3 * 2 ** turn, signal); continue }
      const d = await r.json()
      if (used.remaining <= 0) await pause(0)
      if (d.incomplete_results && turn < 3) { log('incomplete, again'); continue }
      return d
    }
  }
  /** Pull requests merged in one stretch of time, oldest stretch first; `done` is told after each, so a stop loses little. */
  const merged = async (from, to, { signal, tell = () => {}, done = () => {} } = {}) => {
    const open = []; for (let t = from; t <= to; t += 8 * 36e5) open.push([t, Math.min(t + 8 * 36e5 - 1e3, to)])
    while (open.length) {
      const [s, e] = open.shift(), first = await page(s, e, 1, signal)
      if (first.total_count > 900 && e - s > 2e3) { const m = s + Math.floor((e - s) / 2e3) * 1e3; open.unshift([s, m], [m + 1e3, e]); continue }
      const items = first.items
      for (let n = 2; items.length < first.total_count && n <= 10; n++) { const d = await page(s, e, n, signal); if (!d.items.length) break; items.push(...d.items) }
      const prs = [], people = {}
      for (const i of items) if (i.user?.type === 'User') { prs.push({ n: i.number, who: i.user.login, at: i.pull_request.merged_at }); people[i.user.login] = { name: null, pic: i.user.avatar_url } }
      done({ prs, people, to: e }); tell(e)
    }
  }
  return { used, merged }
}
