import { createHash, createPublicKey, randomBytes, randomUUID, scrypt, timingSafeEqual, verify } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, lstatSync, unlinkSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { check } from './domain.mjs'

const scryptAsync = promisify(scrypt)

export const COOKIE_NAME = 'relay_session'
export const GOOGLE_NONCE_COOKIE = 'relay_google_nonce'
export const USER_SESSION_SECONDS = 7 * 24 * 60 * 60
export const GUEST_SESSION_SECONDS = 24 * 60 * 60
const SCRYPT_N = 32768
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_MAXMEM = 64 * 1024 * 1024
const SCRYPT_KEYLEN = 64

export const AVATAR_COLORS = ['#2563EB', '#0EA5E9', '#0D9488', '#D97706', '#DC2626', '#7C3AED', '#4F46E5', '#059669']

let dummyHashPromise = null
function getDummyHash(cost = SCRYPT_N) {
  if (!dummyHashPromise) dummyHashPromise = hashPassword('relay-timing-equalizer-sentinel', cost)
  return dummyHashPromise
}

export function sha256Hex(text) {
  return createHash('sha256').update(String(text)).digest('hex')
}

export async function hashPassword(password, cost = SCRYPT_N) {
  const salt = randomBytes(16).toString('hex')
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: cost,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM
  })
  return `scrypt$${cost}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${Buffer.from(derived).toString('hex')}`
}

export async function verifyPassword(password, storedHash, fallbackCost = SCRYPT_N) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    await verifyPassword('x', await getDummyHash(fallbackCost), fallbackCost).catch(() => {})
    return false
  }
  const parts = storedHash.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, nStr, rStr, pStr, salt, digestHex] = parts
  const N = Number(nStr)
  const r = Number(rStr)
  const p = Number(pStr)
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N < 1024 || N > 262144) return false
  try {
    const expected = Buffer.from(digestHex, 'hex')
    const actual = Buffer.from(
      await scryptAsync(password, salt, expected.length, { N, r, p, maxmem: Math.max(SCRYPT_MAXMEM, 256 * N * r) })
    )
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

export function normalizeEmail(raw) {
  check(typeof raw === 'string', 'Enter a valid email address.')
  const email = raw.trim().toLowerCase()
  check(email.length >= 3 && email.length <= 254, 'Enter a valid email address.')
  check(!/\s/.test(email), 'Email addresses cannot contain spaces.')
  const at = email.indexOf('@')
  check(at > 0 && at === email.lastIndexOf('@') && at < email.length - 1, 'Enter a valid email address.')
  const domain = email.slice(at + 1)
  check(domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.'), 'Enter a valid email address.')
  return email
}

export function validatePassword(raw) {
  check(typeof raw === 'string', 'Enter a valid password.')
  const bytes = Buffer.byteLength(raw, 'utf8')
  check(bytes >= 8 && bytes <= 128, 'Password must be between 8 and 128 characters.')
  return raw
}

export function validateName(raw, max = 36) {
  check(typeof raw === 'string', 'Enter your display name.')
  const name = raw.trim()
  check(name.length >= 1 && name.length <= max, `Enter a name between 1 and ${max} characters.`)
  return name
}

export function publicUser(u) {
  if (!u) return null
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role || 'Member',
    color: u.color || '#2563EB',
    isGuest: Boolean(u.isGuest),
    isAdmin: Boolean(u.isAdmin),
    hasPassword: Boolean(u.passwordHash),
    createdAt: u.createdAt
  }
}

export function sessionLabelFromUA(ua) {
  if (typeof ua !== 'string' || !ua.trim()) return 'Browser'
  const clean = ua.replace(/[^\x20-\x7E]/g, '').trim()
  if (/Edg\//.test(clean)) return 'Microsoft Edge'
  if (/Chrome\//.test(clean) && !/Chromium\//.test(clean)) return 'Google Chrome'
  if (/Firefox\//.test(clean)) return 'Mozilla Firefox'
  if (/Safari\//.test(clean) && !/Chrome\//.test(clean)) return 'Safari'
  return clean.slice(0, 80) || 'Browser'
}

export function parseSessionCookie(cookieHeader, name = COOKIE_NAME) {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return null
  const matches = []
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k === name) matches.push(v)
  }
  if (matches.length !== 1) return null
  const token = matches[0]
  return /^[A-Za-z0-9_-]{20,128}$/.test(token) ? token : null
}

export function buildCookie(name, value, maxAgeSeconds) {
  return `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`
}

export function buildSetCookie(token, maxAgeSeconds) {
  return buildCookie(COOKIE_NAME, token, maxAgeSeconds)
}

export function atomicWriteJson(filePath, value) {
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new Error('Refusing to overwrite a symbolic link.')
  }
  const tmp = `${filePath}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 0), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, filePath)
    try {
      chmodSync(filePath, 0o600)
    } catch {}
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {}
    throw err
  }
}

export function readJsonOrDefault(filePath, fallback) {
  if (!existsSync(filePath)) return fallback
  if (lstatSync(filePath).isSymbolicLink()) {
    throw new Error(`Refusing to read symbolic link ${filePath}.`)
  }
  try {
    chmodSync(filePath, 0o600)
  } catch {}
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function updateEnvFile(envPath, { key, model }) {
  if (existsSync(envPath) && lstatSync(envPath).isSymbolicLink()) {
    throw new Error('Refusing to edit a symbolic link .env file.')
  }
  const existing = existsSync(envPath) ? readFileSync(envPath, 'utf8') : ''
  const lines = existing ? existing.split(/\r?\n/) : []
  const kept = lines.filter(line => !/^\s*(?:export\s+)?(GEMINI_API_KEY|GEMINI_MODEL)\s*=/.test(line))
  while (kept.length && kept.at(-1) === '') kept.pop()
  if (key !== undefined) kept.push(`GEMINI_API_KEY=${key}`)
  if (model !== undefined) kept.push(`GEMINI_MODEL=${model}`)
  const out = kept.join('\n') + '\n'
  const tmp = `${envPath}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, out, { flag: 'wx', mode: 0o600 })
    renameSync(tmp, envPath)
    try {
      chmodSync(envPath, 0o600)
    } catch {}
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {}
    throw err
  }
}

const googleSigningKeys = new WeakMap()

async function getGoogleSigningKey(kid, transport) {
  const now = Date.now()
  let cached = googleSigningKeys.get(transport)
  if (!cached || cached.expiresAt <= now || (!cached.keys.has(kid) && now - cached.fetchedAt > 30000)) {
    try {
      const response = await transport('https://www.googleapis.com/oauth2/v3/certs', { redirect: 'error', signal: AbortSignal.timeout(7000) })
      if (!response.ok) throw new Error('Google signing keys unavailable')
      const { keys } = await response.json()
      const usable = keys.filter(key => key.kty === 'RSA' && key.alg === 'RS256' && key.use === 'sig')
      if (!usable.length) throw new Error('Google signing keys missing')
      const maxAge = Number(response.headers.get('cache-control')?.match(/\bmax-age=(\d+)/)?.[1] ?? 300)
      const age = Number(response.headers.get('age') ?? 0)
      const ttl = Math.max(0, Math.min(86400, maxAge - age))
      cached = {
        fetchedAt: now,
        expiresAt: now + ttl * 1000,
        keys: new Map(usable.map(key => [key.kid, createPublicKey({ key, format: 'jwk' })]))
      }
      googleSigningKeys.set(transport, cached)
    } catch {
      check(false, 'Google sign-in verification could not be reached. Try again in a moment.', 503)
    }
  }
  return cached.keys.get(kid)
}

export async function verifyGoogleIdToken(idToken, expectedClientId, expectedNonce, transport = fetch) {
  check(typeof idToken === 'string' && idToken.length <= 8192, 'Invalid Google sign-in token.', 401)
  const parts = idToken.split('.')
  check(parts.length === 3 && parts.every(part => /^[A-Za-z0-9_-]+$/.test(part)), 'Invalid Google sign-in token.', 401)
  const [headerPart, payloadPart, signature] = parts
  let header
  let info
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString())
    info = JSON.parse(Buffer.from(payloadPart, 'base64url').toString())
  } catch {
    check(false, 'Invalid Google sign-in token.', 401)
  }
  check(header?.alg === 'RS256' && typeof header.kid === 'string', 'Invalid Google sign-in token header.', 401)
  const signingKey = await getGoogleSigningKey(header.kid, transport)
  check(
    signingKey && verify('RSA-SHA256', Buffer.from(headerPart + '.' + payloadPart), signingKey, Buffer.from(signature, 'base64url')),
    'Google sign-in token signature is invalid.',
    401
  )
  check(info && typeof info === 'object', 'Google sign-in token is invalid.', 401)
  check(info.aud === expectedClientId, 'Google sign-in token audience does not match this server.', 401)
  check(info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com', 'Google sign-in token issuer is invalid.', 401)
  if (info.azp !== undefined) check(info.azp === expectedClientId, 'Google sign-in token party does not match.', 401)
  const now = Math.floor(Date.now() / 1000)
  check(Number.isFinite(info.exp) && info.exp > now, 'Google sign-in token has expired.', 401)
  check(Number.isFinite(info.iat) && info.iat <= now + 60, 'Google sign-in token has an invalid issue time.', 401)
  const expectedBuf = typeof expectedNonce === 'string' && expectedNonce.length >= 16 ? Buffer.from(expectedNonce) : null
  const actualBuf = typeof info.nonce === 'string' ? Buffer.from(info.nonce) : null
  const nonceOk = Boolean(expectedBuf && actualBuf && expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf))
  check(nonceOk, 'Google sign-in expired. Select Continue with Google again.', 401)
  check(info.email_verified === true || info.email_verified === 'true', 'Your Google email address must be verified.', 401)
  const email = normalizeEmail(info.email)
  check(typeof info.sub === 'string' && info.sub.trim().length > 0, 'Google account identifier is missing.', 401)
  const rawName = typeof info.name === 'string' && info.name.trim() ? info.name.trim() : email.split('@')[0]
  return { sub: info.sub.trim(), email, name: rawName.slice(0, 36) || 'Member' }
}

export function createAuthStore(folder, { scryptCost = SCRYPT_N } = {}) {
  const usersFile = join(folder, 'users.json')
  const sessionsFile = join(folder, 'sessions.json')

  let users = readJsonOrDefault(usersFile, [])
  let sessions = readJsonOrDefault(sessionsFile, [])
  if (!Array.isArray(users) || !Array.isArray(sessions)) {
    throw new Error('Stored authentication data is malformed.')
  }

  let activeScrypt = 0
  const scryptQueue = []
  async function runScrypt(fn) {
    if (activeScrypt >= 2) await new Promise(res => scryptQueue.push(res))
    activeScrypt++
    try {
      return await fn()
    } finally {
      activeScrypt--
      const next = scryptQueue.shift()
      if (next) next()
    }
  }

  const saveUsers = () => atomicWriteJson(usersFile, users)
  const saveSessions = () => atomicWriteJson(sessionsFile, sessions)

  function pruneExpired(nowMs = Date.now()) {
    const before = sessions.length
    sessions = sessions.filter(s => Date.parse(s.expiresAt) > nowMs && users.some(u => u.id === s.userId))
    if (sessions.length !== before) saveSessions()
  }
  pruneExpired()

  function getUserById(id) {
    return users.find(u => u.id === id) || null
  }

  function getAdmin() {
    return users.find(u => u.isAdmin && !u.isGuest) || null
  }

  function userDirectory() {
    return new Map(users.map(u => [u.id, u.name]))
  }

  function issueSession(userId, ua, ttlSeconds) {
    const token = randomBytes(32).toString('base64url')
    const tokenHash = sha256Hex(token)
    const now = new Date()
    const entry = {
      tokenHash,
      userId,
      label: sessionLabelFromUA(ua),
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
      lastSeenAt: now.toISOString()
    }
    sessions.push(entry)
    saveSessions()
    return { token, entry, cookie: buildSetCookie(token, ttlSeconds) }
  }

  function resolveSession(cookieHeader) {
    const token = parseSessionCookie(cookieHeader)
    if (!token) return null
    const tokenHash = sha256Hex(token)
    const nowMs = Date.now()
    const entry = sessions.find(s => s.tokenHash === tokenHash)
    if (!entry) return null
    if (Date.parse(entry.expiresAt) <= nowMs) {
      pruneExpired(nowMs)
      return null
    }
    const user = getUserById(entry.userId)
    if (!user) return null
    if (nowMs - Date.parse(entry.lastSeenAt) > 60000) {
      entry.lastSeenAt = new Date(nowMs).toISOString()
      try {
        saveSessions()
      } catch {}
    }
    return { user, session: entry, tokenHash }
  }

  function revokeByHash(tokenHash) {
    const before = sessions.length
    sessions = sessions.filter(s => s.tokenHash !== tokenHash)
    if (sessions.length !== before) {
      saveSessions()
      return true
    }
    return false
  }

  function revokeAllForUser(userId) {
    const removed = sessions.filter(s => s.userId === userId).map(s => s.tokenHash)
    if (removed.length) {
      sessions = sessions.filter(s => s.userId !== userId)
      saveSessions()
    }
    return removed
  }

  function listSessionsForUser(userId, currentHash) {
    const nowMs = Date.now()
    return sessions
      .filter(s => s.userId === userId && Date.parse(s.expiresAt) > nowMs)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(s => ({
        id: sha256Hex('session:' + s.tokenHash),
        label: s.label,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        lastSeenAt: s.lastSeenAt,
        current: s.tokenHash === currentHash
      }))
  }

  function revokeSessionByPublicId(userId, sessionPublicId) {
    check(typeof sessionPublicId === 'string' && /^[a-f0-9]{64}$/.test(sessionPublicId), 'Choose a valid active session.', 404)
    const match = sessions.find(s => s.userId === userId && sha256Hex('session:' + s.tokenHash) === sessionPublicId)
    check(match, 'That session was not found.', 404)
    revokeByHash(match.tokenHash)
    return match.tokenHash
  }

  async function register({ email: rawEmail, name: rawName, password: rawPassword, role: rawRole }, ua) {
    const email = normalizeEmail(rawEmail)
    check(!email.endsWith('@guest.invalid'), 'That email domain is reserved for guest sessions.')
    const name = validateName(rawName, 36)
    const password = validatePassword(rawPassword)
    const role = typeof rawRole === 'string' && rawRole.trim() ? rawRole.trim().slice(0, 40) : 'Member'
    check(!users.some(u => u.email === email), 'An account with that email already exists.', 409)
    const passwordHash = await runScrypt(() => hashPassword(password, scryptCost))
    check(!users.some(u => u.email === email), 'An account with that email already exists.', 409)
    const isAdmin = !users.some(u => u.isAdmin && !u.isGuest)
    const color = AVATAR_COLORS[users.length % AVATAR_COLORS.length]
    const user = {
      id: randomUUID(),
      email,
      name,
      role,
      color,
      passwordHash,
      isGuest: false,
      isAdmin,
      googleSub: null,
      createdAt: new Date().toISOString()
    }
    users.push(user)
    saveUsers()
    const issued = issueSession(user.id, ua, USER_SESSION_SECONDS)
    return { user, ...issued }
  }

  async function login({ email: rawEmail, password: rawPassword }, ua) {
    const email = normalizeEmail(rawEmail)
    check(typeof rawPassword === 'string' && rawPassword.length > 0, 'Invalid email or password.', 401)
    const user = users.find(u => u.email === email && !u.isGuest) || null
    const capturedHash = user?.passwordHash || null
    const ok = await runScrypt(async () => {
      if (!user || !capturedHash) {
        await verifyPassword(rawPassword, await getDummyHash(scryptCost), scryptCost)
        return false
      }
      return verifyPassword(rawPassword, capturedHash, scryptCost)
    })
    check(ok && user && user.passwordHash === capturedHash, 'Invalid email or password.', 401)
    const issued = issueSession(user.id, ua, USER_SESSION_SECONDS)
    return { user, ...issued }
  }

  function createGuest(ua) {
    const guestId = randomUUID()
    const user = {
      id: guestId,
      email: `${guestId}@guest.invalid`,
      name: 'Guest Reviewer',
      role: 'Guest',
      color: '#4F46E5',
      passwordHash: null,
      isGuest: true,
      isAdmin: false,
      googleSub: null,
      createdAt: new Date().toISOString()
    }
    users.push(user)
    saveUsers()
    const issued = issueSession(user.id, ua, GUEST_SESSION_SECONDS)
    return { user, ...issued }
  }

  function signInWithGoogleProfile(profile, ua) {
    check(!profile.email.endsWith('@guest.invalid'), 'That email domain is reserved for guest sessions.')
    let user = users.find(u => u.googleSub === profile.sub) || null
    let isNew = false
    if (user) {
      check(user.email === profile.email, 'Your Google email changed and does not match the linked account.', 409)
    } else {
      check(!users.some(u => u.email === profile.email), 'An account with that email already exists. Sign in with your password instead.', 409)
      user = {
        id: randomUUID(),
        email: profile.email,
        name: profile.name,
        role: 'Member',
        color: AVATAR_COLORS[users.length % AVATAR_COLORS.length],
        passwordHash: null,
        isGuest: false,
        isAdmin: false,
        googleSub: profile.sub,
        createdAt: new Date().toISOString()
      }
      users.push(user)
      saveUsers()
      isNew = true
    }
    const issued = issueSession(user.id, ua, USER_SESSION_SECONDS)
    return { user, isNew, ...issued }
  }

  function updateProfile(userId, { name: rawName, role: rawRole, color: rawColor }) {
    const user = getUserById(userId)
    check(user, 'Account was not found.', 404)
    const name = validateName(rawName, 36)
    check(typeof rawRole === 'string' && rawRole.trim().length <= 40, 'Role must be 40 characters or fewer.')
    check(typeof rawColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawColor), 'Choose a valid six-digit hex color.')
    user.name = name
    user.role = rawRole.trim() || (user.isGuest ? 'Guest' : 'Member')
    user.color = rawColor.toUpperCase()
    saveUsers()
    return user
  }

  async function changePassword(userId, { currentPassword, newPassword }, ua) {
    const user = getUserById(userId)
    check(user && !user.isGuest && user.passwordHash, 'Password changes apply only to local password accounts.', 403)
    const priorHash = user.passwordHash
    const valid = await runScrypt(() => verifyPassword(currentPassword, priorHash, scryptCost))
    check(valid, 'Current password is incorrect.', 401)
    const nextPassword = validatePassword(newPassword)
    const nextHash = await runScrypt(() => hashPassword(nextPassword, scryptCost))
    check(user.passwordHash === priorHash, 'Password changed in another session. Please try again.', 409)
    const revokedHashes = revokeAllForUser(user.id)
    user.passwordHash = nextHash
    saveUsers()
    const issued = issueSession(user.id, ua, USER_SESSION_SECONDS)
    return { user, revokedHashes, ...issued }
  }

  return {
    pruneExpired,
    getUserById,
    getAdmin,
    userDirectory,
    resolveSession,
    revokeByHash,
    revokeAllForUser,
    listSessionsForUser,
    revokeSessionByPublicId,
    register,
    login,
    createGuest,
    signInWithGoogleProfile,
    updateProfile,
    changePassword,
    countUsers: () => users.length
  }
}
