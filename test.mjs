import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, readFileSync } from 'node:fs'
import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { day, summary, sample, mutate, migrateBoardV1, formatInviteCode } from './domain.mjs'
import { hashPassword, verifyPassword } from './auth.mjs'
import { start } from './server.mjs'
import { FREE_AI_MODELS, DEFAULT_AI_MODEL } from './public/ai-models.mjs'
import {
  handoff,
  isValidDraft,
  captureTasks,
  breakdownTask,
  projectBrief,
  rebalanceSuggestion,
  scanImage,
  testGeminiConnection,
  analystReply
} from './gemini.mjs'

const change = (b, action, fields = {}) =>
  mutate(b, { revision: b.revision, projectId: b.projects.at(-1).id, action, ...fields })

test('Domain: sample milestone, stable owner change, counts, subtasks do not alter % and reopen', () => {
  let b = sample()
  const p = b.projects[0]
  const rehearsal = p.tasks[2]
  const projector = p.tasks[3]
  const s0 = summary(p)
  assert.equal(s0.done, 2)
  assert.equal(s0.ongoing, 2)
  assert.equal(s0.pending, 1)
  assert.equal(s0.total, 5)
  assert.equal(s0.percent, 40)
  assert.equal(s0.next.id, rehearsal.id)

  b = change(b, 'subtaskAdd', { taskId: rehearsal.id, title: 'Check timer' })
  assert.equal(summary(b.projects[0]).percent, 40)
  const stId = b.projects[0].tasks[2].subtasks.at(-1).id
  b = change(b, 'subtaskToggle', { taskId: rehearsal.id, subtaskId: stId })
  assert.equal(b.projects[0].tasks[2].subtasks.at(-1).done, true)
  assert.equal(summary(b.projects[0]).percent, 40)
  b = change(b, 'subtaskRemove', { taskId: rehearsal.id, subtaskId: stId })
  b = change(b, 'commentAdd', { taskId: rehearsal.id, text: 'Slides are locked.' })
  assert.equal(b.projects[0].tasks[2].comments.length, 1)

  b = change(b, 'status', { taskId: rehearsal.id, status: 'Completed' })
  assert.equal(summary(b.projects[0]).percent, 60)
  assert.equal(summary(b.projects[0]).next.id, projector.id)

  b = change(b, 'edit', { ...projector, taskId: projector.id, owner: p.members[0].id, priority: 'High' })
  assert.equal(summary(b.projects[0]).next.owner, p.members[0].id)
  assert.equal(summary(b.projects[0]).percent, 60)
  assert.equal(b.projects[0].tasks[3].priority, 'High')

  b = change(b, 'status', { taskId: rehearsal.id, status: 'Ongoing' })
  assert.equal(summary(b.projects[0]).percent, 40)
})

test('Domain: project isolation, 0/33/67/100/50%, overdue boundary, ties and sample copy', () => {
  let b = change(sample(), 'project', { name: 'Science fair' })
  const p = () => b.projects[1]
  const s = () => summary(p(), '2026-12-18')
  assert.equal(s().percent, 0)
  for (const name of ['Mira', 'Ravi']) b = change(b, 'member', { name })
  for (const [title, owner, due] of [
    ['Print labels', 0, 18],
    ['Pack samples', 1, 19],
    ['Check display', 0, 17]
  ]) {
    b = change(b, 'add', { title, owner: p().members[owner].id, due: '2026-12-' + due, status: 'Pending' })
  }
  const [one, two, three] = p().tasks
  b = change(b, 'status', { taskId: one.id, status: 'Completed' })
  assert.equal(s().percent, 33)
  b = change(b, 'status', { taskId: three.id, status: 'Ongoing' })
  assert.equal(s().overdue, 1)
  b = change(b, 'edit', { ...three, taskId: three.id, due: '2026-12-18', status: 'Ongoing' })
  assert.equal(s().overdue, 0)
  b = change(b, 'status', { taskId: three.id, status: 'Completed' })
  assert.equal(s().percent, 67)
  b = change(b, 'remove', { taskId: two.id })
  assert.equal(s().percent, 100)
  assert.equal(s().next, null)
  b = change(b, 'status', { taskId: one.id, status: 'Ongoing' })
  assert.equal(s().percent, 50)
  assert.equal(summary(b.projects[0]).percent, 40)

  b = mutate(b, { revision: b.revision, action: 'sample' })
  assert.equal(b.projects.at(-1).name, 'Campus showcase (2)')

  let tied = change(b, 'project', { name: 'Tie check' })
  tied = change(tied, 'member', { name: 'Kiran' })
  const owner = tied.projects.at(-1).members[0].id
  tied = change(tied, 'add', { title: 'First same day', owner, due: '2026-12-20', status: 'Pending' })
  tied = change(tied, 'add', { title: 'Second same day', owner, due: '2026-12-20', status: 'Ongoing' })
  assert.equal(summary(tied.projects.at(-1)).next.title, 'First same day')
})

test('Domain: invalid inputs, IST midnight boundary, and v1 migration', () => {
  const b = sample()
  const p = b.projects[0]
  const t = p.tasks[0]
  for (const fields of [
    { title: '  ' },
    { owner: 'unknown' },
    { due: '2026-02-29' },
    { due: '0000-01-01' },
    { status: 'Almost finished' },
    { priority: 'Extreme' }
  ]) {
    assert.throws(() => change(b, 'add', { ...t, ...fields }))
  }
  assert.throws(() => change(b, 'member', { name: ' AShA ' }))
  assert.throws(() => mutate(b, { revision: -1 }), e => e.status === 409)
  assert.equal(day(0, new Date('2026-12-17T18:29:59Z')), '2026-12-17')
  assert.equal(day(0, new Date('2026-12-17T18:30:00Z')), '2026-12-18')

  const legacy = {
    revision: 3,
    projects: [{ id: 'p1', name: 'Legacy', members: [{ id: 'm1', name: 'Asha' }], tasks: [{ id: 't1', title: 'Old', owner: 'm1', status: 'Pending', due: '2026-12-20' }] }]
  }
  const mig = migrateBoardV1(legacy, { id: 'u1', name: 'Asha' })
  assert.equal(mig.changed, true)
  assert.equal(mig.board.revision, 4)
  assert.equal(mig.board.projects[0].ownerUserId, 'u1')
  assert.equal(mig.board.projects[0].members.length, 2)
  assert.equal(mig.board.projects[0].members[1].name, 'Asha (2)')
  assert.equal(mig.board.projects[0].tasks[0].priority, 'Normal')
  assert.ok(formatInviteCode(mig.board.projects[0].inviteCode).includes('-'))
})

test('Auth: scrypt password hashing and verification', async () => {
  const hash = await hashPassword('CorrectHorse99!', 1024)
  assert.ok(hash.startsWith('scrypt$1024$8$1$'))
  assert.equal(await verifyPassword('CorrectHorse99!', hash, 1024), true)
  assert.equal(await verifyPassword('WrongPassword!', hash, 1024), false)
  assert.equal(await verifyPassword('anything', 'malformed', 1024), false)
})

test('Gemini AI Studio: handoff, capture, breakdown, brief, rebalance, scan-image and connection test', async () => {
  const p = sample().projects[0]
  assert.equal((await handoff(p, { key: '' })).mode, 'Local draft')
  const transport = async (url, init) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions')
    assert.equal(init.headers['Api-Revision'], '2026-05-20')
    const body = JSON.parse(init.body)
    assert.equal(body.store, false)
    if (body.input === 'Reply OK') return Response.json({ output_text: 'OK' })
    const parsed = typeof body.input === 'string' ? JSON.parse(body.input) : null
    if (parsed?.title && !parsed?.description) {
      return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'What would help you finish Rehearse the demo?' }] }] })
    }
    if (parsed?.prompt) {
      return Response.json({ output_text: JSON.stringify({ tasks: [{ title: 'Print cue cards', ownerName: 'Asha', due: '2026-12-19', priority: 'High' }] }) })
    }
    if (parsed?.description !== undefined) {
      return Response.json({ output_text: JSON.stringify({ steps: ['Step one', 'Step two', 'Step three'] }) })
    }
    if (parsed?.projectName && parsed?.tasks) {
      return Response.json({ output_text: JSON.stringify({ headline: 'Two of five done.', risks: [], workloadNote: 'Balanced.', nextActions: ['Rehearse the demo'] }) })
    }
    if (Array.isArray(body.input)) {
      return Response.json({ output_text: JSON.stringify({ tasks: [{ title: 'Buy tape', ownerName: 'Dev', due: '2026-12-18', priority: 'Low' }] }) })
    }
    if (parsed?.question && parsed?.metrics) {
      return Response.json({ output_text: 'Campus showcase is at 40% completion with two tasks finished and three still open.' })
    }
    return Response.json({ output_text: JSON.stringify({ taskTitle: 'Share the recap', fromOwner: 'Asha', toOwner: 'Dev', reason: 'Balances queue.' }) })
  }

  const h = await handoff(p, { key: 'mock', transport })
  assert.equal(h.mode, 'Gemini draft')
  assert.equal(h.sentPayload.title, 'Rehearse the demo')

  assert.equal(isValidDraft('Did you start Rehearse the demo? What next?', 'Rehearse the demo'), false)
  assert.equal(isValidDraft('Ready for Rehearse the demo \u2014 today?', 'Rehearse the demo'), false)

  const capLocal = await captureTasks(p, 'Make slides by tomorrow for Asha and test mic in 2 days with Dev', { key: '', today: '2026-12-18' })
  assert.equal(capLocal.mode, 'Local draft')
  assert.equal(capLocal.tasks.length, 2)
  assert.equal(capLocal.tasks[0].due, '2026-12-19')
  assert.equal(capLocal.tasks[0].ownerName, 'Asha')

  const capLive = await captureTasks(p, 'Print cue cards for Asha tomorrow', { key: 'mock', transport, today: '2026-12-18' })
  assert.equal(capLive.mode, 'Gemini draft')
  assert.equal(capLive.tasks[0].title, 'Print cue cards')

  const bd = await breakdownTask(p, p.tasks[2].id, { key: 'mock', transport })
  assert.equal(bd.mode, 'Gemini draft')
  assert.equal(bd.steps.length, 3)

  const br = await projectBrief(p, { key: 'mock', transport, today: '2026-12-18' })
  assert.equal(br.metrics.percent, 40)
  assert.equal(br.mode, 'Gemini draft')

  const reb = await rebalanceSuggestion(p, { key: '', today: '2026-12-18' })
  assert.equal(reb.proposal, null)

  const tinyPng = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64')
  const scanNoKey = await scanImage(p, { imageData: tinyPng, mimeType: 'image/png' }, { key: '' })
  assert.equal(scanNoKey.mode, 'Unavailable')
  const scanLive = await scanImage(p, { imageData: tinyPng, mimeType: 'image/png' }, { key: 'mock', transport })
  assert.equal(scanLive.mode, 'Gemini draft')
  assert.equal(scanLive.sentPayload.image.redacted, true)

  const anMem = await analystReply(p, 'Show workload by member', { key: '', effort: 'high', today: '2026-12-18' })
  assert.equal(anMem.mode, 'Local analyst')
  assert.equal(anMem.chartKind, 'bar-member')
  assert.equal(anMem.effort, 'high')
  assert.equal(anMem.chartData.length, 3)
  assert.equal(anMem.sentPayload.metrics.percent, 40)

  const anLine = await analystReply(p, 'Show delay and rework trend', { key: '', effort: 'low', today: '2026-12-18' })
  assert.equal(anLine.chartKind, 'line-delay')
  assert.equal(anLine.chartData.length, 7)

  const anLive = await analystReply(p, 'Summarize completion', { key: 'mock', transport, today: '2026-12-18' })
  assert.equal(anLive.mode, 'Gemini analyst')
  assert.equal(anLive.chartKind, 'bar-status')
  assert.equal(anLive.chartData.length, 4)

  const attempted = []
  const anBackup = await analystReply(p, 'Summarize completion', {
    key: 'mock',
    model: DEFAULT_AI_MODEL,
    effort: 'high',
    transport: (url, request) => {
      const body = JSON.parse(request.body)
      attempted.push(body.model)
      assert.equal(body.store, false)
      assert.equal(body.generation_config.thinking_level, 'high')
      return attempted.length === 1 ? new Response(null, { status: 503 }) : transport(url, request)
    }
  })
  assert.deepEqual(attempted, FREE_AI_MODELS.map(({ id }) => id))
  assert.equal(anBackup.mode, 'Gemini analyst')
  assert.equal(anBackup.model, FREE_AI_MODELS[1].id)

  const ping = await testGeminiConnection({ key: 'mock', transport })
  assert.equal(ping.ok, true)
})

function cookieFrom(res) {
  const raw = res.headers.get('set-cookie')
  return raw ? raw.split(';')[0] : ''
}

test('Server: auth sessions, guest isolation, cross-account invite join, 409 conflict, SSE, settings and security', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'relay-v2-'))
  const envPath = join(folder, '.env')
  const linkPath = new URL('./public/vendor/escape-test.txt', import.meta.url)
  const prevKey = process.env.GEMINI_API_KEY
  const prevModel = process.env.GEMINI_MODEL
  const previousGoogleClient = process.env.GOOGLE_CLIENT_ID
  const googleClient = 'relay-test.apps.googleusercontent.com'
  const { publicKey: gPub, privateKey: gPriv } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const gJwk = { ...gPub.export({ format: 'jwk' }), kid: 'relay-test-kid', alg: 'RS256', use: 'sig' }
  const signGoogleJwt = payload => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: gJwk.kid })).toString('base64url')
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const s = cryptoSign('RSA-SHA256', Buffer.from(h + '.' + p), gPriv).toString('base64url')
    return `${h}.${p}.${s}`
  }
  const googleTransport = async url => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Response.json({ keys: [gJwk] }, { headers: { 'Cache-Control': 'public, max-age=300' } })
    }
    return new Response('Not found', { status: 404 })
  }
  let active
  try {
    delete process.env.GEMINI_API_KEY
    symlinkSync(new URL('./server.mjs', import.meta.url), linkPath)
    process.env.GOOGLE_CLIENT_ID = googleClient
    active = await start({ port: 0, folder, envPath, scryptCost: 1024, handoffCooldownMs: 0, googleTransport })

    const req = (path, { method = 'GET', body, cookie = '', headers = {} } = {}) =>
      fetch(active.url + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers
        },
        body: body !== undefined ? JSON.stringify(body) : undefined
      })

    // Public static + SPA + vendor routes
    for (const p of ['/', '/board', '/login', '/style.css', '/home.css', '/home-stage.mjs', '/smooth-scroll.mjs', '/ui.mjs', '/studio.mjs', '/api.mjs', '/audio.mjs', '/scene.mjs', '/domain.mjs', '/vendor/three.mjs', '/vendor/gsap.mjs', '/vendor/fonts/archivo-latin-wght-normal.woff2', '/api/health']) {
      assert.equal((await req(p)).status, 200, `expected 200 for ${p}`)
    }
    assert.equal((await req('/login')).headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups')
    assert.equal((await req('/login')).headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
    assert.equal((await (await req('/api/auth/me')).json()).googleClientId, googleClient)
    const nowSec = Math.floor(Date.now() / 1000)
    // Missing nonce cookie -> 401
    assert.equal((await req('/api/auth/google', { method: 'POST', body: { idToken: signGoogleJwt({ aud: googleClient, iss: 'https://accounts.google.com', iat: nowSec, exp: nowSec + 60, nonce: 'x', email_verified: true, email: 'google-test@gmail.com', sub: 'g-1', name: 'Google Test' }) } })).status, 401)
    // Fetch nonce cookie + wrong audience -> 401
    const nBad = await req('/api/auth/google/nonce')
    assert.equal(nBad.status, 200)
    const nBadCookie = cookieFrom(nBad)
    const { nonce: badNonce } = await nBad.json()
    assert.equal((await req('/api/auth/google', {
      method: 'POST',
      cookie: nBadCookie,
      body: { idToken: signGoogleJwt({ aud: 'other.apps.googleusercontent.com', iss: 'https://accounts.google.com', iat: nowSec, exp: nowSec + 60, nonce: badNonce, email_verified: true, email: 'google-test@gmail.com', sub: 'g-1', name: 'Google Test' }) }
    })).status, 401)
    // Valid RS256 signed JWT + matching nonce cookie -> 200, creates user + Campus showcase sample, clears nonce
    const nOk = await req('/api/auth/google/nonce')
    const nOkCookie = cookieFrom(nOk)
    const { nonce: okNonce } = await nOk.json()
    const validJwt = signGoogleJwt({ aud: googleClient, iss: 'https://accounts.google.com', iat: nowSec, exp: nowSec + 60, nonce: okNonce, email_verified: true, email: 'google-test@gmail.com', sub: 'g-1', name: 'Google Test' })
    const googleSignIn = await req('/api/auth/google', { method: 'POST', cookie: nOkCookie, body: { idToken: validJwt } })
    assert.equal(googleSignIn.status, 200)
    const gSetCookies = googleSignIn.headers.getSetCookie ? googleSignIn.headers.getSetCookie() : [googleSignIn.headers.get('set-cookie') || '']
    assert.ok(gSetCookies.some(c => c.startsWith('relay_google_nonce=;') || c.includes('Max-Age=0')), 'nonce cookie cleared')
    const gCookie = gSetCookies.find(c => c.startsWith('relay_session=')).split(';')[0]
    const gMe = await (await req('/api/auth/me', { cookie: gCookie })).json()
    assert.equal(gMe.user.name, 'Google Test')
    assert.equal(gMe.user.isAdmin, false)
    const gUserBoard = await (await req('/api/board', { cookie: gCookie })).json()
    assert.equal(gUserBoard.projects.length, 1)
    assert.equal(summary(gUserBoard.projects[0]).percent, 40)
    // Returning Google user with fresh nonce keeps same single project (no duplicate sample)
    const nRet = await req('/api/auth/google/nonce')
    const nRetCookie = cookieFrom(nRet)
    const { nonce: retNonce } = await nRet.json()
    assert.equal((await req('/api/auth/google', { method: 'POST', cookie: nRetCookie, body: { idToken: validJwt } })).status, 401)
    const gRet = await req('/api/auth/google', { method: 'POST', cookie: nRetCookie, body: { idToken: signGoogleJwt({ aud: googleClient, iss: 'https://accounts.google.com', iat: nowSec, exp: nowSec + 60, nonce: retNonce, email_verified: true, email: 'google-test@gmail.com', sub: 'g-1', name: 'Google Test' }) } })
    assert.equal(gRet.status, 200)
    const gRetCookie = gRet.headers.getSetCookie().find(c => c.startsWith('relay_session=')).split(';')[0]
    assert.equal((await (await req('/api/board', { cookie: gRetCookie })).json()).projects.length, 1)
    for (const p of ['/server.mjs', '/auth.mjs', '/.env', '/.local/board.json', '/.local/users.json', '/handoff.txt', '/vendor/escape-test.txt']) {
      assert.equal((await req(p)).status, 404, `expected 404 for ${p}`)
    }
    assert.equal((await req('/api/board')).status, 401)
    assert.equal((await req('/api/board', { headers: { Origin: 'http://evil.example' } })).status, 403)

    // Register Account A (becomes admin)
    const regA = await req('/api/auth/register', {
      method: 'POST',
      body: { name: 'Prashanth', email: 'prashanth@example.edu', password: 'Password123!', includeSample: true }
    })
    assert.equal(regA.status, 200)
    const cookieA = cookieFrom(regA)
    const userA = (await regA.json()).user
    assert.equal(userA.isAdmin, true)

    // Duplicate email -> 409
    const dupA = await req('/api/auth/register', {
      method: 'POST',
      body: { name: 'Other', email: 'PRASHANTH@example.edu', password: 'Password123!' }
    })
    assert.equal(dupA.status, 409)

    // Wrong password -> 401
    assert.equal((await req('/api/auth/login', { method: 'POST', body: { email: 'prashanth@example.edu', password: 'WrongPassword!' } })).status, 401)

    // Guest session is isolated from Account A
    const gRes = await req('/api/auth/guest', { method: 'POST', body: {} })
    assert.equal(gRes.status, 200)
    const cookieG = cookieFrom(gRes)
    const gBoard = await (await req('/api/board', { cookie: cookieG })).json()
    assert.equal(gBoard.projects.length, 1)
    assert.equal(summary(gBoard.projects[0]).percent, 40)
    assert.equal(gBoard.projects[0].inviteCode, null)
    // Guest cannot configure Gemini settings
    assert.equal((await req('/api/settings/gemini', { method: 'POST', cookie: cookieG, body: { key: 'AIzaSyFakeKey1234567890' } })).status, 403)
    // Guest can run the grounded Analyst side chat
    const chatRes = await req('/api/ai/chat', {
      method: 'POST',
      cookie: cookieG,
      body: { projectId: gBoard.projects[0].id, revision: gBoard.revision, question: 'Show workload by member', effort: 'high' }
    })
    assert.equal(chatRes.status, 200)
    const chatJson = await chatRes.json()
    assert.equal(chatJson.chartKind, 'bar-member')
    assert.equal(chatJson.effort, 'high')

    // Register Account B (cannot see Account A's project until joining with invite code)
    const regB = await req('/api/auth/register', {
      method: 'POST',
      body: { name: 'Asha', email: 'asha@example.edu', password: 'Password456!' }
    })
    const cookieB = cookieFrom(regB)
    const boardB0 = await (await req('/api/board', { cookie: cookieB })).json()
    assert.equal(boardB0.projects.length, 0)

    const boardA0 = await (await req('/api/board', { cookie: cookieA })).json()
    const code = boardA0.projects[0].inviteCode
    assert.ok(code && code.length === 8)

    // Account B joins with formatted invite code
    const joinRes = await req('/api/change', {
      method: 'POST',
      cookie: cookieB,
      body: { revision: boardB0.revision, action: 'join', inviteCode: formatInviteCode(code) }
    })
    assert.equal(joinRes.status, 200)
    const boardB1 = await joinRes.json()
    assert.equal(boardB1.projects.length, 1)
    assert.equal(boardB1.projects[0].inviteCode, null)
    assert.equal(boardB1.joinedProjectId, boardA0.projects[0].id)

    // Non-admin Account B cannot change global Gemini settings or inspect admin systems
    assert.equal((await req('/api/settings/gemini', { method: 'POST', cookie: cookieB, body: { key: 'AIzaSyBlockedKey123456' } })).status, 403)
    assert.equal((await req('/api/admin/systems', { cookie: cookieB })).status, 403)
    const adminSys = await req('/api/admin/systems', { cookie: cookieA })
    assert.equal(adminSys.status, 200)
    assert.ok((await adminSys.json()).server.revision >= boardB1.revision)

    // Two-tab / two-account 409 conflict
    const projId = boardB1.projects[0].id
    const tId = boardB1.projects[0].tasks[2].id
    const [r1, r2] = await Promise.all([
      req('/api/change', { method: 'POST', cookie: cookieA, body: { revision: boardB1.revision, projectId: projId, action: 'status', taskId: tId, status: 'Completed' } }),
      req('/api/change', { method: 'POST', cookie: cookieB, body: { revision: boardB1.revision, projectId: projId, action: 'status', taskId: tId, status: 'Completed' } })
    ])
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409])

    const paidModel = 'gemini-4-neon'
    const { revision: guestRevision } = await (await req('/api/board', { cookie: cookieG })).json()
    assert.equal((await req('/api/ai/chat', {
      method: 'POST', cookie: cookieG,
      body: { revision: guestRevision, projectId: gBoard.projects[0].id, question: 'Show progress', model: paidModel }
    })).status, 400)
    assert.equal((await req('/api/settings/gemini', {
      method: 'POST', cookie: cookieA,
      body: { key: 'sentinel-key-not-exposed-99', model: paidModel }
    })).status, 400)

    // Admin saves Gemini key to isolated envPath without exposing it
    const saveKey = await req('/api/settings/gemini', {
      method: 'POST',
      cookie: cookieA,
      body: { key: 'sentinel-key-not-exposed-99', model: DEFAULT_AI_MODEL }
    })
    assert.equal(saveKey.status, 200)
    const healthTxt = await (await req('/api/health')).text()
    assert.equal(healthTxt.includes('sentinel-key-not-exposed-99'), false)
    assert.equal(JSON.parse(healthTxt).gemini, true)
    assert.ok(readFileSync(envPath, 'utf8').includes(`GEMINI_MODEL=${DEFAULT_AI_MODEL}`))

    // Session list & password change revokes old cookie
    const sessList = await (await req('/api/auth/sessions', { cookie: cookieA })).json()
    assert.equal(sessList.sessions.length, 1)
    const pwdRes = await req('/api/auth/password', {
      method: 'POST',
      cookie: cookieA,
      body: { currentPassword: 'Password123!', newPassword: 'NewStrongPassword789!' }
    })
    assert.equal(pwdRes.status, 200)
    const cookieA2 = cookieFrom(pwdRes)
    assert.equal((await req('/api/board', { cookie: cookieA })).status, 401)
    assert.equal((await req('/api/board', { cookie: cookieA2 })).status, 200)

    // Single-writer lock rejects second server
    await assert.rejects(() => start({ port: 0, folder, scryptCost: 1024 }), /already using this data folder/)

    // Restart preserves data and sessions
    await new Promise(r => active.server.close(r))
    active = await start({ port: 0, folder, envPath, scryptCost: 1024 })
    const afterRestart = await (await req('/api/board', { cookie: cookieA2 })).json()
    assert.equal(summary(afterRestart.projects[0]).percent, 60)

    // Verify raw session tokens are never persisted in sessions.json
    const rawSessions = readFileSync(join(folder, 'sessions.json'), 'utf8')
    const rawToken = cookieA2.split('=')[1]
    assert.equal(rawSessions.includes(rawToken), false)

    assert.equal((await req('/api/auth/guest', { method: 'POST', cookie: cookieA2, body: {} })).status, 409)
    const switched = await req('/api/auth/guest', { method: 'POST', cookie: cookieA2, body: { switchAccount: true } })
    assert.equal(switched.status, 200)
    assert.equal((await switched.json()).user.isGuest, true)
    assert.equal((await req('/api/board', { cookie: cookieA2 })).status, 401)
    const switchedCookie = cookieFrom(switched)
    const resumed = await req('/api/auth/guest', { method: 'POST', cookie: switchedCookie, body: {} })
    assert.equal(resumed.headers.get('set-cookie'), null)
    const switchedBoard = await (await req('/api/board', { cookie: switchedCookie })).json()
    assert.equal(switchedBoard.projects.length, 1)
    assert.equal(summary(switchedBoard.projects[0]).percent, 40)
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = prevKey
    if (prevModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = prevModel
    if (previousGoogleClient === undefined) delete process.env.GOOGLE_CLIENT_ID
    else process.env.GOOGLE_CLIENT_ID = previousGoogleClient
    rmSync(linkPath, { force: true })
    active?.server?.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
