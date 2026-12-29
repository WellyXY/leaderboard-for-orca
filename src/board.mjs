// The rules: score = pull requests merged into main + 👍 received on one's own issues and pull requests.
// Pure functions, no network and no files. Days are Pacific Time, so everyone sees the same board.
export const ZONE = 'America/Los_Angeles'
const parts = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const split = t => Object.fromEntries(parts.formatToParts(new Date(t)).map(p => [p.type, p.value]))
export const iso = t => new Date(t).toISOString().slice(0, 19) + 'Z'
/** The Pacific day of a moment, as 2026-12-28. */
export const day = t => { const p = split(t); return `${p.year}-${p.month}-${p.day}` }
/** Minutes since midnight, Pacific. */
export const minutes = t => { const p = split(t); return p.hour * 60 + +p.minute }
export const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
/** The first moment of a Pacific day; tries both offsets, so a clock change cannot shift it. */
export const dayStart = d => { for (const h of [7, 8]) { const t = Date.parse(`${d}T0${h}:00:00Z`); if (day(t) === d && minutes(t) === 0) return t } throw new Error(`No midnight on ${d}`) }

/** Same score, same place: 1, 2, 2, 4. */
export const places = score => {
  const order = [...score.values()].sort((a, b) => b - a), at = new Map()
  order.forEach((s, i) => { if (!at.has(s)) at.set(s, i + 1) })
  return new Map([...score].map(([who, s]) => [who, at.get(s)]))
}

/** prs: [{who, at}], votes: [{who, at}] or null when votes cannot be read; days a to b, both included. */
export const rank = (prs, votes, a, b, cut) => {
  const P = new Map(), V = new Map(), from = dayStart(a), to = Math.min(dayStart(addDays(b, 1)) - 1, Date.parse(cut))
  const add = (map, rows) => { for (const r of rows) { const t = Date.parse(r.at); if (t >= from && t <= to) map.set(r.who, (map.get(r.who) ?? 0) + 1) } }
  add(P, prs); add(V, votes ?? [])
  const score = new Map([...new Set([...P.keys(), ...V.keys()])].map(w => [w, (P.get(w) ?? 0) + (V.get(w) ?? 0)])), R = places(score)
  return [...score].map(([login, s]) => ({ login, rank: R.get(login), merged: P.get(login) ?? 0, votes: V.get(login) ?? 0, score: s }))
    .sort((x, y) => x.rank - y.rank || y.merged - x.merged || (x.login.toLowerCase() < y.login.toLowerCase() ? -1 : 1))
}

/** Both boards, and how far each of my places moved since the end of yesterday. */
export const boards = ({ prs, votes, people, me, cut }) => {
  const today = day(cut), name = w => people[w]?.name?.trim() || w
  const row = r => [r.rank, r.login, name(r.login), r.merged, r.votes, r.login.toLowerCase() === me.toLowerCase() ? 1 : 0]
  const week = rank(prs, votes, addDays(today, -6), today, cut), before = rank(prs, votes, addDays(today, -7), addDays(today, -1), cut)
  const mine = rows => rows.find(r => r.login.toLowerCase() === me.toLowerCase()), was = mine(before), now = mine(week)
  return { asOf: cut, today, me, votes: votes !== null, change: was && now ? was.rank - now.rank : null, week: week.map(row), day: rank(prs, votes, today, today, cut).map(row) }
}
