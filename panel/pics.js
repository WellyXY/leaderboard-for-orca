// Pictures come from the worker as data, asked for only when they are about to be seen.
export const pics = ask => {
  const have = new Map(), asked = new Map(), queue = { 168: [], 460: [] }; let busy = 0
  const key = (l, s) => `${s} ${l}`
  const pump = () => {
    while (busy < 3) {
      const size = queue[460].length ? 460 : 168, some = queue[size].splice(0, size === 460 ? 1 : 12)
      if (!some.length) return
      busy++
      ask('pics.get', { size, logins: some.map(x => x.login) }).then(r => {
        for (const x of some) {
          if (r?.pics && x.login in r.pics) { const url = r.pics[x.login]; if (url) have.set(key(x.login, size), { url }); else asked.delete(key(x.login, size)); x.ok(url) }
          else if (r?.pics && x.turn < 4) queue[size].push({ ...x, turn: x.turn + 1 }) // did not fit in one answer
          else { asked.delete(key(x.login, size)); x.ok(null) }
        }
      }).finally(() => { busy--; pump() })
    }
  }
  const get = (login, size) => {
    const k = key(login, size)
    if (!asked.has(k)) asked.set(k, new Promise(ok => { queue[size].push({ login, turn: 0, ok }); queueMicrotask(pump) }))
    return asked.get(k)
  }
  return { get, now: (login, size) => have.get(key(login, size))?.url ?? null }
}

/** The picture's own colour, weighed towards its vivid parts. */
export const tint = async url => {
  const i = new Image(); i.src = url; await i.decode()
  const c = document.createElement('canvas'); c.width = c.height = 24
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, 24, 24); x.drawImage(i, 0, 0, 24, 24)
  const d = x.getImageData(0, 0, 24, 24).data; let X = 0, Y = 0, W = 0, lum = 0
  for (let k = 0; k < d.length; k += 4) {
    const r = d[k] / 255, g = d[k + 1] / 255, b = d[k + 2] / 255, v = Math.max(r, g, b), low = Math.min(r, g, b), n = v - low; lum += (r + g + b) / 3
    if (!n) continue
    const h = (v === r ? ((g - b) / n + 6) % 6 : v === g ? (b - r) / n + 2 : (r - g) / n + 4) / 6, w = (n / v) ** 2 * v
    X += Math.cos(h * 2 * Math.PI) * w; Y += Math.sin(h * 2 * Math.PI) * w; W += w
  }
  return { hue: Math.round((Math.atan2(Y, X) * 180 / Math.PI + 360) % 360), sat: Math.round(Math.min(1, W / 576 * 5) * 100) / 100, lum: Math.round(lum / 576 * 100) / 100 }
}
