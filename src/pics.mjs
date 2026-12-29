// GitHub profile pictures, kept in the plugin's folder so each is downloaded once a week at most.
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const WEEK = 7 * 864e5, MOST = 700e3
const kind = b => b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.subarray(0, 3).toString('latin1') === 'GIF' ? 'image/gif' : b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null

export const makePics = ({ dir, urlOf, get = fetch, now = Date.now }) => {
  const box = path.join(dir, 'pics'), busy = new Map()
  let ready = null
  const open = () => ready ??= (async () => {
    await fs.mkdir(box, { recursive: true, mode: 0o700 })
    for (const f of await fs.readdir(box)) { const p = path.join(box, f); try { if (now() - (await fs.stat(p)).mtimeMs > 4 * WEEK) await fs.unlink(p) } catch {} }
  })()
  const one = async (login, size) => {
    await open()
    const from = await urlOf(login); if (!from) return null
    const url = new URL(from)
    if (url.protocol !== 'https:' || url.hostname !== 'avatars.githubusercontent.com') return null
    url.searchParams.set('s', size)
    const file = path.join(box, createHash('sha256').update(url.href).digest('hex').slice(0, 32)), name = b => `data:${kind(b)};base64,${b.toString('base64')}`
    let old = null; try { old = await fs.readFile(file); if (now() - (await fs.stat(file)).mtimeMs < WEEK) return name(old) } catch {}
    try {
      const r = await get(url, { headers: { 'user-agent': 'leaderboard-reader' }, redirect: 'error', signal: AbortSignal.timeout(15e3) }), b = Buffer.from(await r.arrayBuffer())
      if (!r.ok || b.length > MOST || !kind(b)) throw new Error(`picture ${r.status}`)
      await fs.writeFile(file, b, { mode: 0o600 }); return name(b)
    } catch { return old ? name(old) : null }
  }
  return (login, size) => {
    const k = `${size} ${login}`; if (!busy.has(k)) busy.set(k, one(login, size).finally(() => busy.delete(k)))
    return busy.get(k)
  }
}
