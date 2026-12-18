import http from 'node:http'
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  statSync,
  readdirSync,
  lstatSync,
  realpathSync,
  unlinkSync,
  linkSync
} from 'node:fs'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, dirname, sep } from 'node:path'
import {
  day,
  mutate,
  check,
  validateVersion,
  canAccessProject,
  redactProjectForUser,
  createSampleProject,
  migrateBoardV1,
  normalizeInviteInput
} from './domain.mjs'
import {
  createAuthStore,
  publicUser,
  buildSetCookie,
  buildCookie,
  parseSessionCookie,
  sha256Hex,
  GOOGLE_NONCE_COOKIE,
  atomicWriteJson,
  readJsonOrDefault,
  updateEnvFile,
  verifyGoogleIdToken
} from './auth.mjs'
import {
  handoff,
  captureTasks,
  breakdownTask,
  projectBrief,
  rebalanceSuggestion,
  scanImage,
  testGeminiConnection,
  analystReply,
  ALLOWED_MODELS,
  resolveModel
} from './gemini.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const pub = join(root, 'public')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
}

function buildCsp() {
  const hasGoogle = Boolean(process.env.GOOGLE_CLIENT_ID)
  const scriptSrc = hasGoogle ? "script-src 'self' https://accounts.google.com" : "script-src 'self'"
  const frameSrc = hasGoogle ? "frame-src 'self' https://accounts.google.com" : "frame-src 'self'"
  const connectSrc = hasGoogle ? "connect-src 'self' https://accounts.google.com" : "connect-src 'self'"
  return [
    "default-src 'self'",
    scriptSrc,
    connectSrc,
    frameSrc,
    hasGoogle ? "img-src 'self' data: blob: https://*.googleusercontent.com" : "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "font-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'none'"
  ].join('; ')
}

function resolvePublicFile(pathname) {
  const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  if (clean === '/' || clean === '/board' || clean === '/login' || clean === '/auth') {
    return join(pub, 'index.html')
  }
  const rel = clean.slice(1)
  if (/^[\w-]+\.(html|mjs|css)$/.test(rel)) {
    return rel === 'domain.mjs' ? join(root, rel) : join(pub, rel)
  }
  if (/^vendor\/[\w-]+\.(mjs|js|txt)$/.test(rel)) {
    return join(pub, rel)
  }
  if (/^vendor\/fonts\/[\w-]+\.woff2$/.test(rel)) {
    return join(pub, rel)
  }
  return null
}

function buildStamp() {
  const raw = readdirSync(pub)
    .filter(n => /\.(html|mjs|css)$/.test(n))
    .sort()
    .map(n => `${n}:${statSync(join(pub, n)).mtimeMs}`)
    .join('|')
  return createHash('sha256').update(raw).digest('hex').slice(0, 16)
}

function parseDeviceLabel(ua = '') {
  const s = String(ua || '')
  let os = 'Desktop'
  if (/Android/i.test(s)) os = 'Android'
  else if (/iPhone|iPad|iOS/i.test(s)) os = 'iOS'
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS'
  else if (/Windows/i.test(s)) os = 'Windows'
  else if (/Linux/i.test(s)) os = 'Linux'
  let browser = 'Browser'
  if (/Edg\//i.test(s)) browser = 'Edge'
  else if (/Firefox\//i.test(s)) browser = 'Firefox'
  else if (/Chrome\//i.test(s)) browser = 'Chrome'
  else if (/Safari\//i.test(s)) browser = 'Safari'
  return `${os} / ${browser}`
}

function acquireLock(folder) {
  const lockPath = join(folder, '.board.lock')
  const ownerId = `${process.pid}-${randomUUID()}`
  const payload = JSON.stringify({ pid: process.pid, ownerId, startedAt: new Date().toISOString() })
  const tryCreate = () => {
    const tmp = join(folder, `.board.lock.${process.pid}.${randomUUID()}`)
    writeFileSync(tmp, payload, { flag: 'wx', mode: 0o600 })
    try {
      linkSync(tmp, lockPath)
    } finally {
      try {
        unlinkSync(tmp)
      } catch {}
    }
  }
  try {
    tryCreate()
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
    let stale = false
    let existingRaw = ''
    try {
      existingRaw = readFileSync(lockPath, 'utf8')
      const info = JSON.parse(existingRaw)
      if (typeof info?.pid === 'number' && info.pid !== process.pid) {
        try {
          process.kill(info.pid, 0)
        } catch (killErr) {
          if (killErr.code === 'ESRCH') stale = true
        }
      }
    } catch {
      try {
        const ageMs = Date.now() - statSync(lockPath).mtimeMs
        if (ageMs > 2000) stale = true
      } catch {
        stale = false
      }
    }
    if (!stale) {
      throw new Error('Another Relay server is already using this data folder. Stop it before starting a second instance.')
    }
    try {
      if (readFileSync(lockPath, 'utf8') === existingRaw) unlinkSync(lockPath)
    } catch {}
    tryCreate()
  }
  let released = false
  return () => {
    if (released) return
    released = true
    try {
      const cur = JSON.parse(readFileSync(lockPath, 'utf8'))
      if (cur?.ownerId === ownerId) unlinkSync(lockPath)
    } catch {}
  }
}

function createRateLimiter(limit, windowMs = 60000) {
  const buckets = new Map()
  return key => {
    const now = Date.now()
    const list = buckets.get(key) || []
    while (list.length && now - list[0] > windowMs) list.shift()
    if (list.length >= limit) {
      const retryAfter = Math.max(1, Math.ceil((windowMs - (now - list[0])) / 1000))
      buckets.set(key, list)
      return { ok: false, retryAfter }
    }
    list.push(now)
    buckets.set(key, list)
    return { ok: true, retryAfter: 0 }
  }
}

export async function start({
  port = 5173,
  folder = join(root, '.local'),
  hostedDemo = false,
  envPath = join(root, '.env'),
  ai = handoff,
  aiTransport = fetch,
  googleTransport = fetch,
  handoffCooldownMs = 1000,
  maxAiPerMinute = 30,
  authRateLimit = 60,
  scryptCost = 32768
} = {}) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const releaseLock = acquireLock(folder)

  let auth
  let board
  const boardFile = join(folder, 'board.json')
  try {
    auth = createAuthStore(folder, { scryptCost })
    board = readJsonOrDefault(boardFile, { revision: 0, projects: [] })
    if (!board || typeof board !== 'object' || !Array.isArray(board.projects) || !Number.isSafeInteger(board.revision)) {
      throw new Error('Stored board data is malformed.')
    }
    const admin = auth.getAdmin()
    if (admin) {
      const mig = migrateBoardV1(board, admin)
      if (mig.changed) {
        atomicWriteJson(boardFile, mig.board)
        board = mig.board
      }
    }
  } catch (err) {
    releaseLock()
    throw err
  }

  const realPub = realpathSync(pub)
  const realDomain = realpathSync(join(root, 'domain.mjs'))

  // Serialize writes in one process
  let writeChain = Promise.resolve()
  const serialized = fn => {
    const next = writeChain.then(fn, fn)
    writeChain = next.then(() => {}, () => {})
    return next
  }

  const saveBoard = nextBoard => {
    atomicWriteJson(boardFile, nextBoard)
    board = nextBoard
  }

  function scopedBoardFor(user) {
    const dir = auth.userDirectory()
    return {
      revision: board.revision,
      today: day(),
      projects: board.projects.filter(p => canAccessProject(p, user)).map(p => redactProjectForUser(p, user, dir))
    }
  }

  // SSE connections & presence
  const streams = new Set()

  function sendSse(client, eventName, payload) {
    if (client.closed) return
    try {
      const ok = client.res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
      if (!ok) closeStream(client)
    } catch {
      closeStream(client)
    }
  }

  function presenceForProject(project) {
    const byUser = new Map()
    let tabCount = 0
    for (const c of streams) {
      if (c.closed) continue
      const u = auth.getUserById(c.userId)
      if (!u || !canAccessProject(project, u)) continue
      tabCount++
      if (!byUser.has(u.id)) byUser.set(u.id, { userId: u.id, name: u.name, color: u.color })
    }
    return {
      tabCount,
      connections: [...byUser.values()].sort((a, b) => a.userId.localeCompare(b.userId))
    }
  }

  function broadcastPresence(projectIds) {
    const ids = new Set(projectIds)
    for (const pid of ids) {
      const project = board.projects.find(p => p.id === pid)
      if (!project) continue
      const { tabCount, connections } = presenceForProject(project)
      for (const c of streams) {
        const u = auth.getUserById(c.userId)
        if (u && canAccessProject(project, u)) {
          sendSse(c, 'presence', { projectId: pid, tabCount, connections })
        }
      }
    }
  }

  function buildClientSnapshot(c, currentBuild, includePrivate = false) {
    const u = auth.getUserById(c.userId)
    const proj = c.projectId ? board.projects.find(p => p.id === c.projectId) : null
    const rev = Number.isSafeInteger(c.clientRevision) ? c.clientRevision : 0
    const lag = Math.max(0, board.revision - rev)
    const isLatestBuild = !c.clientBuild || c.clientBuild === currentBuild
    const isLatestRevision = lag === 0
    const status = !isLatestBuild ? 'stale-build' : !isLatestRevision ? 'behind-revision' : 'up-to-date'
    const base = {
      id: c.id,
      userId: c.userId,
      userName: u?.name || 'Unknown',
      userColor: u?.color || '#2E5BFF',
      isGuest: Boolean(u?.isGuest),
      isAdmin: Boolean(u?.isAdmin),
      device: c.device,
      clientRevision: rev,
      revisionLag: lag,
      isLatestRevision,
      isLatestBuild,
      status,
      projectName: proj?.name || null,
      connectedAt: c.connectedAt,
      lastSeen: c.lastSeen
    }
    if (includePrivate) {
      base.email = u?.isGuest ? 'Guest workspace' : u?.email || ''
      base.clientBuild = c.clientBuild || currentBuild
    }
    return base
  }

  function broadcastSync(memberUserIds, payload) {
    const allowed = new Set(memberUserIds)
    for (const c of streams) {
      if (allowed.has(c.userId)) {
        sendSse(c, 'sync', payload)
      }
    }
  }

  function closeStream(client) {
    if (client.closed) return
    client.closed = true
    streams.delete(client)
    clearInterval(client.heartbeat)
    clearTimeout(client.expiryTimer)
    try {
      client.res.end()
    } catch {}
    const u = auth.getUserById(client.userId)
    if (u) {
      const affected = board.projects.filter(p => canAccessProject(p, u)).map(p => p.id)
      broadcastPresence(affected)
    }
  }

  function closeStreamsBySessionHash(hash) {
    for (const c of [...streams]) {
      if (c.tokenHash === hash) closeStream(c)
    }
  }

  function startHeartbeat(client) {
    client.heartbeat = setInterval(() => {
      if (!client.closed) {
        try {
          client.res.write(': ping\n\n')
          client.lastSeen = new Date().toISOString()
        } catch {
          closeStream(client)
        }
      }
    }, 15000)
    client.heartbeat.unref()
  }

  const pruneTimer = setInterval(() => {
    try {
      auth.pruneExpired()
    } catch {}
  }, 60000)
  pruneTimer.unref()

  // Rate limiters
  const authLimit = createRateLimiter(authRateLimit, 60000)
  const joinLimit = createRateLimiter(20, 60000)
  const settingsLimit = createRateLimiter(20, 60000)
  const aiLimit = createRateLimiter(maxAiPerMinute, 60000)
  let aiInFlight = false
  let lastHandoffRevision = -1
  let handoffReadyAt = 0

  async function readJsonBody(req, maxBytes = 65536) {
    const ct = req.headers['content-type']?.split(';')[0]?.trim()?.toLowerCase()
    check(ct === 'application/json', 'Send a JSON request body.', 415)
    const chunks = []
    let total = 0
    for await (const chunk of req) {
      total += chunk.length
      check(total <= maxBytes, 'The request body is too large.', 413)
      chunks.push(chunk)
    }
    const raw = Buffer.concat(chunks).toString('utf8')
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      check(false, 'Check the request format.')
    }
    check(parsed && typeof parsed === 'object' && !Array.isArray(parsed), 'Check the request format.')
    return parsed
  }

  function requireSession(req) {
    const resolved = auth.resolveSession(req.headers.cookie)
    check(resolved, 'Sign in to access your workspace.', 401)
    return resolved
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', buildCsp())
    if (process.env.GOOGLE_CLIENT_ID) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    }

    function json(data, status = 200, extraHeaders = {}) {
      if (res.headersSent) return
      if (hostedDemo && extraHeaders['Set-Cookie']) {
        extraHeaders['Set-Cookie'] = Array.isArray(extraHeaders['Set-Cookie'])
          ? extraHeaders['Set-Cookie'].map(c => c + '; Secure')
          : extraHeaders['Set-Cookie'] + '; Secure'
      }
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders })
      res.end(JSON.stringify(data))
    }

    try {
      const host = req.headers.host
      if (!hostedDemo) {
        const local = server.address().port
        check(host === '127.0.0.1:' + local || host === 'localhost:' + local, 'Local requests only.', 403)
      }
      const origin = `${hostedDemo ? 'https' : 'http'}://${host}`
      if (req.headers.origin) {
        check(req.headers.origin === origin, 'Open the preview directly.', 403)
      }
      const sfs = req.headers['sec-fetch-site']
      if (sfs && req.method !== 'GET') {
        check(sfs === 'same-origin' || sfs === 'none', 'Cross-site requests are not permitted.', 403)
      }

      const url = new URL(req.url, origin)
      const path = url.pathname
      const remoteKey = req.socket.remoteAddress || '127.0.0.1'
      if (hostedDemo && path.startsWith('/api/auth/')) {
        const allowed = ['/api/auth/me', '/api/auth/guest', '/api/auth/logout', '/api/auth/sessions']
        if (process.env.GOOGLE_CLIENT_ID) allowed.push('/api/auth/google', '/api/auth/google/nonce')
        check(allowed.includes(path), process.env.GOOGLE_CLIENT_ID ? 'Use Google Sign-In or Guest access on this demo.' : 'Use Guest access on this demo.', 403)
      }
      const ua = req.headers['user-agent'] || ''

      if (req.method === 'GET') {
        if (path === '/api/health') {
          return json({
            name: 'relay-04',
            revision: board.revision,
            today: day(),
            gemini: Boolean(process.env.GEMINI_API_KEY),
            geminiModel: resolveModel(null),
            googleAuth: Boolean(process.env.GOOGLE_CLIENT_ID),
            build: buildStamp()
          })
        }

        if (path === '/api/auth/me') {
          const resolved = auth.resolveSession(req.headers.cookie)
          return json({
            user: resolved ? publicUser(resolved.user) : null,
            googleClientId: process.env.GOOGLE_CLIENT_ID || null,
            hostedDemo
          })
        }

        if (path === '/api/auth/google/nonce') {
          check(process.env.GOOGLE_CLIENT_ID, 'Google Sign-In is not configured on this server.', 503)
          const rawNonce = randomBytes(24).toString('base64url')
          return json(
            { nonce: sha256Hex(rawNonce) },
            200,
            { 'Set-Cookie': buildCookie(GOOGLE_NONCE_COOKIE, rawNonce, 600) }
          )
        }

        if (path === '/api/auth/sessions') {
          const { user, tokenHash } = requireSession(req)
          return json({ sessions: auth.listSessionsForUser(user.id, tokenHash) })
        }

        if (path === '/api/board') {
          const { user } = requireSession(req)
          return json(scopedBoardFor(user))
        }

        if (path === '/api/admin/systems') {
          const { user } = requireSession(req)
          check(user.isAdmin, 'Only the local administrator can inspect connected system status.', 403)
          const currentBuild = buildStamp()
          const clients = [...streams]
            .filter(c => !c.closed)
            .map(c => buildClientSnapshot(c, currentBuild, true))
            .sort((a, b) => {
              const rank = { 'stale-build': 0, 'behind-revision': 1, 'up-to-date': 2 }
              if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status]
              return b.clientRevision - a.clientRevision
            })
          return json({
            server: {
              revision: board.revision,
              build: currentBuild,
              buildShort: currentBuild.slice(-8),
              uptimeSec: Math.floor(process.uptime()),
              nodeVersion: process.version,
              today: day(),
              gemini: Boolean(process.env.GEMINI_API_KEY),
              geminiModel: resolveModel(null),
              googleAuth: Boolean(process.env.GOOGLE_CLIENT_ID),
              totalUsers: auth.userDirectory().size,
              totalProjects: board.projects.length,
              activeClients: clients.length
            },
            clients
          })
        }

        if (path === '/api/network') {
          const { user } = requireSession(req)
          const currentBuild = buildStamp()
          const pid = url.searchParams.get('projectId') || ''
          const project = board.projects.find(p => p.id === pid && canAccessProject(p, user)) || null
          const clients = [...streams]
            .filter(c => {
              if (c.closed) return false
              if (user.isAdmin) return true
              if (c.userId === user.id) return true
              if (!project) return false
              const u = auth.getUserById(c.userId)
              return Boolean(u && canAccessProject(project, u))
            })
            .map(c => buildClientSnapshot(c, currentBuild, false))
          return json({
            revision: board.revision,
            buildShort: currentBuild.slice(-8),
            today: day(),
            gemini: Boolean(process.env.GEMINI_API_KEY),
            clients
          })
        }

        if (path === '/api/events') {
          if (hostedDemo) return res.writeHead(204).end()
          const { user, session, tokenHash } = requireSession(req)
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no'
          })
          res.flushHeaders?.()
          const rawClientId = String(url.searchParams.get('clientId') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
          const rawRev = Number(url.searchParams.get('rev'))
          const rawBuild = String(url.searchParams.get('build') || '').slice(0, 160)
          const rawProj = String(url.searchParams.get('project') || '').slice(0, 64)
          const nowIso = new Date().toISOString()
          const client = {
            id: rawClientId || randomUUID().slice(0, 12),
            res,
            userId: user.id,
            tokenHash,
            device: parseDeviceLabel(ua),
            clientRevision: Number.isSafeInteger(rawRev) && rawRev >= 0 ? rawRev : board.revision,
            clientBuild: rawBuild || buildStamp(),
            projectId: rawProj || null,
            connectedAt: nowIso,
            lastSeen: nowIso,
            closed: false,
            heartbeat: null,
            expiryTimer: null
          }
          streams.add(client)
          startHeartbeat(client)
          const remaining = Math.max(1000, Date.parse(session.expiresAt) - Date.now())
          client.expiryTimer = setTimeout(() => closeStream(client), Math.min(remaining, 2147483640))
          client.expiryTimer.unref()
          req.on('close', () => closeStream(client))
          res.on('error', () => closeStream(client))

          sendSse(client, 'sync', { revision: board.revision, projectId: null, actor: null, summary: 'Connected' })
          const accessibleIds = board.projects.filter(p => canAccessProject(p, user)).map(p => p.id)
          broadcastPresence(accessibleIds)
          return
        }

        const location = resolvePublicFile(path)
        check(location && existsSync(location) && lstatSync(location).isFile(), 'Page not found.', 404)
        const canonical = realpathSync(location)
        const allowed = canonical === realDomain || canonical.startsWith(realPub + sep)
        check(allowed, 'Page not found.', 404)
        const ext = location.substring(location.lastIndexOf('.'))
        const data = readFileSync(canonical)
        if (path.startsWith('/vendor/')) res.setHeader('Cache-Control', 'public, max-age=3600')
        res.writeHead(200, { 'Content-Type': mime[ext] })
        return res.end(data)
      }

      check(req.method === 'POST', 'That action is not supported.', 404)

      // Auth routes
      if (path.startsWith('/api/auth/')) {
        if (['/api/auth/register', '/api/auth/login', '/api/auth/guest', '/api/auth/google', '/api/auth/password'].includes(path)) {
          const rl = authLimit(remoteKey)
          if (!rl.ok) return json({ error: 'Too many authentication attempts. Wait a moment and try again.' }, 429, { 'Retry-After': String(rl.retryAfter) })
        }
        const body = await readJsonBody(req)

        if (path === '/api/auth/register') {
          const prior = auth.resolveSession(req.headers.cookie)
          const result = await serialized(async () => {
            const reg = await auth.register(body, ua)
            if (prior) {
              auth.revokeByHash(prior.tokenHash)
              closeStreamsBySessionHash(prior.tokenHash)
            }
            if (reg.user.isAdmin) {
              const mig = migrateBoardV1(board, reg.user)
              if (mig.changed) saveBoard(mig.board)
            }
            // If the new user has no projects yet and didn't enter with an invite code, give them a clean Campus showcase sample?
            // Actually check if they supplied inviteCode or start empty/with sample:
            if (typeof body.inviteCode === 'string' && body.inviteCode.trim()) {
              const code = normalizeInviteInput(body.inviteCode)
              if (code.length === 8) {
                try {
                  const joined = mutate(board, { revision: board.revision, action: 'join', inviteCode: code }, new Date(), reg.user)
                  if (joined !== board) {
                    saveBoard(joined)
                    const tp = joined.projects.find(p => p.inviteCode === code)
                    if (tp) broadcastSync(tp.memberUserIds, { revision: joined.revision, projectId: tp.id, actor: { userId: reg.user.id, name: reg.user.name }, summary: 'join' })
                  }
                } catch {}
              }
            }
            if (body.includeSample === true && !board.projects.some(p => canAccessProject(p, reg.user))) {
              const seeded = mutate(board, { revision: board.revision, action: 'sample' }, new Date(), reg.user)
              saveBoard(seeded)
            }
            return reg
          })
          return json({ user: publicUser(result.user) }, 200, { 'Set-Cookie': result.cookie })
        }

        if (path === '/api/auth/login') {
          const prior = auth.resolveSession(req.headers.cookie)
          const result = await auth.login(body, ua)
          if (prior) {
            auth.revokeByHash(prior.tokenHash)
            closeStreamsBySessionHash(prior.tokenHash)
          }
          return json({ user: publicUser(result.user) }, 200, { 'Set-Cookie': result.cookie })
        }

        if (path === '/api/auth/guest') {
          const result = await serialized(() => {
            const prior = auth.resolveSession(req.headers.cookie)
            check(!prior || prior.user.isGuest || body.switchAccount === true, 'Confirm the switch before starting a guest session.', 409)
            if (prior?.user.isGuest) return prior
            const guest = auth.createGuest(ua)
            const nextBoard = structuredClone(board)
            nextBoard.projects.push(
              createSampleProject('Campus showcase', new Date(), {
                ownerUserId: guest.user.id,
                ownerName: guest.user.name,
                inviteCode: null
              })
            )
            nextBoard.revision++
            saveBoard(nextBoard)
            if (prior) {
              auth.revokeByHash(prior.tokenHash)
              closeStreamsBySessionHash(prior.tokenHash)
            }
            return guest
          })
          return json({ user: publicUser(result.user) }, 200, result.cookie ? { 'Set-Cookie': result.cookie } : {})
        }

        if (path === '/api/auth/google') {
          const clientId = process.env.GOOGLE_CLIENT_ID
          check(clientId, 'Google Sign-In is not configured on this server.', 503)
          const clearNonce = buildCookie(GOOGLE_NONCE_COOKIE, '', 0)
          const rawNonce = parseSessionCookie(req.headers.cookie, GOOGLE_NONCE_COOKIE)
          const expectedNonce = rawNonce ? sha256Hex(rawNonce) : null
          let profile
          try {
            profile = await verifyGoogleIdToken(body.idToken, clientId, expectedNonce, googleTransport)
          } catch (err) {
            return json({ error: err.status ? err.message : 'Google sign-in could not be verified.' }, err.status || 401, { 'Set-Cookie': clearNonce })
          }
          const prior = auth.resolveSession(req.headers.cookie)
          let result
          try {
            result = await serialized(() => {
              const signed = auth.signInWithGoogleProfile(profile, ua)
              if (signed.isNew && !board.projects.some(p => canAccessProject(p, signed.user))) {
                const seeded = mutate(board, { revision: board.revision, action: 'sample' }, new Date(), signed.user)
                saveBoard(seeded)
              }
              if (prior) {
                auth.revokeByHash(prior.tokenHash)
                closeStreamsBySessionHash(prior.tokenHash)
              }
              return signed
            })
          } catch (err) {
            return json({ error: err.status ? err.message : 'Google sign-in could not be completed.' }, err.status || 500, { 'Set-Cookie': clearNonce })
          }
          return json({ user: publicUser(result.user) }, 200, { 'Set-Cookie': [result.cookie, clearNonce] })
        }

        if (path === '/api/auth/logout') {
          const prior = auth.resolveSession(req.headers.cookie)
          if (prior) {
            auth.revokeByHash(prior.tokenHash)
            closeStreamsBySessionHash(prior.tokenHash)
          }
          return json({ ok: true }, 200, { 'Set-Cookie': buildSetCookie('', 0) })
        }

        if (path === '/api/auth/sessions/revoke') {
          const { user, tokenHash } = requireSession(req)
          const removedHash = auth.revokeSessionByPublicId(user.id, body.id)
          closeStreamsBySessionHash(removedHash)
          const headers = removedHash === tokenHash ? { 'Set-Cookie': buildSetCookie('', 0) } : {}
          return json({ ok: true }, 200, headers)
        }

        if (path === '/api/auth/profile') {
          const { user } = requireSession(req)
          const updated = auth.updateProfile(user.id, body)
          const affected = board.projects.filter(p => canAccessProject(p, updated)).map(p => p.id)
          broadcastPresence(affected)
          return json({ user: publicUser(updated) })
        }

        if (path === '/api/auth/password') {
          const { user } = requireSession(req)
          const resPwd = await serialized(() => auth.changePassword(user.id, body, ua))
          for (const h of resPwd.revokedHashes) closeStreamsBySessionHash(h)
          return json({ ok: true }, 200, { 'Set-Cookie': resPwd.cookie })
        }

        check(false, 'That action is not supported.', 404)
      }

      // Client telemetry heartbeat & admin sync broadcast
      if (path === '/api/client/heartbeat') {
        const { user, tokenHash } = requireSession(req)
        const body = await readJsonBody(req, 4096)
        const cid = typeof body.clientId === 'string' ? body.clientId.slice(0, 48) : ''
        for (const c of streams) {
          if (!c.closed && c.userId === user.id && c.tokenHash === tokenHash && (!cid || c.id === cid)) {
            if (Number.isSafeInteger(body.revision) && body.revision >= 0) c.clientRevision = body.revision
            if (typeof body.build === 'string' && body.build) c.clientBuild = body.build.slice(0, 160)
            if (typeof body.projectId === 'string') c.projectId = body.projectId.slice(0, 64)
            c.lastSeen = new Date().toISOString()
          }
        }
        return json({ ok: true, revision: board.revision, build: buildStamp() })
      }

      if (path === '/api/admin/systems/sync') {
        const { user } = requireSession(req)
        check(user.isAdmin, 'Only the local administrator can broadcast sync updates.', 403)
        const body = await readJsonBody(req, 4096)
        const currentBuild = buildStamp()
        const targetId = typeof body.clientId === 'string' ? body.clientId : null
        let notified = 0
        for (const c of streams) {
          if (c.closed) continue
          if (targetId && c.id !== targetId) continue
          const staleBuild = Boolean(c.clientBuild && c.clientBuild !== currentBuild)
          sendSse(c, 'sync', {
            revision: board.revision,
            projectId: null,
            actor: { userId: user.id, name: user.name },
            summary: 'Admin sync broadcast',
            reloadRecommended: staleBuild || body.reload === true
          })
          notified++
        }
        return json({ ok: true, notified })
      }

      // Authenticated settings routes (admin only)
      if (path === '/api/settings/gemini' || path === '/api/settings/gemini/test') {
        const { user } = requireSession(req)
        check(!user.isGuest && user.isAdmin, 'Only the local administrator account can configure Gemini settings.', 403)
        const rl = settingsLimit(remoteKey)
        if (!rl.ok) return json({ error: 'Too many settings updates. Wait a moment and try again.' }, 429, { 'Retry-After': String(rl.retryAfter) })
        const body = await readJsonBody(req)

        if (path === '/api/settings/gemini') {
          const key = typeof body.key === 'string' ? body.key.trim() : ''
          const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : resolveModel(null)
          check(/^[A-Za-z0-9._-]{8,256}$/.test(key) || (key === '' && body.clear === true), 'Enter a valid Gemini API key from Google AI Studio.')
          check(ALLOWED_MODELS.includes(model), 'Choose a Gemini model available on the free tier.')
          await serialized(() => {
            const fresh = requireSession(req)
            check(fresh.user.isAdmin, 'Only the local administrator account can configure Gemini settings.', 403)
            updateEnvFile(envPath, { key: body.clear ? '' : key, model })
            if (body.clear) delete process.env.GEMINI_API_KEY
            else process.env.GEMINI_API_KEY = key
            process.env.GEMINI_MODEL = model
          })
          return json({ ok: true, model, gemini: Boolean(process.env.GEMINI_API_KEY) })
        }

        const requestedModel = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : resolveModel(null)
        check(ALLOWED_MODELS.includes(requestedModel), 'Choose a Gemini model available on the free tier.')
        const testRes = await testGeminiConnection({ model: requestedModel, transport: aiTransport })
        return json(testRes)
      }

      // Board mutation route
      if (path === '/api/change') {
        const { user } = requireSession(req)
        const action = await readJsonBody(req)
        if (action.action === 'join') {
          const rl = joinLimit(remoteKey)
          if (!rl.ok) return json({ error: 'Too many join attempts. Wait a moment and try again.' }, 429, { 'Retry-After': String(rl.retryAfter) })
        }
        try {
          const outcome = await serialized(() => {
            const fresh = requireSession(req)
            const actor = fresh.user
            const preMembers = action.projectId
              ? [...(board.projects.find(p => p.id === action.projectId)?.memberUserIds || [])]
              : []
            const updated = mutate(board, action, new Date(), actor)
            if (updated === board) {
              return { changed: false, projectId: null, recipients: [], membershipChanged: false, actor }
            }
            saveBoard(updated)
            let affectedId = action.projectId || null
            let recipients = preMembers
            let membershipChanged = false
            if (action.action === 'project' || action.action === 'sample') {
              const created = updated.projects.at(-1)
              affectedId = created.id
              recipients = created.memberUserIds || [actor.id]
              membershipChanged = true
            } else if (action.action === 'join') {
              const code = normalizeInviteInput(action.inviteCode)
              const joined = updated.projects.find(p => p.inviteCode === code)
              affectedId = joined?.id || null
              recipients = joined?.memberUserIds || [actor.id]
              membershipChanged = true
            } else if (action.action !== 'deleteProject') {
              const cur = updated.projects.find(p => p.id === action.projectId)
              recipients = cur?.memberUserIds || [actor.id]
            } else {
              membershipChanged = true
            }
            return { changed: true, projectId: affectedId, recipients, membershipChanged, actor, tokenHash: fresh.tokenHash }
          })

          if (outcome.changed) {
            for (const c of streams) {
              if (!c.closed && c.tokenHash === outcome.tokenHash) {
                c.clientRevision = board.revision
                c.lastSeen = new Date().toISOString()
              }
            }
            broadcastSync(outcome.recipients, {
              revision: board.revision,
              projectId: outcome.projectId,
              actor: { userId: outcome.actor.id, name: outcome.actor.name },
              summary: action.action
            })
            if (outcome.membershipChanged && outcome.projectId) {
              broadcastPresence([outcome.projectId])
            }
          }
          const resp = scopedBoardFor(outcome.actor)
          if (action.action === 'join' && outcome.projectId) resp.joinedProjectId = outcome.projectId
          return json(resp)
        } catch (err) {
          if (err.status === 409) {
            return json({ error: err.message, board: scopedBoardFor(user) }, 409)
          }
          throw err
        }
      }

      // Google AI Studio routes
      const aiRoutes = new Set([
        '/api/handoff',
        '/api/ai/capture',
        '/api/ai/breakdown',
        '/api/ai/brief',
        '/api/ai/rebalance',
        '/api/ai/scan-image',
        '/api/ai/chat'
      ])
      if (aiRoutes.has(path)) {
        const { user } = requireSession(req)
        const maxBytes = path === '/api/ai/scan-image' ? 6 * 1024 * 1024 : 65536
        const body = await readJsonBody(req, maxBytes)
        try {
          validateVersion(board, body)
        } catch (err) {
          if (err.status === 409) return json({ error: err.message, board: scopedBoardFor(user) }, 409)
          throw err
        }
        const project = board.projects.find(p => p.id === body.projectId)
        check(project && canAccessProject(project, user), 'Choose an existing project.', 404)
        const requestedModel = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined
        check(!requestedModel || ALLOWED_MODELS.includes(requestedModel), 'Choose a Gemini model available on the free tier.')
        check(!aiInFlight, 'Another AI Studio request is currently running. Wait a moment and try again.', 429)
        const rl = aiLimit(remoteKey)
        if (!rl.ok) return json({ error: 'Too many AI Studio requests were sent recently. Wait a moment and try again.' }, 429, { 'Retry-After': String(rl.retryAfter) })
        if (path === '/api/handoff') {
          const now = Date.now()
          if (lastHandoffRevision === board.revision) {
            check(now >= handoffReadyAt, 'Please wait a moment before trying again.', 429)
          }
          lastHandoffRevision = board.revision
          handoffReadyAt = now + handoffCooldownMs
        }

        const frozen = structuredClone(project)
        aiInFlight = true
        let result
        try {
          if (path === '/api/handoff') {
            result = await ai(frozen, { taskId: body.taskId || null, tone: body.tone || 'friendly', model: requestedModel, transport: aiTransport })
          } else if (path === '/api/ai/capture') {
            result = await captureTasks(frozen, body.prompt, { model: requestedModel, transport: aiTransport })
          } else if (path === '/api/ai/breakdown') {
            result = await breakdownTask(frozen, body.taskId, { model: requestedModel, transport: aiTransport })
          } else if (path === '/api/ai/brief') {
            result = await projectBrief(frozen, { model: requestedModel, transport: aiTransport })
          } else if (path === '/api/ai/rebalance') {
            result = await rebalanceSuggestion(frozen, { model: requestedModel, transport: aiTransport })
          } else if (path === '/api/ai/scan-image') {
            result = await scanImage(frozen, { imageData: body.imageData, mimeType: body.mimeType }, { model: requestedModel, transport: aiTransport })
          } else if (path === '/api/ai/chat') {
            result = await analystReply(frozen, body.question, { effort: body.effort, model: requestedModel, transport: aiTransport })
          }
        } finally {
          aiInFlight = false
        }

        const freshSession = auth.resolveSession(req.headers.cookie)
        check(freshSession && freshSession.user.id === user.id, 'Your session ended while preparing the draft.', 401)
        const stillProject = board.projects.find(p => p.id === body.projectId)
        check(stillProject && canAccessProject(stillProject, user), 'Choose an existing project.', 404)
        try {
          validateVersion(board, body)
        } catch (err) {
          if (err.status === 409) return json({ error: err.message, board: scopedBoardFor(user) }, 409)
          throw err
        }
        return json({ ...result, projectId: project.id, revision: board.revision })
      }

      check(false, 'That action is not supported.', 404)
    } catch (err) {
      const status = err.status || 500
      const message = err.status ? err.message : 'The board could not be updated. Check local storage and retry.'
      return json({ error: message }, status)
    }
  })

  server.on('close', () => {
    clearInterval(pruneTimer)
    for (const c of [...streams]) closeStream(c)
    releaseLock()
  })

  if (hostedDemo) return { handler: server.listeners('request')[0] }

  return new Promise((resolve, reject) => {
    let retry = 0
    server.on('error', e => {
      if (e.code === 'EADDRINUSE' && retry++ < 20 && port > 0) server.listen(++port, '127.0.0.1')
      else {
        clearInterval(pruneTimer)
        releaseLock()
        reject(e)
      }
    })
    server.listen(port, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port }))
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'))
  const { server, url } = await start({ port: Number(process.env.RELAY_PORT || 5173) })
  const shutdown = () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  console.log('Relay is running at ' + url)
}
