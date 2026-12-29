// The page: draws what the worker read.
import { pics as makePics, tint } from './pics.js'

const page = document.body.dataset.page, app = document.getElementById('app'), root = document.documentElement
const ask = async (name, input, timeoutMs = 60000) => { try { return await orca.plugin.request(name, input, { timeoutMs }) } catch (e) { return { failed: e.message } } }
const pics = makePics(ask), tints = new Map()

/* theme: Orca's own, or the system's until Orca has said */
let scheme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
const light = () => scheme === 'light', theme = s => { scheme = s; root.classList.toggle('light', light()) }
theme(scheme)
try { orca.on('theme', t => { theme(t.colorScheme === 'light' ? 'light' : 'dark'); for (const e of app.querySelectorAll('[data-p]')) shade(e) }) } catch {}

/* words */
const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt() + ';')
const N = n => n.toLocaleString('en'), th = n => { const t = n % 100; return N(n) + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th') }, ord = n => n === 1 ? 'First' : th(n)
const prs = n => n === 1 ? 'PR merged' : 'PRs merged', vts = n => n === 1 ? 'vote' : 'votes', nm = p => p.me ? 'You' : p.name
const at = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
// A place stays on the line its name starts on; a word too long for the line ends in “…”.
const tag = (place, name, end = '') => { const [a, ...b] = String(name).split(/\s+/).filter(Boolean), w = (s, p = '') => `<span class="w">${p}${esc(s)}</span>`; return [w(a ?? '', place ? `<b>${N(place)}</b> ` : ''), ...b.map(s => w(s))].join(' ') + end }
const go = '<svg viewBox="0 0 9 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l5 5-5 5"/></svg>', bk = go.replace('M2 2l5 5-5 5', 'M7 2 2 7l5 5')
const grow = '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3h4v4M15 3l-5 5M7 15H3v-4M3 15l5-5"/></svg>'
const both = p => V ? `${N(p.merged)} ${prs(p.merged)}, ${N(p.votes)} ${vts(p.votes)}` : `${N(p.merged)} ${prs(p.merged)}`
const say = p => esc(`${nm(p)}, ${p.rank ? ord(p.rank) : 'no place yet'}, ${both(p)}`)

/* what the worker last said */
let got = null, B = null, V = true, D, P, me, first, span = 'week', sel = null, view = 'cover', by3 = 'sum', state = '', opener = '.see', note = ''
const score = p => p.merged + p.votes
const turn = r => ({ rank: r[0], login: r[1], name: r[2], merged: r[3], votes: r[4], me: !!r[5] })
const people = {}
const use = k => {
  span = k; D = people[k]; P = D.top; me = D.me; first = P[0] ?? me
}
const read = b => {
  B = b; V = b.votes
  if (!V) by3 = 'sum'
  for (const [k, rows] of [['week', b.week], ['today', b.day]]) {
    const all = rows.map(turn), mine = all.find(p => p.me) ?? { rank: 0, login: b.me, name: b.week.find(r => r[5])?.[2] ?? (b.me || 'You'), merged: 0, votes: 0, me: true }
    const above = all.filter(p => score(p) > score(mine)).map(score)
    // How many more it takes, and the place that gives: those with a higher score still stay ahead.
    const need = above.length ? Math.min(...above) - score(mine) : mine.rank ? 0 : 1
    people[k] = { all, top: all.slice(0, 6), me: mine, need, to: 1 + all.filter(p => !p.me && score(p) > score(mine) + need).length, change: k === 'week' ? b.change ?? 0 : 0 }
  }
}
const settle = () => {
  const l = sel?.login, was = first?.login
  if (!B) { state = 'failed-new'; me = { login: got?.me || '', name: 'You', merged: 0, votes: 0, me: true }; first = sel = me; return }
  if (!people.week.all.length) { state = 'failed-new' }
  if (view === 'all' && span === 'today' && !people.today.all.length) view = 'cover'
  use(span)
  if (B.week.length) {
    state = got.error || got.failed ? 'failed' : span === 'today' && !P.length ? 'empty' : ''
    sel = l && l !== was ? P.find(p => p.login === l) ?? first : first
  }
}

/* pictures */
const shade = e => { const t = tints.get(e.dataset.p); e.style.setProperty('--dim', !light() && t?.lum > .7 ? .8 : 1); if (e.classList.contains('amb')) e.style.setProperty('--glow', !light() && t?.lum > .7 ? .7 : 1) }
const colour = async (login, url) => { if (!tints.has(login)) { try { tints.set(login, await tint(url)) } catch { return } } }
const pic = p => `data-p="${esc(p.login)}"`
const paint = async e => {
  const l = e.dataset.p; if (!l) return
  let url = pics.now(l, 460)
  if (!url || !tints.has(l)) { url ??= await pics.get(l, 460); if (!url) return; await colour(l, url) }
  if (!e.isConnected) return
  e.style.backgroundImage = `url('${url}')`; shade(e)
  if (e.classList.contains('amb') || l === me.login) tone()
}
let lead = null
const tone = () => {
  const s = root.style, t = tints.get(lead?.login) ?? { hue: 0, sat: 0 }, m = tints.get(me.login)
  s.setProperty('--h', t.hue); s.setProperty('--s', t.sat); s.setProperty('--mine', m?.hue ?? t.hue)
  if (view === 'cover') app.classList.toggle('warm', t.sat < .08 && !!m)
}
const fill = () => { for (const e of app.querySelectorAll('[data-p]')) void paint(e) }

/* the cover */
const nums = p => `<span><b>${N(p.merged)}</b> ${prs(p.merged)}</span>` + (V ? `<wbr><i>+</i><span><b>${N(p.votes)}</b> ${vts(p.votes)}</span>` : '')
const btn = (p, inner, c = '') => `<button class="${c}" data-l="${esc(p.login)}" aria-label="${say(p)}">${inner}</button>`
const today = () => got?.stale ? new Date(B.today + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'Today'
const when = () => `<div class="when" role="group" aria-label="Time">${[['week', '7 days'], ['today', today()]].map(([k, t]) => `<button data-k="${k}" aria-pressed="${k === span}">${t}</button>`).join('')}</div>`
const more = n => V ? n === 1 ? 'merge or vote' : 'merges or votes' : n === 1 ? 'merge' : 'merges'
function card() {
  if (!me.login) return '<section class="you"><div class="top"><div><h2>Your place</h2><p class="mine">Add your GitHub name in this plugin’s settings to see it.</p></div></div></section>'
  const none = !me.rank, up = D.need
  return `<section class="you"><div class="top"><div><h2>${none ? 'No place yet' : `You’re ${ord(me.rank)}`}</h2>
 <p class="mine">${both(me)}</p></div>${btn(me, `<span class="pic" ${pic(me)}></span>`)}</div>
 <p class="more">${D.change > 0 ? `Up ${N(D.change)} ${D.change === 1 ? 'place' : 'places'} since yesterday.<br>` : ''}${up ? `${up === 1 ? 'One' : N(up)} ${none ? '' : 'more '}${more(up)}: ${D.to === 1 ? 'first' : th(D.to)} place.` : ''}</p></section>`
}
const see = k => `<button class="see" data-all>See all ${N(people[k].all.length)}${go}</button>`
const open = () => page === 'full' ? '' : `<button class="round open" data-full aria-label="Open full page">${grow}<span class="tip" aria-hidden="true">Open full page</span></button>`
const rule = () => V ? 'Ranked by PRs merged plus votes. Votes are 👍 on their issues and PRs.'
  : got.login ? `Ranked by PRs merged. ${got.unsigned ? esc(got.unsigned) : 'Votes couldn’t be read yet.'}` : 'Ranked by PRs merged. Votes are off. Turn on GitHub login in this plugin’s settings to count them.'
const fresh = () => note ? esc(note) : got.updating ? `Updating, ${Math.round(got.updating.part * 100)}%.` : `As of ${at(B.asOf)}.`
const foot = () => `<p class="rule">${rule()} <span class="now">${state === 'failed' ? '' : fresh()}</span></p>`
// The bar and the number under it are the same thing: how far this step is. PRs are found by when they last changed, so their count is not a number of merges.
const doing = u => u.step === 'votes' ? `Step 2 of 2: reading votes.\n${N(u.done)} of ${N(u.total)} issues and PRs.` : u.total ? `Step 1 of 2: finding merged PRs.\n${N(u.done)} of ${N(u.total)} recently updated PRs.` : u.left === null ? 'Asking GitHub how much to read.' : `Reading merged PRs on GitHub.\n${N(u.done)} so far.`
const part = u => Math.round(100 * (u.total ? u.done / u.total : u.part))
let mins = null // the minutes on screen; they go back up only when it’s clearly slower, so they don’t flicker
const left = u => {
  if (u.left === null) return 'Working out how long this takes.'
  const m = u.left / 60; if (mins === null || Math.round(m) < mins || m > mins + .75) mins = Math.round(m)
  return u.left < 45 ? 'Less than a minute left.' : mins < 2 ? 'About a minute left.' : `About ${mins} minutes left.`
}
function waiting() { // nothing to show yet: being read for the first time, or failed
  const u = got?.updating, e = got?.error, t = !got ? ['One moment', ''] : got.failed ? ['Couldn’t load', got.failed] : u ? ['Getting the ranking', doing(u)]
    : e ? ['Couldn’t load', `${e.text} There’s no earlier ranking to show.`] : B ? ['No one yet', 'No PRs merged in the last 7 days.'] : ['Getting the ranking', '']
  return { top: t, bar: u, again: !!(e || got?.failed) && !u }
}
function drawCover(move) {
  const none = state === 'failed-new'
  if (state === 'empty') { D = people.week; P = D.top; first = P[0] }
  const mineNow = state === 'empty' ? people.today.me : me, plain = !!state
  lead = plain ? (state === 'failed' ? first : mineNow) : sel
  const s = root.style, wide = innerWidth >= 1000, mid = innerWidth >= 560 && !wide, u = Math.min(innerWidth / 1280, innerHeight / 800); s.setProperty('--u', u)
  const Z = wide ? [124, 108, 96, 86, 78].map(z => z * u) : mid ? [132, 118, 106, 96, 88] : [112, 96, 84], five = innerWidth >= 1500
  s.setProperty('--five', five ? 'block' : 'none')
  if (wide) { const n = five ? 5 : 4; s.setProperty('--seeL', `${innerWidth * .056 + Z.slice(0, n).reduce((a, b) => a + b) + 26 * u * n + 6}px`); }
  const f = move ? 'fade' : '', w = none ? waiting() : null
  app.className = ''
  const msg = state === 'empty' ? ['Orca’s leaderboard, today', 'No one yet', `No PRs merged${V ? ' or votes' : ''} since midnight.`] : state === 'failed' ? ['Orca’s leaderboard', 'Couldn’t update', got.error?.text ?? got.failed] : none ? ['Orca’s leaderboard', ...w.top] : null
  const again = state === 'failed' ? !got.updating : w?.again
  const top = plain ? `<section class="lead msg" role="status"><div class="place">${msg[0]}</div><h1>${esc(msg[1])}</h1><p>${esc(msg[2])}</p>${w?.bar ? `<div class="wait" role="progressbar" aria-valuenow="${part(w.bar)}"><i style="width:${part(w.bar)}%"></i></div><p class="left">${left(w.bar)}</p>` : ''}${again ? '<button class="try" data-try>Try again</button>' : state === 'failed' ? `<button class="try" disabled>Trying… ${Math.round(got.updating.part * 100)}%</button>` : ''}</section>`
    : `<section class="lead"><div class="place">${th(sel.rank)} on Orca’s leaderboard</div><h1>${esc(nm(sel))}</h1><div class="nums">${nums(sel)}</div></section>`
  let rest = ''
  if (!none) {
    const next = (plain ? P.slice(0, 5) : P.slice(0, 6).filter(p => p !== sel)).slice(0, Z.length), list = state === 'empty' ? 'week' : span
    const seeB = see(list)
    if (state === 'empty') { D = people.today; me = D.me }
    rest = `${plain ? `<p class="last">${state === 'empty' ? 'Last 7 days' : `From ${at(B.asOf)}`}</p>` : ''}
 <ol class="next" style="--tall:${Z[0]}px">${next.map((p, i) => `<li style="--z:${Z[i]}px">${btn(p, `<span class="pic" ${pic(p)}></span><span class="rank">${th(p.rank)}</span><span class="tag" data-n="${esc(p.name)}">${tag(0, p.name)}</span><span class="got"><b>${N(p.merged)}</b> <span>${prs(p.merged)}</span></span>`, 'face')}</li>`).join('')}</ol>
 ${seeB}${card()}${foot()}`
  }
  const back = none && !me.login
  app.innerHTML = `${back ? '' : `<div class="amb ${f}" ${pic(lead)}></div>`}${plain && state !== 'failed' || back ? '' : `<div class="photo ${f} ${plain ? 'blur' : ''}" ${pic(lead)}></div>`}${state === 'empty' ? '<div class="open1" aria-hidden="true">1</div>' : ''}<div class="scrim"></div>
 ${top}${rest}${state.startsWith('failed') ? '' : when()}${none ? '' : open()}`
  tone(); fill()
  // the counts take one line when all of them fit on one, else two, so the row stays even
  const row = app.querySelector('.next'); if (row) { row.classList.remove('two'); row.classList.toggle('two', [...row.querySelectorAll('.got')].some(e => e.offsetHeight > parseFloat(getComputedStyle(e).lineHeight) * 1.5)) }
  if (wide && !none) { const r = [...app.querySelectorAll('.next .pic')].filter(e => e.offsetWidth).at(-1).getBoundingClientRect(); s.setProperty('--seeB', `${app.getBoundingClientRect().bottom - r.top - r.height / 2 - 24}px`) }
  const h = app.querySelector('h1'), box = h.parentElement, W = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) * 2
  let z = wide ? (plain ? 130 : 200) * u : mid ? (plain ? 84 : 120) : plain ? 52 : 80; const min = wide ? 96 * u : mid ? 64 : 44; h.style.whiteSpace = 'nowrap'; h.style.width = 'max-content'; h.style.fontSize = z + 'px'
  const w2 = h.offsetWidth; if (w2 > W) z = Math.max(min, z * W / w2 * .985); h.style.fontSize = z + 'px'; h.style.whiteSpace = ''; h.style.width = ''; h.style.maxWidth = W + 'px'
}

/* everyone */
const KEY = { sum: score, merged: p => p.merged, votes: p => p.votes }
function groups() {
  const f = KEY[by3], L = [...people[span].all]; if (!me.rank && me.login) L.push(me)
  L.sort((a, b) => f(b) - f(a) || b.me - a.me)
  const G = []; L.forEach((p, i) => { const g = G[G.length - 1]; if (g && f(g.p[0]) === f(p)) g.p.push(p); else G.push({ place: f(p) ? i + 1 : 0, p: [p] }) }); return G
}
const dim = (on, n, w) => `<span>${on ? '<b>' : ''}${N(n)}${on ? '</b>' : ''} ${w}</span>`
function count(p, short) { const m = dim(by3 !== 'votes', p.merged, short ? (p.merged === 1 ? 'PR' : 'PRs') : prs(p.merged)), v = dim(by3 !== 'merged', p.votes, vts(p.votes)); return !V ? m : by3 === 'votes' ? `${v}, ${m}` : `${m}, ${v}` }
function row(p, place, c, short) {
  const w = place ? th(place) : 'no place'
  return `<li class="${p.me ? 'self' : c}"${p.me ? ' id="me"' : ''}><a href="https://github.com/${encodeURIComponent(p.login)}" data-go aria-label="${esc(`${p.name}, ${w}, ${both(p)}. Open on GitHub`)}"><img alt="" data-i="${esc(p.login)}" data-s="${c === 'p1' ? 460 : 168}"><span><strong data-n="${esc(p.name)}">${c === 'p1' ? '<i>First</i>' : ''}${c !== 'p1' && place && !short ? tag(place, p.name, p.me ? ' (you)' : '') : esc(p.name) + (p.me ? ' (you)' : '')}</strong><small>${count(p, short && !p.me)}</small></span></a></li>`
}
let eye = null
const shown = async i => { const url = await pics.get(i.dataset.i, +i.dataset.s); if (url) i.src = url }
function drawAll(move) {
  lead = first; const wide = innerWidth >= 1000, G = groups(), mine = G.find(g => g.p.some(p => p.me)), I = me, total = people[span].all.length
  let out = '', opened = false; for (const g of G) {
    const many = g.p.length > 3 || !g.place
    if (many) {
      if (opened) out += '</ol>'; opened = false
      const zero = !V || by3 === 'merged' ? 'No PRs merged yet' : by3 === 'votes' ? 'No votes yet' : 'No place yet'
      out += `<div class="tie"><h3>${g.place ? th(g.place) : zero}</h3><p>${N(g.p.length)} ${g.p.length === 1 ? 'person' : 'people'}${g.place ? ' share this place' : ''}</p></div><ol class="ppl crowd">${g.p.map(p => row(p, g.place, '', true)).join('')}</ol>`
    } else { if (!opened) out += '<ol class="ppl">'; opened = true; out += g.p.map(p => row(p, g.place, g.place === 1 && g.p.length === 1 ? 'p1' : g.place < 4 ? 'p2' : '')).join('') }
  }
  if (opened) out += '</ol>'
  const why = V ? { sum: 'Ranked by PRs merged plus votes. Votes are 👍 on their issues and PRs.', merged: 'Ranked by PRs merged.', votes: 'Ranked by votes received: 👍 on their issues and PRs.' }[by3] : rule()
  const head = `<div class="head"><h2>All ${N(total)} people</h2><p>${why} <span class="now">${state === 'failed' ? `From ${at(B.asOf)}.` : fresh()}</span></p></div>`
  const bar = `<div class="bar"><button class="back" data-back>${bk}Back</button>${wide ? head : ''}${when()}${V ? `<div class="when by" role="group" aria-label="Rank by">${[['sum', 'PRs + votes'], ['merged', 'PRs merged'], ['votes', 'Votes']].map(([k, t]) => `<button data-by="${k}" aria-pressed="${k === by3}">${t}</button>`).join('')}</div>` : ''}</div>`
  app.className = 'warm'
  app.innerHTML = `<div class="amb" ${pic(first)}></div><div class="all">${wide ? `<div class="side">${bar}</div>` : bar}
 <div class="scroll ${move ? 'fade' : ''}" tabindex="-1">${wide ? '' : head}${out}</div>
 ${mine ? `<button class="pin" data-me><img alt="" data-i="${esc(I.login)}" data-s="168"><div><strong>${mine.place ? `You’re ${ord(mine.place)}` : 'No place yet'}</strong><small>${!V ? both(I) : by3 === 'votes' ? `${N(I.votes)} ${vts(I.votes)}, ${N(I.merged)} ${prs(I.merged)}` : both(I)}</small></div><em>Show</em></button>` : ''}</div>`
  tone(); fill()
  const box = app.querySelector('.scroll'), el = document.getElementById('me'), pin = app.querySelector('.pin'), em = pin?.querySelector('em')
  const look = () => { const r = el.getBoundingClientRect(), here = r.top > 60 && r.bottom < innerHeight - 60; em.textContent = here ? 'Top' : 'Show'; pin.setAttribute('aria-label', here ? 'Back to the top' : `Show your place. ${pin.querySelector('strong').textContent}`) }
  if (pin) { box.onscroll = look; look() }
  eye?.disconnect(); eye = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { eye.unobserve(e.target); void shown(e.target) } }, { root: box, rootMargin: '600px 0px' })
  for (const i of box.querySelectorAll('img[data-i]')) eye.observe(i)
  if (pin) void shown(pin.querySelector('img'))
}
function toMe() {
  const box = app.querySelector('.scroll'), el = document.getElementById('me')
  if (app.querySelector('.pin em').textContent === 'Top') { box.scrollTop = 0; return }
  const tie = el.closest('.crowd')?.previousElementSibling, top = (tie || el).getBoundingClientRect().top; box.scrollTop += top - (innerWidth >= 1000 ? 60 : innerWidth >= 560 ? 110 : 140)
}

/* drawing, and what happens on a press */
function draw(move) { if (move) document.body.classList.add('moved'); settle(); view === 'all' && B?.week.length ? drawAll(move) : drawCover(move) }
const focus = s => app.querySelector(s)?.focus({ preventScroll: true })
function back() { view = 'cover'; draw(true); focus('.see') }
app.onclick = async e => {
  const t = s => e.target.closest(s); let k
  if (k = t('[data-go]')) { e.preventDefault(); try { await orca.shell.openExternal(k.href) } catch {} return }
  if (k = t('[data-full]')) { k.disabled = true; const r = await ask('full.open'); k.disabled = false; if (!r?.ok) { note = `The full page couldn’t open: ${r?.error ?? r?.failed ?? 'no reason given'}`; draw() } return }
  if (k = t('[data-k]')) { if (k.dataset.k === span) return; span = k.dataset.k; draw(true); focus(`[data-k=${span}]`); return }
  if (k = t('[data-by]')) { by3 = k.dataset.by; draw(true); focus(`[data-by=${by3}]`); return }
  if (t('[data-all]')) { if (state === 'empty') span = 'week'; view = 'all'; draw(true); scrollTo(0, 0); focus('.back'); return }
  if (t('[data-back]')) return back()
  if (t('[data-me]')) return toMe()
  if (k = t('[data-try]')) { k.textContent = 'Trying…'; k.disabled = true; return load(true) }
  const b = t('[data-l]'); if (!b) return
  if (state === 'empty') { span = 'week'; settle() } else if (state) return
  const p = P.find(x => x.login === b.dataset.l) ?? (me.rank && b.dataset.l === me.login ? me : null); if (!p) return
  sel = p === sel ? first : p; draw(true); scrollTo(0, 0); focus(`[data-l="${CSS.escape(first.login)}"]`)
}
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (view === 'all') back(); else if (sel !== first && !state) { sel = first; draw(true) } })
/* a name cut short shows in full while it is pointed at, or reached with the keyboard */
const full = Object.assign(document.createElement('span'), { className: 'tip whole', ariaHidden: 'true' }); document.body.append(full)
const unname = () => full.classList.remove('on')
const name = e => {
  const n = e.target.closest?.('.face,.ppl a')?.querySelector('[data-n]')
  if (!n || !(n.scrollHeight > n.clientHeight + 1 || [...n.querySelectorAll('.w')].some(w => w.scrollWidth > w.clientWidth))) return unname()
  full.textContent = n.dataset.n; const r = n.getBoundingClientRect(), w = full.offsetWidth, h = full.offsetHeight
  full.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`; full.style.top = `${Math.max(8, r.top - h - 6)}px`; full.classList.add('on')
}
document.addEventListener('mouseover', name); document.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) name(e) })
document.documentElement.addEventListener('mouseleave', unname); document.addEventListener('focusout', unname); document.addEventListener('scroll', unname, true); document.addEventListener('click', unname, true)
let w0 = innerWidth
const redraw = () => { unname(); const y = app.querySelector('.scroll')?.scrollTop, same = w0 === innerWidth, f = app.contains(document.activeElement) ? ['back', 'see', 'pin', 'open', 'try'].find(c => document.activeElement.classList.contains(c)) : null; draw(); if (same && y) { const b = app.querySelector('.scroll'); if (b) b.scrollTop = y } if (f) focus('.' + f); w0 = innerWidth }
addEventListener('resize', redraw)

/* reading: once on opening, again when one comes back to it, and every few seconds only while an update runs */
let timer = 0, last = '', asking = false
async function load(force = false) {
  if (asking && !force) return
  asking = true; const r = await ask('board.get', { force }); asking = false
  const was = got; got = r.failed ? { ...(was ?? {}), failed: r.failed } : r
  if (r.board) read(r.board)
  // Only a real change redraws; progress just rewrites its own words.
  const sign = JSON.stringify([r.failed, r.board?.asOf, r.board?.votes, r.board?.me, r.stale, !!r.updating, r.updating?.step, r.error?.at, r.login, r.unsigned])
  const bar = !B && !got.failed && got.updating && app.querySelector('.wait')
  if (sign === last && bar) { // the first reading: the same page, with new numbers
    const u = got.updating, n = part(u); bar.setAttribute('aria-valuenow', n); bar.firstChild.style.width = `${n}%`
    app.querySelector('.msg p').textContent = doing(u); app.querySelector('.left').textContent = left(u)
  } else if (sign !== last || !B) { last = sign; if (!r.failed) note = ''; redraw() }
  else { const n = app.querySelector('.now'); if (n && state !== 'failed') n.textContent = fresh(); else if (got.updating) redraw() }
  clearTimeout(timer); if (got.updating) timer = setTimeout(load, 3000)
}
try { orca.plugin.on('board.changed', () => void load()) } catch {}
let seen = Date.now()
const again = () => { if (Date.now() - seen > 60e3) { seen = Date.now(); void load() } }
addEventListener('pointerenter', again); document.addEventListener('pointerenter', again); addEventListener('focus', again); document.addEventListener('visibilitychange', again)
draw(); void load()
