import {
  states,
  priorities,
  day,
  summary,
  memberMetrics,
  createSampleProject,
  formatInviteCode
} from './domain.mjs'
import { api, exportProjectCsv, exportProjectJson } from './api.mjs'
import { relayAudio } from './audio.mjs'
import { initStudio } from './studio.mjs'
import { DEFAULT_AI_MODEL } from './ai-models.mjs'
import { initHomeStage } from './home-stage.mjs'
import { initGlobe, createEarthGlobe } from './globe.mjs'
import { initGraph } from './graph.mjs'
import { initCursorText, staggerText } from './cursor-text.mjs'
import { initParticleText } from './particle-text.mjs'
import {
  gsap
} from './vendor/gsap.mjs'
import {
  initMotion,
  animateEntrance,
  runVaultTransition,
  syncGlider,
  syncAllGliders,
  captureBoardFlip,
  playBoardFlip,
  animateViewSwitch,
  pulseRailComplete,
  scrollToY,
  scrollToEl,
  refreshScrollReveals
} from './motion.mjs'

const $ = id => document.getElementById(id)
const AVATAR_COLORS = ['#2563EB', '#0EA5E9', '#0D9488', '#D97706', '#DC2626', '#7C3AED', '#4F46E5', '#059669']
const PRIO_RANK = { High: 0, Normal: 1, Low: 2 }

let currentUser = null
let googleClientId = null
let hostedDemo = false
let googleSignInObserver = null
let googleButtonWidth = 0
let googleButtonTheme = ''
let googleButtonText = ''
let googleNonceReady = false
let googleInitPromise = null
let guestShouldAddTask = false
let board = null
let projectId = null
let selectedId = null
let activeView = 'board'
let ownerFilter = ''
let statusFilter = ''
let priorityFilter = ''
let searchQuery = ''
let sortMode = 'manual'
let timelineOffsetDays = 0
let handoffTone = 'friendly'
let writing = false
let preparingHandoff = false
let requestSeq = 0
let lastDraftText = ''
let openDrawerId = null
let drawerOpener = null
let detailTaskId = null
let detailRevision = 0
let modalMode = null
let modalOpener = null
let build = null
let geminiConfigured = false
let geminiModel = DEFAULT_AI_MODEL
let sse = null
let sseRetryTimer = null
let presenceByProject = new Map()
let pendingRefresh = false
const clientId = 'tab-' + Math.random().toString(36).slice(2, 10)
let homeStage = null
let vaultGlobe = null
let heroGlobe = null
let globe = null
let graph = null
let cursorText = null
let particleText = null
let networkClients = []
let displayedPercent = 0
let targetPercent = 0
const percentProxy = { v: 0 }
let percentTween = null
let selectedSwatch = '#2563EB'
let keystrokeCounter = 0
let homeProjKey = 'campus'
let homeTaskId = null

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const current = () => board?.projects?.find(p => p.id === projectId) || null

function make(tag, txt = '', cls = '') {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  el.textContent = txt
  return el
}

function setOptions(select, values, selected) {
  select.replaceChildren(...values.map(([value, label]) => new Option(label, value)))
  if (selected !== undefined) select.value = selected
}

function initialsOf(name) {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return parts[0].slice(0, 2).toUpperCase()
}

function dateLabel(iso, todayIso = board?.today || day()) {
  if (!iso) return ''
  if (iso === todayIso) return 'Today'
  const tMs = Date.parse(todayIso + 'T12:00:00Z')
  const iMs = Date.parse(iso + 'T12:00:00Z')
  const diff = Math.round((iMs - tMs) / 86400000)
  if (diff === -1) return 'Yesterday'
  if (diff === 1) return 'Tomorrow'
  return new Date(iMs).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: iso.slice(0, 4) === todayIso.slice(0, 4) ? undefined : 'numeric'
  })
}

function timeStampLabel(iso) {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(iso))
  } catch {
    return iso.slice(0, 16).replace('T', ' ')
  }
}

function notice(message, tone = 'info') {
  const el = $('notice')
  if (!el) return
  el.textContent = message
  if (tone === 'error') el.dataset.tone = 'error'
  else delete el.dataset.tone
}

function applyBoard(incoming) {
  if (!incoming || typeof incoming.revision !== 'number') return false
  if (board && incoming.revision < board.revision) return false
  if (board && incoming.revision === board.revision && incoming.today === board.today) {
    // Allow full overwrite only when project list changed (e.g. account switch)
    if (board.projects.length === incoming.projects.length) return false
  }
  board = incoming
  return true
}

// Theme & Sound
function isDarkTheme() {
  return document.documentElement.dataset.theme !== 'light'
}

function syncThemeControls() {
  const dark = isDarkTheme()
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.content = dark ? '#000000' : '#ffffff'
  for (const btn of document.querySelectorAll('.theme-toggle-btn')) {
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false')
    btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme')
    const lbl = btn.querySelector('.theme-label')
    if (lbl) lbl.textContent = dark ? 'Light' : 'Dark'
  }
  homeStage?.setTheme?.(dark)
  vaultGlobe?.setTheme?.(dark)
  heroGlobe?.setTheme?.(dark)
  globe?.setTheme?.(dark)
  particleText?.setTheme?.(dark)
  renderGoogleSignInButton()
}

function toggleTheme() {
  const next = isDarkTheme() ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  relayAudio.playClick()
  syncThemeControls()
}

function syncSoundControls() {
  const on = relayAudio.isEnabled
  for (const btn of document.querySelectorAll('.sound-toggle-btn')) {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false')
    const lbl = btn.querySelector('.sound-label')
    if (lbl) lbl.textContent = on ? 'Sound on' : 'Sound off'
  }
}

function initPreferences() {
  syncThemeControls()
  syncSoundControls()
  for (const btn of document.querySelectorAll('.theme-toggle-btn')) btn.onclick = toggleTheme
  for (const btn of document.querySelectorAll('.sound-toggle-btn')) {
    btn.onclick = () => {
      relayAudio.toggle()
      syncSoundControls()
    }
  }
}

// Studio Drawer controller
const studio = initStudio({
  currentProject: current,
  revision: () => board?.revision ?? 0,
  today: () => board?.today || day(),
  notice,
  applyMutation: async (action, expectedRevision) => {
    return change(action, expectedRevision ?? board.revision)
  },
  syncFromConflict: freshBoard => {
    if (applyBoard(freshBoard)) {
      clearDraft()
      renderWorkspace()
    }
  },
  refreshHealth: () => checkHealth(),
  refreshOpenTaskDrawer: () => {
    if (openDrawerId === 'task-drawer' && detailTaskId) populateTaskDrawer(detailTaskId)
  }
})

// Segmented rail builder
function renderSegRail(container, project, todayIso, interactive) {
  container.replaceChildren()
  const tasks = project?.tasks || []
  if (!tasks.length) {
    container.append(make('span', '', 'seg-slot seg-empty'))
    return
  }
  for (const t of tasks) {
    const phase = states.indexOf(t.status)
    const isOverdue = t.status !== 'Completed' && t.due < todayIso
    const el = document.createElement(interactive ? 'button' : 'span')
    el.className = 'seg-slot'
    el.dataset.phase = String(phase)
    if (t.id === selectedId) el.dataset.selected = 'true'
    if (isOverdue) el.dataset.overdue = 'true'
    if (interactive) {
      el.type = 'button'
      el.setAttribute('aria-label', `${t.title}, ${t.status}`)
      el.title = `${t.title} (${t.status})`
      el.onclick = () => selectTask(t.id)
    }
    container.append(el)
  }
}

// Arclight-inspired Home Screen (signed-out default with live Campus showcase preview + illustrative Indian squads)
function shiftIstIso(todayIso, deltaDays) {
  return new Date(Date.parse(todayIso + 'T12:00:00Z') + deltaDays * 86400000).toISOString().slice(0, 10)
}

function buildHomeProjects() {
  const todayIso = day()
  const campus = createSampleProject('Campus showcase', new Date())
  return {
    campus: {
      isLiveSample: true,
      project: campus,
      colors: { Asha: '#1E46DB', Prashanth: '#0D9488', Dev: '#4F46E5' }
    },
    techfest: {
      isLiveSample: false,
      project: {
        id: 'prev-techfest',
        name: 'Techfest Bengaluru',
        members: [
          { id: 'an', name: 'Ananya Nair' },
          { id: 'kr', name: 'Karthik Rao' },
          { id: 'mi', name: 'Meera Iyer' }
        ],
        tasks: [
          { id: 'tf1', title: 'Lock main stage soundcheck', owner: 'an', status: 'Completed', due: shiftIstIso(todayIso, -1), description: 'Confirm wireless mic frequencies and backup XLR routing with the auditorium team.' },
          { id: 'tf2', title: 'Publish judging rubric PDF', owner: 'kr', status: 'Ongoing', due: todayIso, description: 'Upload the final scoring sheet and share the link with all six panel mentors.' },
          { id: 'tf3', title: 'Print QR badge sheets', owner: 'mi', status: 'Pending', due: shiftIstIso(todayIso, 1), description: 'Prepare lanyards for registered college teams arriving at the registration desk.' },
          { id: 'tf4', title: 'Confirm sponsor Wi-Fi line', owner: 'an', status: 'Completed', due: shiftIstIso(todayIso, -2), description: 'Verify dedicated VLAN credentials and upload speed near the demo booths.' }
        ]
      },
      colors: { 'Ananya Nair': '#B45309', 'Karthik Rao': '#0F766E', 'Meera Iyer': '#4338CA' }
    },
    robotics: {
      isLiveSample: false,
      project: {
        id: 'prev-robotics',
        name: 'Robotics Lab, Hyderabad',
        members: [
          { id: 'rk', name: 'Rohan Kulkarni' },
          { id: 'sr', name: 'Sneha Reddy' },
          { id: 'vd', name: 'Vikram Deshmukh' }
        ],
        tasks: [
          { id: 'rb1', title: 'Calibrate LiDAR offset', owner: 'rk', status: 'Completed', due: shiftIstIso(todayIso, -1), description: 'Align frame coordinates with the rover chassis center before autonomous trials.' },
          { id: 'rb2', title: 'Test autonomous arena loop', owner: 'sr', status: 'Ongoing', due: todayIso, description: 'Run three consecutive obstacle laps and record waypoint drift in the logbook.' },
          { id: 'rb3', title: 'Pack spare LiPo battery cells', owner: 'vd', status: 'Pending', due: shiftIstIso(todayIso, 1), description: 'Balance charge four reserve packs and label voltage readings on each pouch.' },
          { id: 'rb4', title: 'Log safety shutoff checklist', owner: 'rk', status: 'Pending', due: shiftIstIso(todayIso, 2), description: 'Document emergency kill-switch response time for the faculty inspection desk.' }
        ]
      },
      colors: { 'Rohan Kulkarni': '#1D4ED8', 'Sneha Reddy': '#047857', 'Vikram Deshmukh': '#6D28D9' }
    },
    placement: {
      isLiveSample: false,
      project: {
        id: 'prev-placement',
        name: 'AI Club, Pune',
        members: [
          { id: 'mi', name: 'Meera Iyer' },
          { id: 'vd', name: 'Vikram Deshmukh' },
          { id: 'an', name: 'Ananya Nair' }
        ],
        tasks: [
          { id: 'pl1', title: 'Upload workshop dataset zip', owner: 'mi', status: 'Completed', due: shiftIstIso(todayIso, -2), description: 'Mirror the cleaned CSV archive on the local lab drive for offline attendees.' },
          { id: 'pl2', title: 'Review Gemini prompt slides', owner: 'vd', status: 'Completed', due: shiftIstIso(todayIso, -1), description: 'Check structured output examples and remove placeholder screenshots before Friday.' },
          { id: 'pl3', title: 'Verify projector HDMI adapter', owner: 'an', status: 'Completed', due: todayIso, description: 'Test resolution scaling at 1280 by 720 inside Seminar Hall B.' },
          { id: 'pl4', title: 'Send lab room reminder', owner: 'mi', status: 'Pending', due: shiftIstIso(todayIso, 1), description: 'Share seating capacity and IST start time with registered second-year students.' }
        ]
      },
      colors: { 'Meera Iyer': '#4338CA', 'Vikram Deshmukh': '#6D28D9', 'Ananya Nair': '#B45309' }
    }
  }
}

function renderHomePreview() {
  const feed = $('hl-preview-feed')
  if (!feed) return
  const todayIso = day()
  const catalog = buildHomeProjects()
  const campusSum = summary(catalog.campus.project, todayIso)
  const sidePct = $('hl-side-pct')
  if (sidePct) sidePct.textContent = `${campusSum.percent}%`

  const entry = catalog[homeProjKey] || catalog.campus
  const proj = entry.project
  const s = summary(proj, todayIso)
  const ownerOf = id => proj.members.find(m => m.id === id)?.name || ''

  for (const btn of document.querySelectorAll('[data-hl-proj]')) {
    btn.setAttribute('aria-pressed', btn.dataset.hlProj === homeProjKey ? 'true' : 'false')
  }

  $('hl-preview-title').textContent = proj.name
  $('hl-preview-pct').textContent = `${s.percent}%`
  const prefix = entry.isLiveSample ? '' : 'Illustrative example: '
  const nextPhrase = s.next ? ` Next: ${s.next.title} (${ownerOf(s.next.owner)}).` : ' Every task is completed.'
  $('hl-preview-sub').textContent = `${prefix}${s.done} of ${s.total} tasks completed, ${s.ongoing} ongoing and ${s.pending} pending.${nextPhrase}`

  const activeTask = proj.tasks.find(t => t.id === homeTaskId) || s.next || proj.tasks[0]
  homeTaskId = activeTask?.id || null

  feed.replaceChildren()
  for (const t of proj.tasks) {
    const ownerName = ownerOf(t.owner)
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'hl-task-row'
    if (t.id === homeTaskId) row.setAttribute('aria-current', 'true')

    const av = make('span', initialsOf(ownerName), 'hl-av')
    av.style.background = entry.colors[ownerName] || '#1E46DB'
    const textWrap = make('div', '', 'hl-task-text')
    textWrap.append(make('span', t.title, 'hl-task-name'))
    const dLbl = dateLabel(t.due, todayIso)
    const dueStr = dLbl === 'Today' || dLbl === 'Tomorrow' || dLbl === 'Yesterday' ? `Due ${dLbl.toLowerCase()} (IST)` : `Due ${dLbl}`
    textWrap.append(make('span', `${ownerName}, ${dueStr}`, 'hl-task-meta'))
    const tag = make('span', t.status, 'hl-status-tag')
    tag.dataset.st = t.status

    row.append(av, textWrap, tag)
    row.onclick = () => {
      homeTaskId = t.id
      relayAudio.playTick(720)
      renderHomePreview()
    }
    feed.append(row)
  }

  if (activeTask) {
    const ownerName = ownerOf(activeTask.owner)
    const dLbl = dateLabel(activeTask.due, todayIso)
    const dueStr = dLbl === 'Today' || dLbl === 'Tomorrow' || dLbl === 'Yesterday' ? `Due ${dLbl.toLowerCase()} (IST)` : `Due ${dLbl} (IST)`
    $('hl-det-title').textContent = activeTask.title
    $('hl-det-note').textContent = activeTask.description || 'Assigned task tracked inside the shared project workspace.'
    $('hl-det-meta').textContent = `${ownerName}, ${dueStr}`
  }

  const rail = $('hl-det-rail')
  rail.replaceChildren()
  for (const t of proj.tasks) {
    const seg = document.createElement('span')
    seg.dataset.p = String(states.indexOf(t.status))
    rail.append(seg)
  }
  $('hl-det-ratio').textContent = `${s.done} of ${s.total} completed`
  $('hl-det-next').textContent = s.next ? `${s.next.title}, ${ownerOf(s.next.owner)}` : 'All tasks completed'
}

function navigateRoute(pathname, { replace = false, authMode = '' } = {}) {
  const query = new URLSearchParams(location.search)
  query.delete('mode')
  if (pathname === '/login' && authMode !== 'signin' && authMode) query.set('mode', authMode)
  const search = query.size ? '?' + query : ''
  const target = pathname + search
  if (location.pathname + location.search + location.hash !== target) {
    if (replace) history.replaceState(null, '', target)
    else history.pushState(null, '', target)
  }
}

function syncPublicHeader(page) {
  const header = $('public-header')
  header.hidden = page === 'board'
  header.dataset.page = page
  $('hl-nav-board').hidden = !currentUser || !board
  $('ai-launcher').hidden = page !== 'board'
}

function currentAuthMode() {
  const mode = new URLSearchParams(location.search).get('mode')
  return ['guest', 'register', 'join'].includes(mode) ? mode : 'signin'
}

function showHomeLanding(useCurtain = false, { pushRoute = true, replaceRoute = false } = {}) {
  if (pushRoute) navigateRoute('/', { replace: replaceRoute })
  const reveal = () => {
    closeAllDrawers(false, true)
    $('auth-vault').hidden = true
    $('workspace-shell').hidden = true
    $('home-landing').hidden = false
    syncPublicHeader('home')
    renderHomePreview()
    if ($('launch-status').hidden) staggerText($('hl-hero-h1'), { mode: 'words', duration: 0.42, stagger: 0.024 })
    const anchor = location.hash && $(location.hash.slice(1))
    if (anchor) anchor.scrollIntoView()
    else scrollToY(0, true)
    requestAnimationFrame(() => refreshScrollReveals())
  }
  if (useCurtain) runVaultTransition(reveal)
  else reveal()
}

function openAuthVault(mode = 'signin', { pushRoute = true, replaceRoute = false, useCurtain = true } = {}) {
  if (hostedDemo && !googleClientId) mode = 'guest'
  else if (hostedDemo && !['signin', 'guest'].includes(mode)) mode = 'signin'
  if (mode !== 'guest') guestShouldAddTask = false
  if (pushRoute) navigateRoute('/login', { replace: replaceRoute, authMode: mode })
  const reveal = () => {
    closeAllDrawers(false, true)
    $('home-landing').hidden = true
    $('workspace-shell').hidden = true
    $('auth-vault').hidden = false
    syncPublicHeader('login')
    renderAuthVault()
    setAuthMode(mode)
    initGoogleSignIn()
    scrollToY(0, true)
    $('vault-panel-title').focus({ preventScroll: true })
    requestAnimationFrame(() => refreshScrollReveals())
  }
  if (useCurtain && $('auth-vault').hidden) runVaultTransition(reveal)
  else reveal()
}

function openBoardView(useCurtain = true, openAddAfter = false, { pushRoute = true, replaceRoute = false } = {}) {
  if (!currentUser || !board) return
  if (pushRoute) navigateRoute('/board', { replace: replaceRoute })
  const reveal = () => {
    $('home-landing').hidden = true
    $('auth-vault').hidden = true
    $('workspace-shell').hidden = false
    syncPublicHeader('board')
    scrollToY(0, true)
    heroGlobe?.setView('india')
    updateCameraPresetButtons('india')
    syncUserChrome()
    renderWorkspace()
    if ($('launch-status').hidden) animateEntrance('.hero-stage')
    staggerText($('telemetry-heading'), { mode: 'words', duration: 0.52, stagger: 0.04, delay: 0.12 })
    requestAnimationFrame(() => {
      syncAllGliders(true)
      refreshScrollReveals()
    })
    if (openAddAfter && current()) {
      openModal('add', $('add'))
    }
  }
  if (useCurtain) runVaultTransition(reveal)
  else reveal()
}

function wireHomeEvents() {
  for (const btn of document.querySelectorAll('[data-hl-proj]')) {
    btn.onclick = () => {
      homeProjKey = btn.dataset.hlProj
      homeTaskId = null
      relayAudio.playTick(680)
      renderHomePreview()
    }
  }
  for (const btn of document.querySelectorAll('[data-enter-guest]')) {
    btn.onclick = ev => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
      ev.preventDefault()
      guestShouldAddTask = btn.dataset.enterGuest === 'true'
      openAuthVault('guest')
    }
  }
  for (const btn of document.querySelectorAll('[data-open-auth]')) {
    btn.onclick = ev => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
      ev.preventDefault()
      openAuthVault(btn.dataset.openAuth || 'signin')
    }
  }
  const navBoard = $('hl-nav-board')
  if (navBoard) {
    navBoard.onclick = ev => {
      ev.preventDefault()
      if (currentUser && board) openBoardView(true, false)
      else openAuthVault('signin')
    }
  }
  $('hl-top-brand').onclick = ev => {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
    ev.preventDefault()
    showHomeLanding(!$('auth-vault').hidden)
  }
  const wsHome = $('ws-home-link')
  if (wsHome) {
    wsHome.onclick = ev => {
      ev.preventDefault()
      showHomeLanding(true)
    }
  }
  const mmHome = $('mm-home')
  if (mmHome) {
    mmHome.onclick = ev => {
      ev.preventDefault()
      $('mobile-menu').hidden = true
      $('mobile-menu-btn').setAttribute('aria-expanded', 'false')
      showHomeLanding(true)
    }
  }
}

// Auth Vault
function renderAuthVault() {
  vaultGlobe?.setView('india')
  $('vault-guest-note').textContent = hostedDemo
    ? 'Hosted workspace sessions are temporary. Try the sample board as a guest.'
    : currentUser?.isGuest
      ? 'Return to your private sample board.'
      : currentUser
        ? 'Switch from your signed-in account to a private sample board.'
        : 'Explore a private sample board without an account.'
  requestAnimationFrame(() => syncAllGliders(true))
}

function resetAuthForms() {
  for (const id of ['panel-signin', 'panel-register', 'panel-join', 'prof-pwd-form']) {
    const f = $(id)
    if (f) f.reset()
  }
  for (const btn of document.querySelectorAll('.pwd-toggle')) {
    const inp = btn.previousElementSibling
    if (inp && inp.tagName === 'INPUT') inp.type = 'password'
    btn.textContent = 'Show'
    btn.setAttribute('aria-label', 'Show password')
  }
  updatePasswordStrength('')
  showAuthError('')
}

function setAuthMode(mode) {
  const headings = {
    signin: hostedDemo
      ? ['Welcome to Relay', 'Continue with Google or open a temporary guest workspace.']
      : ['Sign in to Relay', 'Open your team workspace and keep every deliverable moving.'],
    register: ['Create your account', 'Start a shared workspace for your student squad.'],
    join: ['Join your team', 'Enter the eight-character invite code shared by your teammate.'],
    guest: ['Explore as a guest', 'Try the Campus showcase sample before creating an account.']
  }
  const [title, description] = headings[mode] || headings.signin
  $('auth-vault').dataset.entry = mode
  $('vault-panel-title').textContent = title
  $('vault-panel-description').textContent = description
  showAuthError('')
  $('auth-tabs').hidden = mode === 'guest' || hostedDemo
  for (const btn of document.querySelectorAll('#auth-tabs button[data-auth-tab]')) {
    const selected = btn.dataset.authTab === mode
    btn.setAttribute('aria-selected', String(selected))
    btn.tabIndex = selected ? 0 : -1
  }
  for (const form of $('auth-vault').querySelectorAll('.auth-form')) {
    form.hidden = hostedDemo || form.id !== 'panel-' + mode
  }
  const showGoogle = Boolean(googleClientId && ['signin', 'register'].includes(mode))
  $('google-signin-wrap').hidden = !showGoogle
  const divider = $('google-divider')
  if (divider) divider.hidden = hostedDemo
  const switchBtn = $('vault-switch-signin')
  if (switchBtn) {
    const canSignIn = !hostedDemo || Boolean(googleClientId)
    switchBtn.hidden = mode !== 'guest' || !canSignIn
    switchBtn.textContent = hostedDemo && googleClientId ? 'Continue with Google instead' : 'Sign in with an account'
  }
  renderGoogleSignInButton()
  requestAnimationFrame(() => syncGlider($('auth-tabs'), 'button[aria-selected="true"]', true))
}

function updatePasswordStrength(value) {
  const wrap = $('pwd-strength')
  let score = 0
  if (value.length >= 8) score++
  if (value.length >= 12) score++
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++
  if (/[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value)) score++
  wrap.dataset.level = String(score)
  const labels = ['Enter at least 8 characters', 'Weak password', 'Fair password', 'Good password', 'Strong password']
  wrap.querySelector('.strength-text').textContent = value.length === 0 ? labels[0] : labels[Math.max(1, score)]
}

function showAuthError(message) {
  const el = $('auth-error')
  el.textContent = message
  el.hidden = !message
}

async function enterDemo(openAddAfter = false) {
  showAuthError('')
  const button = $('enter-demo')
  button.disabled = true
  try {
    const res = await api('auth/guest', { switchAccount: Boolean(currentUser && !currentUser.isGuest) })
    relayAudio.playUnlock()
    homeStage?.pulse()
    await completeSignIn(res.user, openAddAfter, true)
  } catch (err) {
    showAuthError(err.message)
  } finally {
    button.disabled = false
  }
}

async function completeSignIn(user, openAddAfter = false, useCurtain = false, { initialPath = '/board', replaceRoute = false } = {}) {
  disconnectSse()
  resetAuthForms()
  studio.reset()
  currentUser = user
  board = null
  projectId = null
  selectedId = null
  pendingRefresh = false
  presenceByProject.clear()
  networkClients = []
  clearDraft()
  notice('')

  const incoming = await api('board')
  board = incoming
  const preferred = board.projects[0]?.id || null
  projectId = preferred
  const initPct = current() ? summary(current(), board.today).percent : 0
  displayedPercent = initPct
  targetPercent = initPct
  percentProxy.v = initPct
  $('percent').textContent = `${initPct}%`

  if (initialPath === '/') {
    showHomeLanding(false, { pushRoute: false })
  } else if (initialPath === '/login' || initialPath === '/auth') {
    openAuthVault(currentAuthMode(), { pushRoute: false, useCurtain: false })
  } else {
    openBoardView(useCurtain, openAddAfter, { pushRoute: true, replaceRoute })
  }

  connectSse()
  refreshNetwork()
  refreshAdminSystems()
}

function renderGoogleSignInButton() {
  const target = $('google-signin-btn')
  if (!googleSignInObserver || !googleNonceReady || $('google-signin-wrap').hidden || $('auth-vault').hidden) return
  if (!window.google?.accounts?.id) return
  const rawWidth = Math.floor(target.clientWidth)
  if (!rawWidth) return
  const width = Math.max(220, Math.min(400, rawWidth))
  const theme = isDarkTheme() ? 'filled_black' : 'outline'
  const text = $('auth-vault').dataset.entry === 'register' ? 'signup_with' : 'continue_with'
  if (width === googleButtonWidth && theme === googleButtonTheme && text === googleButtonText) return
  googleButtonWidth = width
  googleButtonTheme = theme
  googleButtonText = text
  target.replaceChildren()
  window.google.accounts.id.renderButton(target, {
    theme,
    size: 'large',
    width,
    text,
    shape: 'pill',
    logo_alignment: 'left'
  })
}

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.id) return Promise.resolve()
  const existing = document.getElementById('gis-script')
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('load')), { once: true })
    })
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.id = 'gis-script'
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('load'))
    document.head.append(script)
  })
}

async function initGoogleSignIn() {
  if (!googleClientId || $('google-signin-wrap').hidden) return
  if (googleNonceReady && window.google?.accounts?.id) {
    renderGoogleSignInButton()
    return
  }
  if (googleInitPromise) return googleInitPromise
  const status = $('google-signin-status')
  const showGoogleError = msg => {
    status.textContent = msg || 'Google Sign-In could not load. Sign in with email or continue as a guest.'
    status.hidden = false
  }
  googleInitPromise = (async () => {
    try {
      const [, nonceRes] = await Promise.all([loadGoogleIdentityScript(), api('auth/google/nonce')])
      if (!window.google?.accounts?.id || !nonceRes?.nonce) {
        showGoogleError()
        return
      }
      status.hidden = true
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        nonce: nonceRes.nonce,
        ux_mode: 'popup',
        callback: async resp => {
          showAuthError('')
          googleNonceReady = false
          googleButtonWidth = 0
          try {
            const res = await api('auth/google', { idToken: resp.credential })
            relayAudio.playUnlock()
            await completeSignIn(res.user, false, true)
          } catch (err) {
            showAuthError(err.message)
            initGoogleSignIn()
          }
        }
      })
      googleNonceReady = true
      googleButtonWidth = 0
      if (!googleSignInObserver) {
        googleSignInObserver = new ResizeObserver(renderGoogleSignInButton)
        googleSignInObserver.observe($('google-signin-btn'))
      }
      renderGoogleSignInButton()
    } catch {
      showGoogleError()
    } finally {
      googleInitPromise = null
    }
  })()
  return googleInitPromise
}

function wireAuthEvents() {
  const authTabs = [...$('auth-tabs').querySelectorAll('[data-auth-tab]')]
  for (const btn of authTabs) {
    btn.onclick = () => {
      relayAudio.playTick(680)
      navigateRoute('/login', { replace: true, authMode: btn.dataset.authTab })
      setAuthMode(btn.dataset.authTab)
      initGoogleSignIn()
    }
    btn.onkeydown = ev => {
      const index = authTabs.indexOf(btn)
      const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[ev.key]
      if (next === undefined) return
      ev.preventDefault()
      authTabs[next].click()
      authTabs[next].focus()
    }
  }
  for (const btn of document.querySelectorAll('.pwd-toggle')) {
    btn.onclick = () => {
      const input = btn.previousElementSibling
      const showing = input.type === 'text'
      input.type = showing ? 'password' : 'text'
      btn.textContent = showing ? 'Show' : 'Hide'
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password')
    }
  }
  for (const input of document.querySelectorAll('.auth-form input')) {
    input.addEventListener('input', () => {
      if (input.type !== 'checkbox') {
        keystrokeCounter++
        relayAudio.playTick(640 + (keystrokeCounter % 5) * 40)
      }
    })
  }
  $('reg-password').addEventListener('input', ev => updatePasswordStrength(ev.target.value))
  $('enter-demo').onclick = () => enterDemo(guestShouldAddTask)
  const switchSignin = $('vault-switch-signin')
  if (switchSignin) {
    switchSignin.onclick = () => openAuthVault('signin', { replaceRoute: true, useCurtain: false })
  }

  $('panel-signin').onsubmit = async ev => {
    ev.preventDefault()
    showAuthError('')
    const data = Object.fromEntries(new FormData(ev.target))
    const submit = ev.target.querySelector('button[type="submit"]')
    submit.disabled = true
    try {
      const res = await api('auth/login', data)
      relayAudio.playUnlock()
      await completeSignIn(res.user, false, true)
    } catch (err) {
      showAuthError(err.message)
    } finally {
      submit.disabled = false
    }
  }

  $('panel-register').onsubmit = async ev => {
    ev.preventDefault()
    showAuthError('')
    const fd = new FormData(ev.target)
    const payload = {
      name: fd.get('name'),
      email: fd.get('email'),
      password: fd.get('password'),
      includeSample: fd.get('includeSample') === 'on'
    }
    const submit = ev.target.querySelector('button[type="submit"]')
    submit.disabled = true
    try {
      const res = await api('auth/register', payload)
      relayAudio.playUnlock()
      await completeSignIn(res.user, false, true)
    } catch (err) {
      showAuthError(err.message)
    } finally {
      submit.disabled = false
    }
  }

  $('panel-join').onsubmit = async ev => {
    ev.preventDefault()
    showAuthError('')
    const fd = new FormData(ev.target)
    const payload = {
      inviteCode: fd.get('inviteCode'),
      name: fd.get('name'),
      email: fd.get('email'),
      password: fd.get('password'),
      includeSample: false
    }
    const submit = ev.target.querySelector('button[type="submit"]')
    submit.disabled = true
    try {
      const res = await api('auth/register', payload)
      relayAudio.playUnlock()
      await completeSignIn(res.user, false, true)
    } catch (err) {
      showAuthError(err.message)
    } finally {
      submit.disabled = false
    }
  }
}

// SSE Live Sync & Presence
function disconnectSse() {
  clearTimeout(sseRetryTimer)
  sseRetryTimer = null
  if (sse) {
    sse.close()
    sse = null
  }
}

function connectSse() {
  disconnectSse()
  if (!currentUser || hostedDemo) return
  try {
    const qs = new URLSearchParams({
      clientId,
      rev: String(board?.revision ?? 0),
      build: build || '',
      project: projectId || ''
    })
    sse = new EventSource('/api/events?' + qs.toString())
    sse.addEventListener('sync', ev => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.reloadRecommended) {
          notice('A newer build is ready on the server. Reload this tab to update.')
        }
        if (board && typeof msg.revision === 'number' && msg.revision > board.revision) {
          if (writing || openDrawerId === 'task-drawer') pendingRefresh = true
          else refreshBoard()
        } else if (msg.summary === 'Admin sync broadcast') {
          sendHeartbeat()
          refreshAdminSystems()
        }
      } catch {}
    })
    sse.addEventListener('presence', ev => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.projectId) {
          presenceByProject.set(msg.projectId, msg)
          syncPresenceReadout()
          refreshNetwork()
          refreshAdminSystems()
        }
      } catch {}
    })
    sse.onerror = () => {
      disconnectSse()
      if (currentUser) {
        sseRetryTimer = setTimeout(connectSse, 3000)
      }
    }
  } catch {}
}

function sendHeartbeat() {
  if (!currentUser || !board) return
  api('client/heartbeat', {
    clientId,
    revision: board.revision,
    build: build || '',
    projectId: projectId || ''
  }).catch(() => {})
}

async function refreshNetwork() {
  if (!currentUser) return
  try {
    const qs = projectId ? '?projectId=' + encodeURIComponent(projectId) : ''
    const data = await api('network' + qs)
    networkClients = data.clients || []
    const badge = $('globe-rev-badge')
    if (badge) badge.textContent = `rev ${data.revision} / ${networkClients.length} live`
    const p = current()
    globe?.setData({
      revision: data.revision,
      clients: networkClients,
      members: p ? memberMetrics(p, board?.today || day()) : []
    })
  } catch {}
}

async function refreshAdminSystems() {
  const locked = $('admin-locked-note')
  const wrap = $('admin-systems-wrap')
  const syncAll = $('admin-sync-all-btn')
  const stamp = $('admin-server-stamp')
  const list = $('admin-systems-list')
  if (!locked || !wrap) return
  if (!currentUser || !currentUser.isAdmin) {
    locked.hidden = false
    wrap.hidden = true
    if (syncAll) syncAll.hidden = true
    if (stamp) stamp.textContent = ''
    return
  }
  locked.hidden = true
  try {
    const data = await api('admin/systems')
    wrap.hidden = false
    if (syncAll) syncAll.hidden = false
    if (stamp) stamp.textContent = `Server rev ${data.server.revision} / ${data.server.activeClients} connected / ${data.server.nodeVersion}`
    list.replaceChildren()
    for (const c of data.clients || []) {
      const row = make('div', '', 'sys-row')
      const who = make('div', '', 'sys-user')
      who.append(make('strong', `${c.userName}${c.id === clientId ? ' (this tab)' : ''}${c.isAdmin ? ' [admin]' : ''}`))
      who.append(make('span', c.device, 'mono-muted'))
      const proj = make('span', c.projectName || 'No active project', 'mono-muted')
      const rev = make('span', c.revisionLag > 0 ? `rev ${c.clientRevision} (-${c.revisionLag})` : `rev ${c.clientRevision}`, 'mono-text')
      const statusLbl = c.status === 'up-to-date' ? 'Up to date' : c.status === 'stale-build' ? 'Reload needed' : `Behind (${c.revisionLag})`
      const pill = make('span', statusLbl, 'sys-pill')
      pill.dataset.status = c.status
      const seen = make('span', timeStampLabel(c.lastSeen), 'mono-muted')
      const btn = make('button', c.status === 'up-to-date' ? 'Ping' : 'Push sync', 'ghost-btn tiny-btn')
      btn.type = 'button'
      btn.onclick = async () => {
        btn.disabled = true
        try {
          await api('admin/systems/sync', { clientId: c.id, reload: c.status === 'stale-build' })
          notice(`Sent sync signal to ${c.userName}.`)
          setTimeout(refreshAdminSystems, 500)
        } catch (err) {
          notice(err.message, 'error')
        } finally {
          btn.disabled = false
        }
      }
      row.append(who, proj, rev, pill, seen, btn)
      list.append(row)
    }
    if (!(data.clients || []).length) {
      list.append(make('p', 'No live client streams are connected yet.', 'empty-line'))
    }
  } catch (err) {
    wrap.hidden = true
    locked.hidden = false
    locked.textContent = err.message
  }
}

function syncPresenceReadout() {
  const el = $('presence-readout')
  const info = projectId ? presenceByProject.get(projectId) : null
  const tabs = info?.tabCount ?? 1
  el.textContent = `${tabs} ${tabs === 1 ? 'tab' : 'tabs'} connected`
  const conns = info?.connections?.length ? info.connections : currentUser ? [{ userId: currentUser.id, name: currentUser.name, color: currentUser.color }] : []
  if (conns.length) {
    el.title = 'Connected: ' + conns.map(c => c.name).join(', ')
  }
  const p = current()
  const activeTask = p?.tasks?.find(t => t.id === selectedId) || null
  cursorText?.update({ connections: conns, tabCount: tabs, activeTaskTitle: activeTask?.title || '', sample: currentUser?.isGuest })
}

async function refreshBoard() {
  if (!currentUser) return
  if (writing || openDrawerId === 'task-drawer') {
    pendingRefresh = true
    return
  }
  try {
    const incoming = await api('board')
    if (writing || openDrawerId === 'task-drawer') {
      pendingRefresh = true
      return
    }
    pendingRefresh = false
    if (applyBoard(incoming)) {
      clearDraft()
      renderWorkspace()
      sendHeartbeat()
    }
  } catch (err) {
    if (err.status === 401) handleSignedOut()
  }
}

async function checkHealth() {
  try {
    const health = await api('health')
    if (build && build !== health.build) {
      location.reload()
      return
    }
    build = health.build
    geminiConfigured = Boolean(health.gemini)
    geminiModel = health.geminiModel || DEFAULT_AI_MODEL
    syncAiModeLabels()
    if (currentUser && board && (health.today !== board.today || (!sse && health.revision !== board.revision))) {
      await refreshBoard()
    }
  } catch {
    if (currentUser) notice('Cannot reach the local server. Keep the server window open.', 'error')
  }
}

function syncAiModeLabels() {
  $('ai-mode').textContent = geminiConfigured ? `Gemini configured (${geminiModel})` : 'Local draft mode'
  studio.syncSettingsAccess(currentUser, geminiConfigured, geminiModel)
}

function syncUserChrome() {
  if (!currentUser) return
  const chip = $('avatar-chip')
  chip.textContent = initialsOf(currentUser.name)
  chip.style.background = currentUser.color || '#2563EB'
  $('avatar-name').textContent = currentUser.isGuest ? 'Guest' : currentUser.name
  syncAiModeLabels()
}

function handleSignedOut() {
  disconnectSse()
  closeAllDrawers(false, true)
  if ($('modal').open) $('modal').close()
  if ($('cmd-palette').open) $('cmd-palette').close()
  resetAuthForms()
  studio.reset()
  googleNonceReady = false
  googleButtonWidth = 0
  currentUser = null
  board = null
  projectId = null
  selectedId = null
  pendingRefresh = false
  networkClients = []
  displayedPercent = 0
  targetPercent = 0
  percentProxy.v = 0
  notice('')
  showHomeLanding(false, { pushRoute: true, replaceRoute: false })
}

// Drafts
function syncPrepareButton() {
  const p = current()
  const hasNext = Boolean(p && summary(p, board?.today).next)
  $('prepare').disabled = !hasNext || preparingHandoff
}

function clearDraft() {
  requestSeq++
  preparingHandoff = false
  lastDraftText = ''
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  const box = $('draft-box')
  if (box) box.hidden = true
  if ($('draft-mode')) $('draft-mode').textContent = ''
  if ($('draft-reason')) $('draft-reason').textContent = ''
  if ($('draft-facts')) {
    $('draft-facts').textContent = ''
    $('draft-facts').hidden = true
  }
  if ($('draft-text')) $('draft-text').textContent = ''
  if ($('draft-payload-wrap')) $('draft-payload-wrap').hidden = true
  if ($('copy-draft')) {
    $('copy-draft').hidden = true
    $('copy-draft').textContent = 'Copy draft'
  }
  if ($('read-draft')) $('read-draft').hidden = true
  if (board) syncPrepareButton()
}

async function requestHandoff(targetTaskId = null) {
  const p = current()
  if (!p) return
  const seq = ++requestSeq
  preparingHandoff = true
  const frozenRevision = board.revision
  const frozenProjectId = p.id
  syncPrepareButton()
  const box = $('draft-box')
  box.hidden = false
  $('draft-mode').textContent = 'Preparing handoff'
  $('draft-reason').textContent = ''
  $('draft-facts').hidden = true
  $('copy-draft').hidden = true
  $('read-draft').hidden = true
  $('draft-payload-wrap').hidden = true
  $('draft-text').textContent = 'Drafting a short coordination question for the assigned teammate.'
  lastDraftText = ''

  try {
    const res = await api('handoff', {
      projectId: frozenProjectId,
      revision: frozenRevision,
      taskId: targetTaskId,
      tone: handoffTone,
      model: studio.selectedModel()
    })
    if (seq !== requestSeq || res.revision !== board?.revision || frozenProjectId !== projectId) return
    lastDraftText = res.text || ''
    $('draft-mode').textContent = res.mode === 'Gemini draft' ? `Drafted by Gemini (${res.model})` : 'Local draft'
    $('draft-reason').textContent = res.reason || 'Review wording before sharing with your teammate.'
    if (res.facts) {
      $('draft-facts').hidden = false
      $('draft-facts').textContent = `For ${res.facts.title}, assigned to ${res.facts.owner}, ${res.facts.status}, due ${res.facts.deadline}.`
    }
    $('draft-text').textContent = lastDraftText
    $('copy-draft').hidden = !lastDraftText
    $('copy-draft').textContent = 'Copy draft'
    $('read-draft').hidden = !lastDraftText || !('speechSynthesis' in window)
    if (res.sentPayload) {
      $('draft-payload-wrap').hidden = false
      $('draft-payload').textContent = JSON.stringify(res.sentPayload, null, 2)
      studio.showLastPayload(res.sentPayload)
    }
    box.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'nearest' })
  } catch (err) {
    if (seq !== requestSeq) return
    if (err.status === 409 && err.board && applyBoard(err.board)) {
      renderWorkspace()
    }
    $('draft-mode').textContent = 'Draft unavailable'
    $('draft-reason').textContent = ''
    $('draft-text').textContent = err.message
  } finally {
    if (seq === requestSeq) {
      preparingHandoff = false
      syncPrepareButton()
    }
  }
}

// Filtering & Sorting
function hasFilters() {
  return Boolean(ownerFilter || statusFilter || priorityFilter || searchQuery.trim())
}

function getFilteredSortedTasks(project) {
  const q = searchQuery.trim().toLowerCase()
  const ownerOf = id => project.members.find(m => m.id === id)?.name || ''
  const filtered = project.tasks.filter(t => {
    if (ownerFilter && t.owner !== ownerFilter) return false
    if (statusFilter === 'open' && t.status === 'Completed') return false
    if (statusFilter && statusFilter !== 'open' && t.status !== statusFilter) return false
    if (priorityFilter && (t.priority || 'Normal') !== priorityFilter) return false
    if (q) {
      const hay = `${t.title} ${t.description || ''} ${ownerOf(t.owner)}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
  if (sortMode === 'due') return filtered.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
  if (sortMode === 'priority') return filtered.sort((a, b) => (PRIO_RANK[a.priority || 'Normal'] ?? 1) - (PRIO_RANK[b.priority || 'Normal'] ?? 1))
  if (sortMode === 'owner') return filtered.sort((a, b) => ownerOf(a.owner).localeCompare(ownerOf(b.owner)))
  if (sortMode === 'status') return filtered.sort((a, b) => states.indexOf(a.status) - states.indexOf(b.status))
  return filtered
}

function clearAllFilters() {
  ownerFilter = ''
  statusFilter = ''
  priorityFilter = ''
  searchQuery = ''
  $('search-input').value = ''
  renderWorkspace()
}

// Main Workspace Render
function animatePercent(target) {
  const el = $('percent')
  const gsapMod = gsap
  if (target === targetPercent && (percentTween?.isActive() || displayedPercent === target)) return
  targetPercent = target
  if (percentTween) {
    percentTween.kill()
    percentTween = null
  }
  if (gsapMod && !reducedMotion() && Math.round(percentProxy.v) !== target) {
    percentTween = gsapMod.gsap.to(percentProxy, {
      v: target,
      duration: 0.36,
      ease: 'power3.out',
      onUpdate: () => {
        displayedPercent = Math.round(percentProxy.v)
        el.textContent = `${displayedPercent}%`
      },
      onComplete: () => {
        percentProxy.v = target
        displayedPercent = target
        el.textContent = `${target}%`
        percentTween = null
      }
    })
  } else {
    percentProxy.v = target
    displayedPercent = target
    el.textContent = `${target}%`
  }
}

function findSampleProject() {
  return board?.projects?.find(p => p.name.toLowerCase() === 'campus showcase') || null
}

function renderInspector(project, todayIso) {
  const task = selectedId ? project.tasks.find(t => t.id === selectedId) : null
  const actions = $('insp-actions')
  if (!task) {
    $('insp-title').textContent = 'No task selected yet'
    $('insp-meta').textContent = 'Select any mechanical key or task row to inspect details.'
    actions.hidden = true
    return
  }
  const owner = project.members.find(m => m.id === task.owner)?.name || 'Unknown'
  const dueStr =
    task.status !== 'Completed' && task.due === todayIso
      ? 'Due today'
      : task.status !== 'Completed' && task.due < todayIso
        ? `${dateLabel(task.due, todayIso)}, Overdue`
        : dateLabel(task.due, todayIso)
  $('insp-title').textContent = task.title
  $('insp-meta').textContent = `${owner}, ${task.priority || 'Normal'}, ${dueStr}`
  actions.hidden = false
  const sel = $('insp-status')
  setOptions(sel, states.map(s => [s, s]), task.status)
  sel.onchange = () => quickStatusChange(task, sel.value)
  $('insp-open').onclick = () => openTaskDrawer(task.id, $('insp-open'))
}

function renderBoardView(project, tasks, todayIso) {
  const flipState = captureBoardFlip()
  const ownerOf = id => project.members.find(m => m.id === id)?.name || 'Unknown'
  for (const st of states) {
    const col = $('col-' + st)
    col.replaceChildren()
    const items = tasks.filter(t => t.status === st)
    $('count-' + st).textContent = String(items.length)
    for (const item of items) {
      const card = make('article', '', 'task-card')
      card.id = 'card-' + item.id
      card.draggable = true
      card.dataset.id = item.id
      card.setAttribute('data-spotlight', '')
      card.setAttribute('data-cursor', 'OPEN')
      if (item.id === selectedId) card.dataset.selected = 'true'
      card.addEventListener('pointerenter', () => heroGlobe?.pulseTask(item.id))

      card.addEventListener('dragstart', ev => {
        ev.dataTransfer.setData('text/plain', item.id)
        ev.dataTransfer.effectAllowed = 'move'
        card.classList.add('is-dragging')
      })
      card.addEventListener('dragend', () => {
        card.classList.remove('is-dragging')
        for (const c of document.querySelectorAll('.board-col.is-drag-over')) c.classList.remove('is-drag-over')
      })

      const top = make('div', '', 'card-top')
      const prio = make('span', item.priority || 'Normal', 'priority-tag')
      prio.dataset.priority = item.priority || 'Normal'
      const due = make('time', dateLabel(item.due, todayIso), 'card-due')
      due.dateTime = item.due
      if (item.status !== 'Completed' && item.due < todayIso) {
        due.classList.add('is-late')
        due.textContent += ', Overdue'
      } else if (item.status !== 'Completed' && item.due === todayIso) {
        due.classList.add('is-today')
        due.textContent = 'Due today'
      }
      top.append(prio, due)

      const titleBtn = make('button', item.title, 'card-title')
      titleBtn.type = 'button'
      titleBtn.onclick = () => {
        selectedId = item.id
        openTaskDrawer(item.id, titleBtn)
      }

      const foot = make('div', '', 'card-foot')
      const meta = make('div', '', 'card-meta')
      const ownerName = ownerOf(item.owner)
      const ownerWrap = make('span', '', 'card-owner')
      ownerWrap.append(make('span', initialsOf(ownerName), 'card-owner-chip'), make('span', ownerName))
      meta.append(ownerWrap)
      const subCount = (item.subtasks || []).length
      if (subCount) {
        const subDone = item.subtasks.filter(s => s.done).length
        meta.append(make('span', `${subDone}/${subCount}`, 'card-stat'))
      }
      const cmtCount = (item.comments || []).length
      if (cmtCount) {
        meta.append(make('span', `${cmtCount} note${cmtCount === 1 ? '' : 's'}`, 'card-stat'))
      }

      const sel = make('select', '', 'card-status')
      sel.setAttribute('aria-label', `Status for ${item.title}`)
      setOptions(sel, states.map(s => [s, s]), item.status)
      sel.onchange = () => quickStatusChange(item, sel.value)

      foot.append(meta, sel)
      card.append(top, titleBtn, foot)
      col.append(card)
    }
    if (!items.length) {
      col.append(make('p', `No ${st.toLowerCase()} tasks in this column.`, 'col-empty'))
    }
  }
  playBoardFlip(flipState)
}

function renderListView(project, tasks, todayIso) {
  const list = $('list')
  list.replaceChildren()
  const ownerOf = id => project.members.find(m => m.id === id)?.name || 'Unknown'
  for (const item of tasks) {
    const row = make('div', '', 'list-row list-item')
    row.id = 'row-' + item.id
    if (item.id === selectedId) row.dataset.selected = 'true'

    const titleBtn = make('button', item.title, 'row-title')
    titleBtn.type = 'button'
    titleBtn.onclick = () => {
      selectedId = item.id
      openTaskDrawer(item.id, titleBtn)
    }

    const owner = make('span', ownerOf(item.owner), 'row-owner')
    const prio = make('span', item.priority || 'Normal', 'priority-tag')
    prio.dataset.priority = item.priority || 'Normal'
    const due = make('time', dateLabel(item.due, todayIso), 'row-due')
    due.dateTime = item.due
    if (item.status !== 'Completed' && item.due < todayIso) {
      due.classList.add('is-late')
      due.textContent += ', Overdue'
    } else if (item.status !== 'Completed' && item.due === todayIso) {
      due.classList.add('is-today')
      due.textContent = 'Due today'
    }
    const sel = make('select', '', 'row-status')
    sel.setAttribute('aria-label', `Status for ${item.title}`)
    setOptions(sel, states.map(s => [s, s]), item.status)
    sel.onchange = () => quickStatusChange(item, sel.value)

    const openBtn = make('button', 'Edit', 'ghost-btn row-edit')
    openBtn.type = 'button'
    openBtn.setAttribute('aria-label', `Edit ${item.title}`)
    openBtn.onclick = () => {
      selectedId = item.id
      openTaskDrawer(item.id, openBtn)
    }

    row.append(titleBtn, owner, prio, due, sel, openBtn)
    list.append(row)
  }
  if (!tasks.length) {
    list.append(make('p', hasFilters() ? 'No tasks match your active filters. Select Clear filters to view all tasks.' : 'No tasks are in this project yet. Select Add task above to create one.', 'empty-line'))
  }
}

function renderTimelineView(project, tasks, todayIso) {
  const grid = $('timeline-grid')
  grid.replaceChildren()
  const baseMs = Date.parse(todayIso + 'T12:00:00Z')
  const ownerOf = id => project.members.find(m => m.id === id)?.name || 'Unknown'

  // Overdue bucket
  const overdueTasks = tasks.filter(t => t.status !== 'Completed' && t.due < todayIso)
  const makeCol = (heading, sub, items, cls = '') => {
    const col = make('div', '', `tl-col ${cls}`.trim())
    const h = make('div', '', 'tl-col-head')
    h.append(make('strong', heading), make('span', sub, 'mono-muted'))
    col.append(h)
    const body = make('div', '', 'tl-col-body')
    for (const t of items) {
      const btn = make('button', '', 'tl-item')
      btn.type = 'button'
      btn.dataset.status = t.status
      btn.append(make('span', t.title, 'tl-item-title'), make('span', `${ownerOf(t.owner)}, ${t.status}`, 'tl-item-meta'))
      btn.onclick = () => openTaskDrawer(t.id, btn)
      body.append(btn)
    }
    if (!items.length) body.append(make('span', 'No due items', 'tl-empty'))
    col.append(body)
    return col
  }

  grid.append(makeCol('Overdue', `${overdueTasks.length} open`, overdueTasks, overdueTasks.length ? 'is-overdue' : ''))

  for (let i = -1; i < 6; i++) {
    const offset = timelineOffsetDays + i
    const d = new Date(baseMs + offset * 86400000)
    const iso = d.toISOString().slice(0, 10)
    const weekday = d.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short' })
    const num = d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
    const items = tasks.filter(t => t.due === iso)
    const isToday = iso === todayIso
    grid.append(makeCol(isToday ? 'Today' : weekday, num, items, isToday ? 'is-today' : ''))
  }
  const startIso = new Date(baseMs + (timelineOffsetDays - 1) * 86400000).toISOString().slice(0, 10)
  const endIso = new Date(baseMs + (timelineOffsetDays + 5) * 86400000).toISOString().slice(0, 10)
  $('timeline-note').textContent = `Showing ${startIso} to ${endIso} in Asia/Kolkata calendar dates.`
}

function renderTeamView(project, todayIso) {
  const wrap = $('team-workload')
  wrap.replaceChildren()
  const rows = memberMetrics(project, todayIso)
  const maxTotal = Math.max(1, ...rows.map(r => r.total))
  for (const m of rows) {
    const item = make('div', '', 'workload-row')
    const head = make('div', '', 'workload-head')
    const nameBtn = make('button', m.name + (m.userId ? '' : ' (roster)'), 'workload-name')
    nameBtn.type = 'button'
    nameBtn.onclick = () => {
      ownerFilter = m.id
      statusFilter = 'open'
      setView('list')
    }
    const counts = make('span', `${m.done} done, ${m.ongoing} ongoing, ${m.pending} pending${m.overdue ? ', ' + m.overdue + ' overdue' : ''}`, 'mono-muted')
    head.append(nameBtn, counts)

    const bar = make('div', '', 'workload-bar')
    const seg = (n, cls) => {
      if (!n) return
      const s = make('span', '', cls)
      s.style.width = `${(n / maxTotal) * 100}%`
      bar.append(s)
    }
    seg(m.done, 'wb-done')
    seg(m.ongoing, 'wb-ongoing')
    seg(m.pending, 'wb-pending')
    item.append(head, bar)
    wrap.append(item)
  }
  if (!rows.length) {
    wrap.append(make('p', 'No members are in this project yet. Add a teammate to begin assigning tasks.', 'ai-desc'))
  }

  // Invite code panel
  const codeRow = $('invite-code-row')
  if (project.isOwner && project.inviteCode && !currentUser?.isGuest) {
    codeRow.hidden = false
    $('invite-desc').textContent = 'Share this eight-character code so a teammate can join this project on this server.'
    $('invite-code-display').textContent = formatInviteCode(project.inviteCode)
  } else if (currentUser?.isGuest) {
    codeRow.hidden = true
    $('invite-desc').textContent = 'Create a full account to generate invite codes and collaborate across accounts.'
  } else {
    codeRow.hidden = true
    $('invite-desc').textContent = 'Only the project owner can view or rotate the invite code for this project.'
  }
  $('inline-join-form').hidden = Boolean(currentUser?.isGuest)

  // Activity log
  const actList = $('activity-list')
  actList.replaceChildren()
  const entries = [...(project.activity || [])].reverse()
  $('activity-count').textContent = `${entries.length} ${entries.length === 1 ? 'event' : 'events'}`
  for (const a of entries.slice(0, 40)) {
    const li = make('div', '', 'activity-row')
    li.append(make('span', a.summary, 'activity-text'))
    li.append(make('span', `${a.actorName || 'System'}, ${timeStampLabel(a.createdAt)}`, 'mono-muted'))
    actList.append(li)
  }
  if (!entries.length) {
    actList.append(make('p', 'No activity has been recorded on this project yet.', 'ai-desc'))
  }
}

function renderWorkspace() {
  if (!board || !currentUser) return
  const projects = board.projects || []
  setOptions($('projects'), projects.map(p => [p.id, p.name]), projectId || '')

  const p = current() || projects[0] || null
  projectId = p ? p.id : null

  const sampleProj = findSampleProject()
  const showSampleBtn = Boolean(sampleProj && sampleProj.id !== projectId)
  $('returnSample').hidden = !showSampleBtn
  $('mm-return-sample').hidden = !showSampleBtn

  $('no-project-state').hidden = Boolean(p)
  $('active-project-area').hidden = !p
  if (!p) {
    $('presence-readout').textContent = '1 tab connected'
    $('projects').replaceChildren(new Option('No projects yet', ''))
    return
  }

  $('projects').value = p.id
  if (ownerFilter && !p.members.some(m => m.id === ownerFilter)) ownerFilter = ''
  if (selectedId && !p.tasks.some(t => t.id === selectedId)) selectedId = null

  const todayIso = board.today || day()
  const s = summary(p, todayIso)
  const ownerOf = id => p.members.find(m => m.id === id)?.name || 'Unknown'

  $('title').textContent = p.name
  animatePercent(s.percent)
  const overduePart = s.overdue > 0 ? `, ${s.overdue} overdue.` : '.'
  $('fraction').textContent = `${s.done} of ${s.total} ${s.total === 1 ? 'task' : 'tasks'} completed, ${s.ongoing} ongoing and ${s.pending} pending${overduePart}`
  $('meter').setAttribute('aria-valuenow', String(s.percent))
  renderSegRail($('hero-rail'), p, todayIso, true)

  // Live 4-cell precision telemetry strip
  const setStat = (id, val) => { const el = $(id); if (el) el.textContent = String(val) }
  setStat('stat-done', s.done)
  setStat('stat-ongoing', s.ongoing)
  setStat('stat-pending', s.pending)
  setStat('stat-overdue', s.overdue)
  const overdueCell = $('stat-overdue')?.closest('.stat-cell')
  if (overdueCell) overdueCell.dataset.nonzero = s.overdue > 0 ? 'true' : 'false'

  // Next handoff
  const nextEl = $('next')
  nextEl.replaceChildren()
  if (s.next) {
    const isLate = s.next.due < todayIso
    const isToday = s.next.due === todayIso
    nextEl.append(make('span', s.next.title, 'next-title'))
    nextEl.append(make('span', `Owner: ${ownerOf(s.next.owner)}`, 'next-detail'))
    const dueLbl = dateLabel(s.next.due, todayIso)
    const dueCopy = isToday
      ? 'Due today'
      : `Due ${dueLbl === 'Tomorrow' || dueLbl === 'Yesterday' ? dueLbl.toLowerCase() : dueLbl}${isLate ? ' (Overdue)' : ''}`
    nextEl.append(
      make(
        'span',
        dueCopy,
        isLate ? 'next-detail is-late' : isToday ? 'next-detail is-today' : 'next-detail'
      )
    )
    nextEl.append(make('span', `Status: ${s.next.status}`, 'next-detail'))
    $('beam-task').textContent = s.next.title
    $('beam-owner').textContent = ownerOf(s.next.owner)
  } else if (s.total > 0) {
    nextEl.append(make('span', 'Every task in this project is completed.', 'next-detail'))
    $('beam-task').textContent = ''
    $('beam-owner').textContent = ''
  } else {
    nextEl.append(make('span', 'Create your first assignment to select a handoff.', 'next-detail'))
    $('beam-task').textContent = ''
    $('beam-owner').textContent = ''
  }
  syncPrepareButton()
  syncPresenceReadout()

  // Filters
  setOptions($('filter'), [['', 'All owners'], ...p.members.map(m => [m.id, m.name])], ownerFilter)
  $('statusFilter').value = statusFilter
  $('priorityFilter').value = priorityFilter
  $('sortSelect').value = sortMode

  const visibleTasks = getFilteredSortedTasks(p)
  if (hasFilters()) {
    $('filter-bar').hidden = false
    $('filter-count').textContent = `Showing ${visibleTasks.length} of ${p.tasks.length} tasks. Project progress still counts all ${p.tasks.length}.`
  } else {
    $('filter-bar').hidden = true
  }

  $('filter-controls').hidden = activeView === 'team'

  if (activeView === 'board') renderBoardView(p, visibleTasks, todayIso)
  else if (activeView === 'list') renderListView(p, visibleTasks, todayIso)
  else if (activeView === 'timeline') renderTimelineView(p, visibleTasks, todayIso)
  else if (activeView === 'team') renderTeamView(p, todayIso)

  renderInspector(p, todayIso)
  graph?.render(p, todayIso)
  globe?.setData({
    revision: board.revision,
    clients: networkClients,
    members: memberMetrics(p, todayIso)
  })
  renderBentoLive(p, s)

  heroGlobe?.setProject(p, {
    selectedId,
    nextId: s.next?.id ?? null,
    today: todayIso,
    onSelect: id => selectTask(id)
  })
  const cap = $('caption')
  if (cap) {
    cap.textContent =
      p.tasks.length > 9
        ? `Showing 9 of ${p.tasks.length} tasks on the globe. Drag to spin or click a pin.`
        : 'Drag to spin the globe or click a pin to inspect its task.'
  }

  if (openDrawerId === 'task-drawer' && detailTaskId && !writing) {
    const exists = p.tasks.some(t => t.id === detailTaskId)
    if (!exists) {
      $('td-problem').textContent = 'This task was deleted in another tab.'
      $('td-problem').hidden = false
      $('td-save').disabled = true
    }
  }
}

function renderBentoLive(activeProject, stats) {
  const list = $('bento-project-list')
  if (list && board?.projects) {
    const countEl = $('bento-proj-count')
    if (countEl) countEl.textContent = `${board.projects.length} active`
    list.replaceChildren()
    for (const proj of board.projects.slice(0, 5)) {
      const ps = summary(proj, board.today || day())
      const btn = make('button', '', 'bc-item')
      btn.type = 'button'
      if (proj.id === activeProject?.id) btn.dataset.active = 'true'
      btn.append(make('span', proj.name), make('span', `${ps.done}/${ps.total} (${ps.percent}%)`))
      btn.onclick = () => {
        projectId = proj.id
        selectedId = null
        clearDraft()
        renderWorkspace()
        sendHeartbeat()
        window.scrollTo({ top: 0, behavior: reducedMotion() ? 'instant' : 'smooth' })
      }
      list.append(btn)
    }
  }
  const aiState = $('bento-ai-state')
  if (aiState) aiState.textContent = geminiConfigured ? `Live (${geminiModel})` : 'Local draft'
  const pill = $('bento-next-pill')
  if (pill && stats?.next && activeProject) {
    const owner = activeProject.members.find(m => m.id === stats.next.owner)?.name || 'Owner'
    pill.textContent = `Live next: ${stats.next.title} (${owner})`
  }
}

function selectTask(id, { silentScroll = false } = {}) {
  selectedId = id
  const p = current()
  if (p && hasFilters()) {
    const target = p.tasks.find(t => t.id === id)
    const visible = getFilteredSortedTasks(p)
    if (target && !visible.some(v => v.id === id) && !silentScroll) {
      ownerFilter = ''
      statusFilter = ''
      priorityFilter = ''
      searchQuery = ''
      $('search-input').value = ''
      notice('Filters were cleared to show the selected task.')
    }
  }
  renderWorkspace()
  if (!silentScroll) {
    const el = $('card-' + id) || $('row-' + id)
    el?.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'nearest' })
  }
}

function setView(name) {
  if (!['board', 'list', 'timeline', 'team'].includes(name)) return
  activeView = name
  for (const btn of document.querySelectorAll('#view-tabs button[data-view]')) {
    btn.setAttribute('aria-selected', btn.dataset.view === name ? 'true' : 'false')
  }
  for (const pane of document.querySelectorAll('.view-pane')) {
    pane.hidden = pane.id !== 'view-' + name
  }
  try {
    history.replaceState(null, '', '#' + name)
  } catch {}
  relayAudio.playTick(700)
  syncGlider($('view-tabs'), 'button[aria-selected="true"]')
  animateViewSwitch($('view-' + name))
  renderWorkspace()
}

function updateCameraPresetButtons(name) {
  for (const btn of document.querySelectorAll('.camera-presets button[data-cam]')) {
    btn.setAttribute('aria-pressed', btn.dataset.cam === name ? 'true' : 'false')
  }
  syncGlider(document.querySelector('.camera-presets'), 'button[aria-pressed="true"]')
}

// Mutations
async function quickStatusChange(task, nextStatus) {
  if (task.status === nextStatus) return
  const prevStatus = task.status
  selectedId = task.id
  relayAudio.playThock(states.indexOf(nextStatus))
  const ok = await change(
    { action: 'status', taskId: task.id, status: nextStatus },
    board.revision,
    updatedProj => {
      const us = summary(updatedProj, board.today)
      return `Moved ${task.title} from ${prevStatus} to ${nextStatus}. Progress is now ${us.percent}%.`
    }
  )
  if (ok && nextStatus === 'Completed') {
    heroGlobe?.pulseTask(task.id)
    pulseRailComplete()
    atmosphere?.pulse()
  }
}

async function change(action, revision, messageBuilder) {
  if (writing) return false
  writing = true
  try {
    const incoming = await api('change', { projectId, revision, ...action })
    applyBoard(incoming)
    if (action.action === 'project' || action.action === 'sample') {
      projectId = board.projects.at(-1)?.id || null
      ownerFilter = ''
      statusFilter = ''
      priorityFilter = ''
      searchQuery = ''
      $('search-input').value = ''
      selectedId = null
    } else if (action.action === 'join') {
      const norm = String(action.inviteCode || '').trim().toUpperCase().replace(/[\s-]+/g, '')
      const joined =
        (incoming.joinedProjectId && board.projects.find(p => p.id === incoming.joinedProjectId)) ||
        board.projects.find(p => p.inviteCode === norm) ||
        board.projects.at(-1)
      if (joined) projectId = joined.id
    } else if (action.action === 'add') {
      const added = current()?.tasks.at(-1)
      if (added) {
        selectedId = added.id
        if (hasFilters() && !getFilteredSortedTasks(current()).some(t => t.id === added.id)) {
          ownerFilter = ''
          statusFilter = ''
          priorityFilter = ''
          searchQuery = ''
          $('search-input').value = ''
        }
      }
    } else if (action.action === 'remove' && selectedId === action.taskId) {
      selectedId = null
    } else if (action.action === 'deleteProject') {
      projectId = board.projects[0]?.id || null
      selectedId = null
    }

    const updatedProj = current()
    clearDraft()
    renderWorkspace()
    sendHeartbeat()
    refreshAdminSystems()

    if (typeof messageBuilder === 'function' && updatedProj) {
      notice(messageBuilder(updatedProj))
    } else if (action.action === 'project' && updatedProj) {
      notice(`Created project ${updatedProj.name}.`)
    } else if (action.action === 'sample' && updatedProj) {
      notice(`Created fresh sample project ${updatedProj.name}.`)
    } else if (action.action === 'member' && updatedProj) {
      notice(`Added ${updatedProj.members.at(-1)?.name} to the team roster.`)
    } else if (action.action === 'add' && updatedProj) {
      notice(`Saved new task ${updatedProj.tasks.at(-1)?.title}.`)
    } else if (action.action === 'remove' && updatedProj) {
      notice(`Deleted task from ${updatedProj.name}. Progress is now ${summary(updatedProj, board.today).percent}%.`)
    } else if (action.action === 'join' && updatedProj) {
      notice(`Joined shared project ${updatedProj.name}.`)
    } else if (action.action === 'rotateInvite') {
      notice('Generated a new workspace invite code.')
    } else if (action.action === 'deleteProject') {
      notice('Deleted the project permanently.')
    }
    return true
  } catch (err) {
    if (err.status === 401) {
      handleSignedOut()
      return false
    }
    if (err.status === 409 && err.board) {
      applyBoard(err.board)
      clearDraft()
      renderWorkspace()
      if (openDrawerId === 'task-drawer') {
        detailRevision = board.revision
        const still = current()?.tasks.some(t => t.id === detailTaskId)
        $('td-problem').hidden = false
        if (!still) {
          $('td-problem').textContent = 'This task was deleted in another tab. Close this drawer to review the updated board.'
          $('td-save').disabled = true
        } else {
          $('td-problem').textContent = 'This board changed in another tab. Review the updated board, then select Save over latest or Close.'
          $('td-save').textContent = 'Save over latest'
        }
        return false
      }
    }
    if ($('modal').open) {
      $('problem').textContent = err.message
      $('problem').hidden = false
    } else if (openDrawerId === 'task-drawer') {
      $('td-problem').textContent = err.message
      $('td-problem').hidden = false
    } else {
      notice(err.message, 'error')
      renderWorkspace()
    }
    return false
  } finally {
    writing = false
    if (pendingRefresh && openDrawerId !== 'task-drawer') {
      pendingRefresh = false
      refreshBoard()
    }
  }
}

// Drawers
function openDrawer(id, opener = document.activeElement) {
  closeAllDrawers(false, true)
  openDrawerId = id
  drawerOpener = opener
  $('drawer-backdrop').hidden = false
  const el = $(id)
  el.classList.remove('is-closing')
  el.hidden = false
  requestAnimationFrame(() => {
    el.classList.add('is-open')
  })
  el.querySelector('button.drawer-close')?.focus()
}

function closeAllDrawers(restoreFocus = true, instant = false) {
  if (!openDrawerId) return
  const wasTask = openDrawerId === 'task-drawer'
  const el = $(openDrawerId)
  if (el) {
    el.classList.remove('is-open')
    if (instant || reducedMotion()) {
      el.classList.remove('is-closing')
      el.hidden = true
    } else {
      el.classList.add('is-closing')
      setTimeout(() => {
        if (el.classList.contains('is-closing')) {
          el.classList.remove('is-closing')
          el.hidden = true
        }
      }, 280)
    }
  }
  $('drawer-backdrop').hidden = true
  openDrawerId = null
  detailTaskId = null
  if (restoreFocus && drawerOpener && document.contains(drawerOpener)) {
    drawerOpener.focus({ preventScroll: true })
  }
  if (restoreFocus) drawerOpener = null
  if (wasTask && pendingRefresh && !writing) {
    pendingRefresh = false
    refreshBoard()
  }
}

function populateTaskDrawer(taskId) {
  const p = current()
  const task = p?.tasks.find(t => t.id === taskId)
  if (!p || !task) return
  detailTaskId = task.id
  detailRevision = board.revision
  $('td-problem').hidden = true
  $('td-save').disabled = false
  $('td-save').textContent = 'Save changes'
  $('td-confirm-delete').hidden = true
  $('td-delete-btn').hidden = false
  $('td-breakdown-preview').hidden = true
  $('td-breakdown-preview').replaceChildren()

  const form = $('td-form')
  form.elements.title.value = task.title
  form.elements.description.value = task.description || ''
  setOptions(form.elements.owner, p.members.map(m => [m.id, m.name]), task.owner)
  form.elements.due.value = task.due
  setOptions(form.elements.status, states.map(s => [s, s]), task.status)
  setOptions(form.elements.priority, priorities.map(pr => [pr, pr]), task.priority || 'Normal')

  // Subtasks
  const stWrap = $('td-subtasks')
  stWrap.replaceChildren()
  for (const st of task.subtasks || []) {
    const row = make('div', '', 'subtask-row')
    const lbl = make('label', '', 'checkbox-row')
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.checked = Boolean(st.done)
    cb.onchange = async () => {
      relayAudio.playTick(cb.checked ? 820 : 540)
      const ok = await change({ action: 'subtaskToggle', taskId: task.id, subtaskId: st.id }, board.revision)
      if (ok) populateTaskDrawer(task.id)
    }
    const span = make('span', st.title, st.done ? 'is-done' : '')
    lbl.append(cb, span)
    const del = make('button', 'Remove', 'ghost-btn tiny-btn')
    del.type = 'button'
    del.onclick = async () => {
      const ok = await change({ action: 'subtaskRemove', taskId: task.id, subtaskId: st.id }, board.revision)
      if (ok) populateTaskDrawer(task.id)
    }
    row.append(lbl, del)
    stWrap.append(row)
  }
  if (!(task.subtasks || []).length) {
    stWrap.append(make('p', 'No checklist items yet. Add one below or select Suggest steps.', 'ai-desc'))
  }

  // Comments
  const cWrap = $('td-comments')
  cWrap.replaceChildren()
  for (const c of task.comments || []) {
    const item = make('div', '', 'comment-item')
    const meta = make('div', '', 'comment-meta')
    meta.append(make('strong', c.authorName || 'Teammate'), make('span', timeStampLabel(c.createdAt), 'mono-muted'))
    item.append(meta, make('p', c.text, 'comment-text'))
    cWrap.append(item)
  }
  if (!(task.comments || []).length) {
    cWrap.append(make('p', 'No comments on this task yet.', 'ai-desc'))
  }
}

function openTaskDrawer(taskId, opener) {
  selectedId = taskId
  renderWorkspace()
  populateTaskDrawer(taskId)
  openDrawer('task-drawer', opener)
}

async function openProfileDrawer(opener) {
  if (!currentUser) return
  $('prof-msg').hidden = true
  $('prof-del-confirm').hidden = true
  $('prof-avatar-lg').textContent = initialsOf(currentUser.name)
  $('prof-avatar-lg').style.background = currentUser.color || '#2563EB'
  $('prof-email').textContent = currentUser.isGuest ? 'Isolated guest session' : currentUser.email
  $('prof-kind').textContent = currentUser.isGuest ? 'Guest workspace (expires after 24 hours)' : currentUser.isAdmin ? 'Local workspace administrator' : 'Local team member account'

  const form = $('prof-form')
  form.elements.name.value = currentUser.name
  form.elements.role.value = currentUser.role || ''
  selectedSwatch = currentUser.color || '#2563EB'
  const swWrap = $('prof-swatches')
  swWrap.replaceChildren()
  for (const hex of AVATAR_COLORS) {
    const b = make('button', '', 'swatch')
    b.type = 'button'
    b.style.background = hex
    b.setAttribute('aria-label', `Select color ${hex}`)
    b.setAttribute('aria-pressed', hex.toUpperCase() === selectedSwatch.toUpperCase() ? 'true' : 'false')
    b.onclick = () => {
      selectedSwatch = hex
      for (const x of swWrap.querySelectorAll('.swatch')) x.setAttribute('aria-pressed', x === b ? 'true' : 'false')
    }
    swWrap.append(b)
  }
  $('prof-pwd-section').hidden = Boolean(currentUser.isGuest || !currentUser.hasPassword)
  const p = current()
  $('prof-project-danger').hidden = !p || (p.ownerUserId && p.ownerUserId !== currentUser.id)

  openDrawer('profile-drawer', opener)
  await loadSessionsList()
}

async function loadSessionsList() {
  const wrap = $('prof-sessions')
  wrap.replaceChildren(make('p', 'Loading active sessions.', 'ai-desc'))
  try {
    const res = await api('auth/sessions')
    wrap.replaceChildren()
    for (const s of res.sessions || []) {
      const row = make('div', '', 'session-row')
      const info = make('div', '', 'session-info')
      info.append(make('strong', s.label + (s.current ? ' (current)' : '')))
      info.append(make('span', `Started ${timeStampLabel(s.createdAt)}`, 'mono-muted'))
      const btn = make('button', s.current ? 'Sign out' : 'Revoke', 'ghost-btn tiny-btn')
      btn.type = 'button'
      btn.onclick = async () => {
        await api('auth/sessions/revoke', { id: s.id })
        if (s.current) handleSignedOut()
        else await loadSessionsList()
      }
      row.append(info, btn)
      wrap.append(row)
    }
  } catch (err) {
    wrap.replaceChildren(make('p', err.message, 'form-alert'))
  }
}

// Quick Modal
function openModal(mode, opener = document.activeElement) {
  modalMode = mode
  modalOpener = opener
  $('problem').hidden = true
  $('save').hidden = mode === 'shortcuts'
  $('save').disabled = false
  const box = $('fields')
  box.replaceChildren()
  const p = current()

  const addField = (labelText, name, kind, value, max) => {
    const lbl = make('label')
    lbl.append(make('span', labelText))
    const el = document.createElement(Array.isArray(kind) ? 'select' : kind === 'textarea' ? 'textarea' : 'input')
    if (Array.isArray(kind)) setOptions(el, kind, value)
    else if (kind === 'textarea') {
      el.rows = 3
      el.value = value || ''
    } else {
      el.type = kind
      el.value = value || ''
    }
    if (max) el.maxLength = max
    el.name = name
    if (kind !== 'textarea') el.required = true
    lbl.append(el)
    box.append(lbl)
    return el
  }

  if (mode === 'project') {
    $('heading').textContent = 'New project'
    addField('Project name', 'name', 'text', '', 64)
  } else if (mode === 'member') {
    $('heading').textContent = 'Add member'
    addField('Member display name', 'name', 'text', '', 36)
  } else if (mode === 'join') {
    $('heading').textContent = 'Join shared project'
    const inp = addField('Workspace invite code', 'inviteCode', 'text', '', 12)
    inp.className = 'mono-input'
    inp.placeholder = 'XXXX-XXXX'
  } else if (mode === 'add') {
    if (!p || !p.members.length) {
      openModal('member', opener)
      $('problem').textContent = 'Add a team member first, then select Add task.'
      $('problem').hidden = false
      return
    }
    $('heading').textContent = 'Add task'
    addField('Task title', 'title', 'text', '', 100)
    addField('Assigned to', 'owner', p.members.map(m => [m.id, m.name]), ownerFilter || p.members[0].id)
    addField('Due date', 'due', 'date', board?.today || day())
    addField('Status', 'status', states.map(s => [s, s]), 'Pending')
    addField('Priority', 'priority', priorities.map(pr => [pr, pr]), 'Normal')
  } else if (mode === 'shortcuts') {
    $('heading').textContent = 'Keyboard shortcuts'
    const rows = [
      ['Ctrl K', 'Open command palette'],
      ['N', 'Create a new task'],
      ['/', 'Focus task search filter'],
      ['1 to 4', 'Switch Board, List, Timeline, Team'],
      ['A', 'Open Google AI Studio drawer'],
      ['Arrow keys', 'Cycle focused 3D rack keys'],
      ['Esc', 'Close active drawer or dialog']
    ]
    const list = make('div', '', 'shortcut-list')
    for (const [k, d] of rows) {
      const r = make('div', '', 'shortcut-row')
      r.append(make('kbd', k), make('span', d))
      list.append(r)
    }
    box.append(list)
  }
  $('modal').showModal()
  box.querySelector('input, select')?.focus()
}

function closeModal() {
  if ($('modal').open) $('modal').close()
  if (modalOpener && document.contains(modalOpener)) modalOpener.focus({ preventScroll: true })
  modalOpener = null
}

// Command Palette
function buildCommands(query) {
  const q = query.trim().toLowerCase()
  const items = [
    { label: 'Go to Home screen', group: 'Route', run: () => showHomeLanding(true) },
    { label: 'Add task', group: 'Action', run: () => openModal('add') },
    { label: 'Add member', group: 'Action', run: () => openModal('member') },
    { label: 'New project', group: 'Action', run: () => openModal('project') },
    { label: 'Create sample copy', group: 'Action', run: () => change({ action: 'sample' }, board.revision) },
    { label: 'Open Google AI Studio', group: 'AI', run: () => openDrawer('ai-drawer') },
    { label: 'Prepare next handoff', group: 'AI', run: () => requestHandoff(null) },
    { label: 'View: Board', group: 'View', run: () => setView('board') },
    { label: 'View: List', group: 'View', run: () => setView('list') },
    { label: 'View: Timeline', group: 'View', run: () => setView('timeline') },
    { label: 'View: Team', group: 'View', run: () => setView('team') },
    { label: 'Toggle color theme', group: 'Preference', run: toggleTheme },
    { label: 'Toggle mechanical sound', group: 'Preference', run: () => { relayAudio.toggle(); syncSoundControls() } },
    { label: 'Export project CSV', group: 'Export', run: () => current() && exportProjectCsv(current()) },
    { label: 'Export project JSON', group: 'Export', run: () => current() && exportProjectJson(current()) }
  ]
  for (const p of board?.projects || []) {
    items.push({
      label: `Project: ${p.name}`,
      group: 'Switch',
      run: () => {
        projectId = p.id
        clearAllFilters()
        clearDraft()
        renderWorkspace()
      }
    })
  }
  const cur = current()
  for (const t of cur?.tasks || []) {
    items.push({
      label: `${t.title} (${t.status})`,
      group: 'Task',
      run: () => openTaskDrawer(t.id)
    })
  }
  return q ? items.filter(i => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)) : items.slice(0, 14)
}

function openCommandPalette() {
  if (!currentUser || !board) return
  const dlg = $('cmd-palette')
  const inp = $('cmd-input')
  inp.value = ''
  renderCmdResults('')
  dlg.showModal()
  inp.focus()
}

function renderCmdResults(query) {
  const wrap = $('cmd-results')
  wrap.replaceChildren()
  const items = buildCommands(query)
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    const btn = make('button', '', 'cmd-item')
    btn.type = 'button'
    btn.role = 'option'
    btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false')
    btn.append(make('span', it.label), make('span', it.group, 'cmd-group'))
    btn.onmouseenter = () => {
      for (const o of wrap.querySelectorAll('.cmd-item')) o.setAttribute('aria-selected', 'false')
      btn.setAttribute('aria-selected', 'true')
    }
    btn.onclick = () => {
      $('cmd-palette').close()
      it.run()
    }
    wrap.append(btn)
  }
  if (!items.length) wrap.append(make('p', 'No matching commands or tasks found.', 'ai-desc'))
}

// Wire workspace events
function wireWorkspaceEvents() {
  $('projects').onchange = ev => {
    projectId = ev.target.value
    ownerFilter = ''
    statusFilter = ''
    priorityFilter = ''
    searchQuery = ''
    $('search-input').value = ''
    selectedId = null
    clearDraft()
    notice('')
    renderWorkspace()
  }
  $('newProject').onclick = () => openModal('project', $('newProject'))
  $('returnSample').onclick = () => {
    const s = findSampleProject()
    if (s) {
      projectId = s.id
      clearAllFilters()
      clearDraft()
    }
  }
  $('add').onclick = () => openModal('add', $('add'))
  $('member').onclick = () => openModal('member', $('member'))
  $('team-add-member').onclick = () => openModal('member', $('team-add-member'))
  $('np-create').onclick = () => openModal('project', $('np-create'))
  $('np-sample').onclick = () => change({ action: 'sample' }, board.revision)
  $('np-join').onclick = () => openModal('join', $('np-join'))
  $('sampleCopy').onclick = () => change({ action: 'sample' }, board.revision)
  $('export-csv').onclick = () => current() && exportProjectCsv(current())
  $('export-json').onclick = () => current() && exportProjectJson(current())
  $('shortcuts-btn').onclick = () => openModal('shortcuts', $('shortcuts-btn'))
  $('cmd-trigger').onclick = openCommandPalette
  $('ai-studio-btn').onclick = () => openDrawer('ai-drawer', $('ai-studio-btn'))
  $('ai-launcher').onclick = () => {
    studio.showAnalyst()
    openDrawer('ai-drawer', $('ai-launcher'))
  }
  $('insights-jump').onclick = () => scrollToEl($('telemetry-band'), 88)
  $('why-jump').onclick = () => scrollToEl($('why-relay'), 88)
  $('hero-ai-btn').onclick = () => openDrawer('ai-drawer', $('hero-ai-btn'))
  $('profile-btn').onclick = () => openProfileDrawer($('profile-btn'))

  // Graph mode tabs
  for (const btn of document.querySelectorAll('#graph-tabs button[data-graph-mode]')) {
    btn.onclick = () => {
      for (const x of document.querySelectorAll('#graph-tabs button[data-graph-mode]')) {
        x.setAttribute('aria-selected', x === btn ? 'true' : 'false')
      }
      syncGlider($('graph-tabs'), 'button[aria-selected="true"]')
      graph?.setMode(btn.dataset.graphMode)
      relayAudio.playTick(700)
    }
  }
  // Admin system freshness actions
  $('admin-refresh-btn').onclick = () => {
    refreshNetwork()
    refreshAdminSystems()
  }
  $('admin-sync-all-btn').onclick = async () => {
    try {
      const res = await api('admin/systems/sync', {})
      notice(`Broadcast sync signal to ${res.notified} connected ${res.notified === 1 ? 'tab' : 'tabs'}.`)
      setTimeout(refreshAdminSystems, 500)
    } catch (err) {
      notice(err.message, 'error')
    }
  }
  const cmdCard = $('bento-cmd-card')
  if (cmdCard) cmdCard.onclick = () => openCommandPalette()
  for (const btn of document.querySelectorAll('.step-btn[data-step-action]')) {
    btn.onclick = () => {
      const act = btn.dataset.stepAction
      if (act === 'member') openModal('member', btn)
      else if (act === 'add') openModal('add', btn)
      else if (act === 'ai') openDrawer('ai-drawer', btn)
    }
  }

  // Mobile menu
  $('mobile-menu-btn').onclick = () => {
    const menu = $('mobile-menu')
    const open = menu.hidden
    menu.hidden = !open
    $('mobile-menu-btn').setAttribute('aria-expanded', open ? 'true' : 'false')
  }
  const closeMM = () => {
    $('mobile-menu').hidden = true
    $('mobile-menu-btn').setAttribute('aria-expanded', 'false')
  }
  $('mm-new-project').onclick = () => { closeMM(); openModal('project') }
  $('mm-return-sample').onclick = () => { closeMM(); $('returnSample').click() }
  $('mm-cmd').onclick = () => { closeMM(); openCommandPalette() }
  $('mm-insights').onclick = () => { closeMM(); $('telemetry-band')?.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth' }) }
  $('mm-why').onclick = () => { closeMM(); $('why-relay')?.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth' }) }
  $('mm-ai').onclick = () => { closeMM(); openDrawer('ai-drawer') }
  $('mm-sound').onclick = () => { closeMM(); relayAudio.toggle(); syncSoundControls() }
  $('mm-theme').onclick = () => { closeMM(); toggleTheme() }
  $('mm-profile').onclick = () => { closeMM(); openProfileDrawer() }

  // Globe viewpoint presets
  for (const btn of document.querySelectorAll('.camera-presets button[data-cam]')) {
    btn.onclick = () => {
      relayAudio.playTick(690)
      heroGlobe?.setView(btn.dataset.cam)
      updateCameraPresetButtons(btn.dataset.cam)
    }
  }
  $('cam-reset').onclick = () => {
    relayAudio.playTick(620)
    heroGlobe?.setView('india')
    updateCameraPresetButtons('india')
  }

  // Handoff tone & actions
  for (const btn of document.querySelectorAll('#tone-group button[data-tone]')) {
    btn.onclick = () => {
      handoffTone = btn.dataset.tone
      for (const x of document.querySelectorAll('#tone-group button[data-tone]')) {
        x.setAttribute('aria-pressed', x === btn ? 'true' : 'false')
      }
      relayAudio.playTick(700)
      syncGlider($('tone-group'), 'button[aria-pressed="true"]')
    }
  }
  $('prepare').onclick = () => requestHandoff(null)
  $('copy-draft').onclick = async () => {
    if (!lastDraftText) return
    try {
      await navigator.clipboard.writeText(lastDraftText)
      $('copy-draft').textContent = 'Copied draft'
      setTimeout(() => {
        if ($('copy-draft').textContent === 'Copied draft') $('copy-draft').textContent = 'Copy draft'
      }, 1800)
    } catch {
      notice('Select and copy the draft text directly from the panel.')
    }
  }
  $('read-draft').onclick = () => {
    if (!lastDraftText || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(lastDraftText)
    u.lang = 'en-IN'
    window.speechSynthesis.speak(u)
  }
  $('dismiss-draft').onclick = clearDraft

  // View tabs
  for (const btn of document.querySelectorAll('#view-tabs button[data-view]')) {
    btn.onclick = () => setView(btn.dataset.view)
  }
  $('view-tabs').addEventListener('keydown', ev => {
    const tabs = [...document.querySelectorAll('#view-tabs button[data-view]')]
    const idx = tabs.indexOf(document.activeElement)
    if (idx === -1) return
    if (ev.key === 'ArrowRight') {
      ev.preventDefault()
      const next = tabs[(idx + 1) % tabs.length]
      next.focus()
      setView(next.dataset.view)
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault()
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length]
      prev.focus()
      setView(prev.dataset.view)
    }
  })

  // Filters
  $('search-input').oninput = ev => { searchQuery = ev.target.value; renderWorkspace() }
  $('filter').onchange = ev => { ownerFilter = ev.target.value; renderWorkspace() }
  $('statusFilter').onchange = ev => { statusFilter = ev.target.value; renderWorkspace() }
  $('priorityFilter').onchange = ev => { priorityFilter = ev.target.value; renderWorkspace() }
  $('sortSelect').onchange = ev => { sortMode = ev.target.value; renderWorkspace() }
  $('clear-filters').onclick = clearAllFilters

  // Kanban drag-and-drop columns
  for (const col of document.querySelectorAll('.board-col[data-drop-status]')) {
    col.addEventListener('dragover', ev => {
      ev.preventDefault()
      ev.dataTransfer.dropEffect = 'move'
      col.classList.add('is-drag-over')
    })
    col.addEventListener('dragleave', ev => {
      if (!col.contains(ev.relatedTarget)) col.classList.remove('is-drag-over')
    })
    col.addEventListener('drop', ev => {
      ev.preventDefault()
      col.classList.remove('is-drag-over')
      const draggedId = ev.dataTransfer.getData('text/plain')
      const task = current()?.tasks.find(t => t.id === draggedId)
      if (task) quickStatusChange(task, col.dataset.dropStatus)
    })
  }

  // Timeline navigation
  $('tl-prev').onclick = () => { timelineOffsetDays -= 7; renderWorkspace() }
  $('tl-today').onclick = () => { timelineOffsetDays = 0; renderWorkspace() }
  $('tl-next').onclick = () => { timelineOffsetDays += 7; renderWorkspace() }

  // Invite code controls
  $('copy-invite').onclick = async () => {
    const code = $('invite-code-display').textContent
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      $('copy-invite').textContent = 'Copied code'
      setTimeout(() => ($('copy-invite').textContent = 'Copy code'), 1800)
    } catch {}
  }
  $('rotate-invite').onclick = () => change({ action: 'rotateInvite' }, board.revision)
  $('inline-join-form').onsubmit = async ev => {
    ev.preventDefault()
    const code = $('inline-join-input').value.trim()
    if (!code) return
    const ok = await change({ action: 'join', inviteCode: code }, board.revision)
    if (ok) $('inline-join-input').value = ''
  }

  // Drawers
  $('drawer-backdrop').onclick = () => closeAllDrawers()
  for (const btn of document.querySelectorAll('[data-close-drawer]')) {
    btn.onclick = () => closeAllDrawers()
  }

  // Task Detail drawer
  $('td-form').onsubmit = async ev => {
    ev.preventDefault()
    if (!detailTaskId) return
    const p = current()
    const prev = p?.tasks.find(t => t.id === detailTaskId)
    const fd = Object.fromEntries(new FormData(ev.target))
    const ok = await change({ action: 'edit', taskId: detailTaskId, ...fd }, detailRevision, updatedProj => {
      const u = updatedProj.tasks.find(t => t.id === detailTaskId)
      const us = summary(updatedProj, board.today)
      if (prev && u && prev.owner !== u.owner && prev.status !== u.status) {
        const oldO = p.members.find(m => m.id === prev.owner)?.name || 'previous owner'
        const newO = updatedProj.members.find(m => m.id === u.owner)?.name || 'new owner'
        return `Moved ${u.title} to ${u.status} and reassigned from ${oldO} to ${newO}. Progress is now ${us.percent}%.`
      }
      if (prev && u && prev.owner !== u.owner) {
        const oldO = p.members.find(m => m.id === prev.owner)?.name || 'previous owner'
        const newO = updatedProj.members.find(m => m.id === u.owner)?.name || 'new owner'
        return `Reassigned ${u.title} from ${oldO} to ${newO}. Progress remains ${us.percent}%.`
      }
      return `Saved changes to ${u?.title || prev?.title}.`
    })
    if (ok) {
      if (prev && fd.status !== prev.status) relayAudio.playThock(states.indexOf(fd.status))
      closeAllDrawers()
    }
  }
  $('td-handoff').onclick = () => {
    const id = detailTaskId
    closeAllDrawers()
    requestHandoff(id)
  }
  $('td-ai-breakdown').onclick = () => {
    if (detailTaskId) studio.runBreakdown(detailTaskId, $('td-breakdown-preview'))
  }
  $('td-subtask-form').onsubmit = async ev => {
    ev.preventDefault()
    const title = $('td-subtask-input').value.trim()
    if (!title || !detailTaskId) return
    const ok = await change({ action: 'subtaskAdd', taskId: detailTaskId, title }, board.revision)
    if (ok) {
      $('td-subtask-input').value = ''
      populateTaskDrawer(detailTaskId)
    }
  }
  $('td-comment-form').onsubmit = async ev => {
    ev.preventDefault()
    const text = $('td-comment-input').value.trim()
    if (!text || !detailTaskId) return
    const ok = await change({ action: 'commentAdd', taskId: detailTaskId, text }, board.revision)
    if (ok) {
      $('td-comment-input').value = ''
      populateTaskDrawer(detailTaskId)
    }
  }
  $('td-delete-btn').onclick = () => {
    $('td-delete-btn').hidden = true
    $('td-confirm-delete').hidden = false
    $('td-keep').focus()
  }
  $('td-keep').onclick = () => {
    $('td-confirm-delete').hidden = true
    $('td-delete-btn').hidden = false
    $('td-delete-btn').focus()
  }
  $('td-confirm-remove').onclick = async () => {
    if (!detailTaskId) return
    const ok = await change({ action: 'remove', taskId: detailTaskId }, detailRevision)
    if (ok) closeAllDrawers()
  }

  // Profile drawer
  $('prof-form').onsubmit = async ev => {
    ev.preventDefault()
    const fd = Object.fromEntries(new FormData(ev.target))
    const msg = $('prof-msg')
    msg.hidden = true
    try {
      const res = await api('auth/profile', { name: fd.name, role: fd.role, color: selectedSwatch })
      currentUser = res.user
      syncUserChrome()
      $('prof-avatar-lg').textContent = initialsOf(currentUser.name)
      $('prof-avatar-lg').style.background = currentUser.color
      msg.textContent = 'Updated your profile badge and display name.'
      msg.hidden = false
    } catch (err) {
      msg.textContent = err.message
      msg.hidden = false
    }
  }
  $('prof-pwd-form').onsubmit = async ev => {
    ev.preventDefault()
    const fd = Object.fromEntries(new FormData(ev.target))
    const msg = $('prof-msg')
    msg.hidden = true
    try {
      await api('auth/password', fd)
      ev.target.reset()
      msg.textContent = 'Updated password and revoked earlier sessions.'
      msg.hidden = false
      connectSse()
      await loadSessionsList()
    } catch (err) {
      msg.textContent = err.message
      msg.hidden = false
    }
  }
  $('prof-del-proj').onclick = () => {
    $('prof-del-proj').hidden = true
    $('prof-del-confirm').hidden = false
  }
  $('prof-del-keep').onclick = () => {
    $('prof-del-confirm').hidden = true
    $('prof-del-proj').hidden = false
  }
  $('prof-del-yes').onclick = async () => {
    const ok = await change({ action: 'deleteProject' }, board.revision)
    if (ok) closeAllDrawers()
  }
  $('logout-btn').onclick = async () => {
    const btn = $('logout-btn')
    btn.disabled = true
    try {
      await api('auth/logout', {})
      handleSignedOut()
    } catch (err) {
      if (err.status === 401) {
        handleSignedOut()
        return
      }
      const msg = $('prof-msg')
      msg.textContent = `Could not sign out cleanly: ${err.message} Retry while the server is running.`
      msg.hidden = false
    } finally {
      btn.disabled = false
    }
  }

  // Modal
  $('form').onsubmit = async ev => {
    ev.preventDefault()
    const fd = Object.fromEntries(new FormData(ev.target))
    const ok = await change({ action: modalMode, ...fd }, board.revision)
    if (ok) closeModal()
  }
  $('cancel').onclick = closeModal
  $('modal').addEventListener('cancel', ev => { ev.preventDefault(); closeModal() })

  // Command palette
  $('cmd-input').oninput = ev => renderCmdResults(ev.target.value)
  $('cmd-palette').addEventListener('click', ev => {
    if (ev.target === $('cmd-palette')) $('cmd-palette').close()
  })
  $('cmd-input').addEventListener('keydown', ev => {
    const opts = [...$('cmd-results').querySelectorAll('.cmd-item')]
    if (!opts.length) return
    const curIdx = opts.findIndex(o => o.getAttribute('aria-selected') === 'true')
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      opts[curIdx]?.setAttribute('aria-selected', 'false')
      opts[(curIdx + 1) % opts.length].setAttribute('aria-selected', 'true')
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      opts[curIdx]?.setAttribute('aria-selected', 'false')
      opts[(curIdx - 1 + opts.length) % opts.length].setAttribute('aria-selected', 'true')
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      opts[Math.max(0, curIdx)]?.click()
    }
  })

  // Global shortcuts
  addEventListener('keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      if (currentUser) {
        ev.preventDefault()
        openCommandPalette()
      }
      return
    }
    if (ev.key === 'Escape') {
      if (openDrawerId) closeAllDrawers()
      else if (!$('mobile-menu').hidden) closeMM()
      return
    }
    if (!currentUser || $('workspace-shell').hidden || openDrawerId || $('modal').open || $('cmd-palette').open) return
    const tag = document.activeElement?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    if (ev.key === '/') { ev.preventDefault(); $('search-input').focus() }
    else if (ev.key.toLowerCase() === 'n') { ev.preventDefault(); openModal('add') }
    else if (ev.key.toLowerCase() === 'a') { ev.preventDefault(); openDrawer('ai-drawer') }
    else if (ev.key === '1') setView('board')
    else if (ev.key === '2') setView('list')
    else if (ev.key === '3') setView('timeline')
    else if (ev.key === '4') setView('team')
    else if (ev.key === '?') openModal('shortcuts')
  })
}

// Boot
async function boot() {
  initPreferences()
  homeStage = initHomeStage()
  vaultGlobe = createEarthGlobe($('vault-globe-canvas'), { mode: 'showcase' })
  heroGlobe = createEarthGlobe($('hero-globe-canvas'), { mode: 'board' })
  globe = initGlobe('globe-canvas', 'globe-tooltip')
  graph = initGraph('graph-host', 'graph-tooltip')
  cursorText = initCursorText('cursor-text-stage', 'cursor-phrase', 'cursor-note')
  particleText = initParticleText('footer-particles', 'RELAY')
  initMotion()

  // Observe Neon Reveal band for ignition trigger
  const neonEl = $('neon-reveal')
  if (neonEl) {
    if (reducedMotion()) {
      neonEl.classList.add('is-lit')
    } else {
      const nio = new IntersectionObserver(
        entries => {
          if (entries[0]?.isIntersecting) {
            neonEl.classList.add('is-lit')
            staggerText($('neon-heading'), { mode: 'words', duration: 0.54, stagger: 0.036, delay: 0.14 })
            nio.disconnect()
          }
        },
        { threshold: 0.18 }
      )
      nio.observe(neonEl)
    }
  }

  renderHomePreview()
  wireHomeEvents()
  wireAuthEvents()
  wireWorkspaceEvents()

  const hashView = location.hash.replace('#', '')
  if (['board', 'list', 'timeline', 'team'].includes(hashView)) activeView = hashView

  checkHealth()
  setInterval(checkHealth, 15000)

  window.addEventListener('popstate', () => {
    const p = location.pathname.replace(/\/+$/, '') || '/'
    if (p === '/board') {
      if (currentUser && board) openBoardView(false, false, { pushRoute: false })
      else openAuthVault('signin', { pushRoute: true, replaceRoute: true, useCurtain: false })
    } else if (p === '/login' || p === '/auth') {
      openAuthVault(currentAuthMode(), { pushRoute: false, useCurtain: false })
    } else {
      showHomeLanding(false, { pushRoute: false })
    }
  })

  const initialPath = location.pathname.replace(/\/+$/, '') || '/'
  try {
    const me = await api('auth/me')
    hostedDemo = Boolean(me.hostedDemo)
    if (hostedDemo) document.documentElement.dataset.hostedDemo = ''
    googleClientId = me.googleClientId || null
    if (googleClientId) document.documentElement.dataset.googleAuth = ''
    if (me.user) {
      await completeSignIn(me.user, false, false, { initialPath, replaceRoute: true })
      if (initialPath === '/board') setView(activeView)
    } else if (initialPath === '/login' || initialPath === '/auth' || initialPath === '/board') {
      openAuthVault(currentAuthMode(), { pushRoute: initialPath === '/board', replaceRoute: true, useCurtain: false })
    } else {
      showHomeLanding(false, { pushRoute: false })
    }
  } catch {
    showHomeLanding(false, { pushRoute: false })
  }
}

try {
  await boot()
  $('launch-status').hidden = true
  document.body.classList.add('relay-open')
} catch (error) {
  $('launch-status').textContent = 'Relay could not open. Refresh to try again.'
  $('launch-status').classList.add('launch-failed')
  throw error
}
