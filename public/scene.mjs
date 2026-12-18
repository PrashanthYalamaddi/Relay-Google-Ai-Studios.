import { states } from './domain.mjs'
import { relayAudio } from './audio.mjs'

const MAX_KEYS = 9
const SVG_NS = 'http://www.w3.org/2000/svg'

const host = document.getElementById('console-host')
const canvas = document.getElementById('rack-canvas')
const rack = document.getElementById('rack')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const lightMedia = matchMedia('(prefers-color-scheme: light)')
const forceNo3D = new URLSearchParams(location.search).get('no3d') === '1'

const CAMERA_PRESETS = {
  iso: { pos: [0, 6.0, 6.7], rotX: 0.02, rotY: -0.32, lookY: 0.16, scale: 1.0 },
  front: { pos: [0, 3.35, 8.2], rotX: 0.0, rotY: 0.0, lookY: 0.14, scale: 0.96 },
  top: { pos: [0, 10.6, 1.35], rotX: 0.0, rotY: 0.0, lookY: 0.0, scale: 0.98 }
}

let latestState = {
  project: null,
  selectedId: null,
  nextId: null,
  today: '',
  onSelect: null,
  onOpen: null,
  onQuickCycle: null,
  captionEl: null
}

let hoveredId = null
let activeController = null
let scrollCleanup = null
let gsapModule = null
let scrollProgress = 0
let activePreset = 'iso'
let bootPromise = null
let tornDown = false

function isDark() {
  const explicit = document.documentElement.dataset.theme
  if (explicit === 'dark') return true
  if (explicit === 'light') return false
  return !lightMedia.matches
}

function ownerName(project, task) {
  return project?.members?.find(m => m.id === task.owner)?.name || 'Unassigned'
}

function ownerInitials(name) {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return parts[0].slice(0, 2).toUpperCase()
}

function shortLegend(title) {
  const stop = new Set(['the', 'a', 'an', 'for', 'to', 'of', 'in', 'on', 'and', 'with'])
  const words = String(title || '').trim().split(/\s+/).filter(Boolean)
  const significant = words.filter(w => !stop.has(w.toLowerCase()))
  const pick = (significant.length ? significant : words).slice(0, 2).join(' ')
  return (pick || title || 'TASK').slice(0, 11).toUpperCase()
}

function makeGlyphSvg(status, size = 16) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', '0 0 18 18')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('aria-hidden', 'true')
  if (status === 'Completed') {
    const p = document.createElementNS(SVG_NS, 'path')
    p.setAttribute('d', 'M3.5 9.5L7.2 13.2L14.5 5.2')
    p.setAttribute('stroke', 'currentColor')
    p.setAttribute('stroke-width', '2.1')
    p.setAttribute('stroke-linecap', 'square')
    p.setAttribute('stroke-linejoin', 'miter')
    svg.append(p)
  } else if (status === 'Ongoing') {
    const c = document.createElementNS(SVG_NS, 'circle')
    c.setAttribute('cx', '9')
    c.setAttribute('cy', '9')
    c.setAttribute('r', '5.8')
    c.setAttribute('stroke', 'currentColor')
    c.setAttribute('stroke-width', '1.8')
    const half = document.createElementNS(SVG_NS, 'path')
    half.setAttribute('d', 'M9 3.2A5.8 5.8 0 0 1 9 14.8Z')
    half.setAttribute('fill', 'currentColor')
    svg.append(c, half)
  } else {
    const c = document.createElementNS(SVG_NS, 'circle')
    c.setAttribute('cx', '9')
    c.setAttribute('cy', '9')
    c.setAttribute('r', '5.4')
    c.setAttribute('stroke', 'currentColor')
    c.setAttribute('stroke-width', '1.7')
    c.setAttribute('opacity', '0.74')
    svg.append(c)
  }
  return svg
}

function updateCaption() {
  const caption = latestState.captionEl || document.getElementById('caption')
  if (!caption) return
  const { project, today } = latestState
  if (!project || !project.tasks.length) {
    caption.textContent = 'Add a task to seat your first mechanical key.'
    return
  }
  const displayed = project.tasks.slice(0, MAX_KEYS)
  const target = hoveredId ? displayed.find(t => t.id === hoveredId) : null
  if (target) {
    const overdue = target.status !== 'Completed' && today && target.due < today ? ', Overdue' : ''
    caption.textContent = `${target.title}: ${ownerName(project, target)}, ${target.status}${overdue}.`
    return
  }
  if (project.tasks.length > MAX_KEYS) {
    caption.textContent = `Showing ${MAX_KEYS} of ${project.tasks.length} tasks. Select a key or drag to inspect.`
  } else {
    caption.textContent = 'Drag to orbit the console, or select a key to inspect its task.'
  }
}

function setHovered(id) {
  if (hoveredId === id) return
  hoveredId = id
  if (id) relayAudio.playTick(760)
  updateCaption()
  activeController?.setHovered?.(id)
}

function renderAccessibleRack() {
  const { project, selectedId, nextId, onSelect, onOpen, onQuickCycle } = latestState
  const old = new Map([...rack.children].map(node => [node.dataset.id, node]))
  const displayed = project ? project.tasks.slice(0, MAX_KEYS) : []
  rack.dataset.count = String(displayed.length)

  for (let i = 0; i < displayed.length; i++) {
    const task = displayed[i]
    let node = old.get(task.id)
    if (!node) {
      node = document.createElement('button')
      node.type = 'button'
      node.dataset.id = task.id
      const glyph = document.createElement('span')
      glyph.className = 'key-glyph'
      const lbl = document.createElement('span')
      lbl.className = 'key-label'
      node.append(glyph, lbl)
      rack.append(node)
    }
    const phase = states.indexOf(task.status)
    const isSelected = task.id === selectedId
    const isNext = task.id === nextId
    node.dataset.phase = String(phase)
    node.dataset.selected = isSelected ? 'true' : 'false'
    node.dataset.next = isNext ? 'true' : 'false'
    node.setAttribute('aria-pressed', isSelected ? 'true' : 'false')
    node.setAttribute(
      'aria-label',
      `${task.title}, ${ownerName(project, task)}, ${task.status}${isNext ? ', next handoff' : ''}`
    )
    node.title = `${task.title} (${ownerName(project, task)}, ${task.status})`
    const glyphSize = host.dataset.mode === 'css' ? 22 : 13
    if (node.dataset.glyphKey !== `${task.status}:${glyphSize}`) {
      node.dataset.glyphKey = `${task.status}:${glyphSize}`
      node.firstElementChild.replaceChildren(makeGlyphSvg(task.status, glyphSize))
    }
    node.lastElementChild.textContent = task.title
    node.onclick = ev => {
      relayAudio.playClick()
      if (ev.shiftKey && onQuickCycle) {
        onQuickCycle(task.id)
      } else {
        onSelect?.(task.id)
      }
    }
    node.onkeydown = ev => {
      const buttons = [...rack.querySelectorAll('button')]
      const idx = buttons.indexOf(node)
      if (ev.key === 'ArrowRight') {
        ev.preventDefault()
        const target = buttons[(idx + 1) % buttons.length]
        target?.focus()
        if (target) onSelect?.(target.dataset.id, { silentScroll: true })
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault()
        const target = buttons[(idx - 1 + buttons.length) % buttons.length]
        target?.focus()
        if (target) onSelect?.(target.dataset.id, { silentScroll: true })
      } else if (ev.key === 'Enter') {
        ev.preventDefault()
        onOpen?.(task.id)
      }
    }
    node.onpointerenter = () => setHovered(task.id)
    node.onpointerleave = () => {
      if (hoveredId === task.id) setHovered(null)
    }
    node.onfocus = () => setHovered(task.id)
    node.onblur = () => {
      if (hoveredId === task.id) setHovered(null)
    }
    old.delete(task.id)
  }
  old.forEach(node => node.remove())
  updateCaption()
}

function applyScrollVisuals(value) {
  scrollProgress = reduced.matches ? 0 : Math.max(0, Math.min(1, value))
  const root = document.documentElement
  root.style.setProperty('--pitch', (52 - scrollProgress * 14).toFixed(2) + 'deg')
  root.style.setProperty('--shift', (scrollProgress * 28).toFixed(1) + 'px')
  const meter = document.getElementById('meter')
  const width = meter ? Math.max(0, meter.clientWidth - 4) : 0
  root.style.setProperty('--marker-x', (scrollProgress * width).toFixed(1) + 'px')
  root.style.setProperty('--marker-alpha', scrollProgress > 0.01 ? '1' : '0')
  activeController?.setScroll?.(scrollProgress)
}

function setupScroll(gsap, ScrollTrigger) {
  scrollCleanup?.()
  if (gsap && ScrollTrigger) {
    gsap.registerPlugin(ScrollTrigger)
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const trigger = ScrollTrigger.create({
        start: 0,
        end: () => Math.max(260, window.innerHeight * 0.72),
        scrub: true,
        invalidateOnRefresh: true,
        onUpdate: self => applyScrollVisuals(self.progress)
      })
      applyScrollVisuals(trigger.progress)
      return () => trigger.kill()
    })
    mm.add('(prefers-reduced-motion: reduce)', () => applyScrollVisuals(0))
    scrollCleanup = () => mm.revert()
    return
  }
  let raf = 0
  const tick = () => {
    raf = 0
    applyScrollVisuals(window.scrollY / Math.max(260, window.innerHeight * 0.72))
  }
  const onMove = () => {
    if (!raf) raf = requestAnimationFrame(tick)
  }
  addEventListener('scroll', onMove, { passive: true })
  addEventListener('resize', onMove, { passive: true })
  reduced.addEventListener('change', onMove)
  tick()
  scrollCleanup = () => {
    if (raf) cancelAnimationFrame(raf)
    removeEventListener('scroll', onMove)
    removeEventListener('resize', onMove)
    reduced.removeEventListener('change', onMove)
  }
}

function paletteForTheme(dark) {
  if (dark) {
    return {
      chassis: 0x1b2028,
      chassisSide: 0x14181f,
      chassisEdge: 0x454f5e,
      well: 0x0b0e12,
      screw: 0x5c6676,
      stem: 0x0e1217,
      pending: 0x242a34,
      pendingInk: '#aeb8c6',
      pendingSub: '#7a8494',
      pendingBar: '#4c5564',
      ongoing: 0x353f4e,
      ongoingInk: '#f1f4f8',
      ongoingSub: '#c1cbd8',
      ongoingBar: '#5b82ff',
      done: 0x2450eb,
      doneInk: '#ffffff',
      doneSub: '#edf2ff',
      doneBar: '#dbe6ff',
      accent: 0x5b82ff,
      overdue: '#ff7a7a',
      dueToday: '#f5b942',
      shadowOpacity: 0.56,
      keyLight: 2.6,
      rimLight: 1.55,
      rimColor: 0x9ab8ff,
      hemiSky: 0xdbe6ff,
      hemiGround: 0x090b0f,
      hemiIntensity: 0.55,
      envIntensity: 0.62
    }
  }
  return {
    chassis: 0xcbd2dc,
    chassisSide: 0xb7c0cd,
    chassisEdge: 0x7c8796,
    well: 0x6f7b8c,
    screw: 0x6a7482,
    stem: 0x4a5360,
    pending: 0xe3e8ef,
    pendingInk: '#2f3947',
    pendingSub: '#374151',
    pendingBar: '#707c8e',
    ongoing: 0xf8f9fb,
    ongoingInk: '#0b0e13',
    ongoingSub: '#27303d',
    ongoingBar: '#1e46db',
    done: 0x1e46db,
    doneInk: '#ffffff',
    doneSub: '#eef3ff',
    doneBar: '#dbe6ff',
    accent: 0x1e46db,
    overdue: '#b11d37',
    dueToday: '#875600',
    shadowOpacity: 0.2,
    keyLight: 2.75,
    rimLight: 1.05,
    rimColor: 0xdbe8ff,
    hemiSky: 0xffffff,
    hemiGround: 0x8e99a8,
    hemiIntensity: 0.85,
    envIntensity: 0.44
  }
}

function createBrushedMetalTexture(THREE) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 256, 256)
  // Smooth periodic machined horizontal brush streaks (deterministic, no dithering)
  for (let y = 0; y < 256; y++) {
    const wave = Math.sin(y * 0.65) * 8 + Math.sin(y * 1.9 + 1.1) * 5
    const v = Math.max(96, Math.min(164, Math.round(128 + wave)))
    ctx.fillStyle = `rgb(${v},${v},${v})`
    ctx.fillRect(0, y, 256, 1)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

function createKeycapTexture(THREE, { status, legend, initials, urgency, dark }) {
  const pal = paletteForTheme(dark)
  const w = 256
  const h = 384
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, w, h)

  const ink = status === 'Completed' ? pal.doneInk : status === 'Ongoing' ? pal.ongoingInk : pal.pendingInk
  const sub = status === 'Completed' ? pal.doneSub : status === 'Ongoing' ? pal.ongoingSub : pal.pendingSub
  const bar =
    urgency === 'overdue'
      ? pal.overdue
      : urgency === 'today'
        ? pal.dueToday
        : status === 'Completed'
          ? pal.doneBar
          : status === 'Ongoing'
            ? pal.ongoingBar
            : pal.pendingBar

  // Top owner monogram legend (engraved corner)
  ctx.fillStyle = sub
  ctx.font = '700 26px "IBM Plex Mono", ui-monospace, monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(initials, 26, 26)

  // Subtle recessed inner dish outline
  ctx.strokeStyle = status === 'Completed' ? 'rgba(255,255,255,0.16)' : dark ? 'rgba(255,255,255,0.06)' : 'rgba(11,14,19,0.08)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(14, 14, w - 28, h - 28, 18)
  ctx.stroke()

  // Centered geometric status emblem
  const cx = w / 2
  const cy = h * 0.43
  ctx.strokeStyle = ink
  ctx.fillStyle = ink
  ctx.lineCap = 'square'
  ctx.lineJoin = 'miter'

  if (status === 'Completed') {
    ctx.lineWidth = 17
    ctx.beginPath()
    ctx.moveTo(cx - 44, cy + 4)
    ctx.lineTo(cx - 12, cy + 36)
    ctx.lineTo(cx + 48, cy - 30)
    ctx.stroke()
  } else if (status === 'Ongoing') {
    ctx.lineWidth = 13
    ctx.beginPath()
    ctx.arc(cx, cy, 44, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, 44, -Math.PI / 2, Math.PI / 2)
    ctx.closePath()
    ctx.fill()
  } else {
    ctx.globalAlpha = 0.72
    ctx.lineWidth = 12
    ctx.beginPath()
    ctx.arc(cx, cy, 40, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  // Printed short uppercase task legend
  ctx.fillStyle = sub
  ctx.font = '700 25px "IBM Plex Mono", ui-monospace, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(legend, cx, h - 86, w - 34)

  // Crisp machined bottom detent LED-slit bar
  ctx.fillStyle = bar
  const bw = status === 'Ongoing' || status === 'Completed' || urgency !== 'normal' ? 128 : 56
  const bh = 10
  ctx.beginPath()
  ctx.roundRect((w - bw) / 2, h - 46, bw, bh, 4)
  ctx.fill()

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

function createWebGLRack(THREE, gsap) {
  let renderer
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    })
  } catch {
    return null
  }
  if (!renderer.getContext?.()) {
    renderer.dispose()
    return null
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setClearColor(0x000000, 0)

  const scene3d = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const roomEnv = new THREE.RoomEnvironment()
  const envTarget = pmrem.fromScene(roomEnv, 0.04)
  scene3d.environment = envTarget.texture
  roomEnv.dispose()
  pmrem.dispose()

  const dark0 = isDark()
  const pal0 = paletteForTheme(dark0)
  scene3d.environmentIntensity = pal0.envIntensity

  const preset0 = CAMERA_PRESETS[activePreset] || CAMERA_PRESETS.iso
  const camera = new THREE.OrthographicCamera(-4, 4, 2, -2, 0.1, 45)
  camera.position.set(...preset0.pos)
  const lookTarget = new THREE.Vector3(0, preset0.lookY, 0)
  camera.lookAt(lookTarget)

  const hemi = new THREE.HemisphereLight(pal0.hemiSky, pal0.hemiGround, pal0.hemiIntensity)
  scene3d.add(hemi)

  const keyLight = new THREE.DirectionalLight(0xffffff, pal0.keyLight)
  keyLight.position.set(4.8, 10.2, 5.6)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.radius = 2.8
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 28
  keyLight.shadow.camera.left = -8.2
  keyLight.shadow.camera.right = 8.2
  keyLight.shadow.camera.top = 6.0
  keyLight.shadow.camera.bottom = -6.0
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.02
  scene3d.add(keyLight)

  const rimLight = new THREE.DirectionalLight(pal0.rimColor, pal0.rimLight)
  rimLight.position.set(-5.8, 5.2, -5.0)
  scene3d.add(rimLight)

  // Pointer-tracking & orbiting cobalt specular studio light for living metallic reflections
  const specLight = new THREE.PointLight(pal0.accent, dark0 ? 18 : 8, 16, 1.6)
  specLight.position.set(2.2, 3.2, 3.0)
  scene3d.add(specLight)

  const rackGroup = new THREE.Group()
  rackGroup.rotation.set(preset0.rotX, preset0.rotY, 0)
  scene3d.add(rackGroup)

  const shadowMat = new THREE.ShadowMaterial({ opacity: pal0.shadowOpacity, dithering: false })
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(28, 18), shadowMat)
  shadowPlane.rotation.x = -Math.PI / 2
  shadowPlane.position.y = -0.2
  shadowPlane.receiveShadow = true
  rackGroup.add(shadowPlane)

  // Calibrated industrial drafting plinth rings etched around the chassis
  const dialRingMat = new THREE.MeshBasicMaterial({
    color: dark0 ? 0x3b4a66 : 0x8e9bb0,
    transparent: true,
    opacity: dark0 ? 0.55 : 0.45,
    dithering: false
  })
  const dialAccentMat = new THREE.MeshBasicMaterial({
    color: pal0.accent,
    transparent: true,
    opacity: dark0 ? 0.55 : 0.42,
    dithering: false
  })
  const dialOuterGeo = new THREE.TorusGeometry(3.42, 0.012, 8, 96)
  const dialOuter = new THREE.Mesh(dialOuterGeo, dialRingMat)
  dialOuter.rotation.x = Math.PI / 2
  dialOuter.position.y = -0.195
  rackGroup.add(dialOuter)

  const dialInnerGeo = new THREE.TorusGeometry(2.86, 0.01, 8, 72)
  const dialInner = new THREE.Mesh(dialInnerGeo, dialAccentMat)
  dialInner.rotation.x = Math.PI / 2
  dialInner.position.y = -0.192
  rackGroup.add(dialInner)

  // Expanding geometric shockwave ring triggered on task completion / unlock
  const shockGeo = new THREE.TorusGeometry(0.65, 0.022, 8, 48)
  const shockMat = new THREE.MeshBasicMaterial({
    color: pal0.accent,
    transparent: true,
    opacity: 0,
    dithering: false
  })
  const shockRing = new THREE.Mesh(shockGeo, shockMat)
  shockRing.rotation.x = Math.PI / 2
  shockRing.visible = false
  rackGroup.add(shockRing)

  const brushedTex = createBrushedMetalTexture(THREE)
  const chassisMat = new THREE.MeshStandardMaterial({
    color: pal0.chassis,
    metalness: 0.46,
    roughness: 0.44,
    roughnessMap: brushedTex,
    dithering: false
  })
  const sideMat = new THREE.MeshStandardMaterial({
    color: pal0.chassisSide,
    metalness: 0.52,
    roughness: 0.36,
    dithering: false
  })
  const wellMat = new THREE.MeshStandardMaterial({
    color: pal0.well,
    metalness: 0.16,
    roughness: 0.78,
    dithering: false
  })
  const screwMat = new THREE.MeshStandardMaterial({
    color: pal0.screw,
    metalness: 0.72,
    roughness: 0.28,
    dithering: false
  })
  const stemMat = new THREE.MeshStandardMaterial({
    color: pal0.stem,
    metalness: 0.1,
    roughness: 0.65,
    dithering: false
  })
  const edgeMat = new THREE.LineBasicMaterial({
    color: pal0.chassisEdge,
    transparent: true,
    opacity: 0.68,
    dithering: false
  })
  const accentMat = new THREE.MeshStandardMaterial({
    color: pal0.accent,
    metalness: 0.18,
    roughness: 0.26,
    emissive: pal0.accent,
    emissiveIntensity: dark0 ? 0.35 : 0.1,
    dithering: false
  })
  const collarMat = new THREE.MeshBasicMaterial({ color: pal0.accent, dithering: false })
  const keyEdgeMat = new THREE.LineBasicMaterial({
    color: dark0 ? 0x8ea0ba : 0x7c8796,
    transparent: true,
    opacity: dark0 ? 0.24 : 0.44,
    dithering: false
  })

  const nextTickGeo = new THREE.RoundedBoxGeometry(0.62, 0.06, 0.1, 2, 0.02)
  const nextTick = new THREE.Mesh(nextTickGeo, accentMat)
  nextTick.visible = false
  rackGroup.add(nextTick)

  // Embedded recessed front-lip live fiber-optic progress lightbar
  const barTrackMat = new THREE.MeshBasicMaterial({
    color: dark0 ? 0x1e2532 : 0xaab4c4,
    dithering: false
  })
  const barFillMat = new THREE.MeshBasicMaterial({
    color: pal0.accent,
    dithering: false
  })
  const barTrackGeo = new THREE.BoxGeometry(1, 0.036, 0.028)
  const barTrack = new THREE.Mesh(barTrackGeo, barTrackMat)
  const barFillGeo = new THREE.BoxGeometry(1, 0.04, 0.036)
  const barFill = new THREE.Mesh(barFillGeo, barFillMat)
  rackGroup.add(barTrack, barFill)
  let currentRatio = 0
  let currentBarSpan = 3.2

  const chassisGroup = new THREE.Group()
  rackGroup.add(chassisGroup)
  const keysGroup = new THREE.Group()
  rackGroup.add(keysGroup)

  const KEY_W = 0.96
  const KEY_D = 1.5
  const KEY_H = 0.42
  const GAP = 0.16
  const STEP = KEY_W + GAP

  const sharedStemGeo = new THREE.BoxGeometry(KEY_W - 0.18, 0.36, KEY_D - 0.22)
  const sharedKeyGeo = new THREE.RoundedBoxGeometry(KEY_W, KEY_H, KEY_D, 4, 0.07)
  const sharedCapGeo = new THREE.PlaneGeometry(KEY_W - 0.1, KEY_D - 0.1)
  const sharedEdgeGeo = new THREE.EdgesGeometry(sharedKeyGeo, 32)
  const sharedCollarGeo = new THREE.RoundedBoxGeometry(KEY_W + 0.12, 0.065, KEY_D + 0.12, 2, 0.024)
  const screwGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.03, 6)

  const textureCache = new Map()
  const slots = new Map()
  let currentChassisSpan = 0
  let disposed = false
  let visible = true
  let dirty = true
  let rafId = 0
  let pressedId = null
  let dragOrbitX = 0
  let dragOrbitY = 0
  let baseRotX = preset0.rotX
  let baseRotY = preset0.rotY
  let pointerTiltX = 0
  let pointerTiltY = 0
  let idleTime = 0
  let lastTickMs = performance.now()
  let zoomScale = preset0.scale

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()

  function getTex(opts) {
    const k = `${opts.status}|${opts.legend}|${opts.initials}|${opts.urgency}|${opts.dark ? 1 : 0}`
    let tex = textureCache.get(k)
    if (!tex) {
      if (textureCache.size > 48) {
        const firstKey = textureCache.keys().next().value
        textureCache.get(firstKey)?.dispose()
        textureCache.delete(firstKey)
      }
      tex = createKeycapTexture(THREE, opts)
      textureCache.set(k, tex)
    }
    return tex
  }

  function updateRigRotation() {
    const scrollX = activePreset === 'top' ? 0 : scrollProgress * 0.14
    const scrollY = activePreset === 'iso' ? scrollProgress * 0.18 : 0
    rackGroup.rotation.x = THREE.MathUtils.clamp(baseRotX + dragOrbitX + pointerTiltX + scrollX, -0.35, 0.48)
    rackGroup.rotation.y = THREE.MathUtils.clamp(baseRotY + dragOrbitY + pointerTiltY + scrollY, -0.78, 0.78)
  }

  function requestRender() {
    dirty = true
  }

  function tickLoop(nowMs) {
    if (disposed) return
    rafId = requestAnimationFrame(tickLoop)
    if (!visible || document.hidden) {
      lastTickMs = nowMs
      return
    }
    const dt = Math.min(0.05, (nowMs - lastTickMs) / 1000)
    lastTickMs = nowMs

    if (!reduced.matches) {
      idleTime += dt
      // Living studio rim & orbiting specular light so metallic bevels breathe smoothly
      rimLight.position.x = -5.8 + Math.sin(idleTime * 0.55) * 1.4
      rimLight.position.z = -5.0 + Math.cos(idleTime * 0.42) * 1.1
      specLight.position.x = Math.sin(idleTime * 0.72) * 2.8 + pointerTiltY * 28
      specLight.position.z = 2.6 + Math.cos(idleTime * 0.54) * 1.1 - pointerTiltX * 18
      dialOuter.rotation.z = idleTime * 0.045
      dialInner.rotation.z = -idleTime * 0.075
      dirty = true
    }

    if (dirty) {
      dirty = false
      updateRigRotation()
      renderer.render(scene3d, camera)
    }
  }
  rafId = requestAnimationFrame(tickLoop)

  function disposeGroupChildren(group) {
    while (group.children.length) {
      const child = group.children.pop()
      child.geometry?.dispose?.()
      if (child.isInstancedMesh) child.dispose()
    }
  }

  function rebuildChassis(count) {
    const n = Math.max(1, count)
    const span = n * KEY_W + (n - 1) * GAP
    const chassisW = Math.max(3.8, span + 0.88)
    const chassisD = KEY_D + 0.82
    if (Math.abs(chassisW - currentChassisSpan) < 0.001) return
    currentChassisSpan = chassisW

    disposeGroupChildren(chassisGroup)

    // Lower dark anodized plinth
    const plinthGeo = new THREE.RoundedBoxGeometry(chassisW - 0.14, 0.14, chassisD - 0.14, 2, 0.03)
    const plinth = new THREE.Mesh(plinthGeo, sideMat)
    plinth.position.y = -0.12
    plinth.castShadow = true
    plinth.receiveShadow = true
    chassisGroup.add(plinth)

    // Main brushed deck body
    const baseGeo = new THREE.RoundedBoxGeometry(chassisW, 0.22, chassisD, 3, 0.055)
    const base = new THREE.Mesh(baseGeo, chassisMat)
    base.position.y = 0.02
    base.castShadow = true
    base.receiveShadow = true
    chassisGroup.add(base)

    const baseEdges = new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo, 28), edgeMat)
    baseEdges.position.copy(base.position)
    chassisGroup.add(baseEdges)

    // Recessed inner switch well
    const wellW = chassisW - 0.42
    const wellD = chassisD - 0.44
    const wellGeo = new THREE.BoxGeometry(wellW, 0.045, wellD)
    const well = new THREE.Mesh(wellGeo, wellMat)
    well.position.y = 0.14
    well.receiveShadow = true
    chassisGroup.add(well)

    // Raised machined perimeter bezel rails
    const railH = 0.18
    const railT = 0.21
    const fbGeo = new THREE.RoundedBoxGeometry(chassisW, railH, railT, 2, 0.03)
    const front = new THREE.Mesh(fbGeo, chassisMat)
    front.position.set(0, 0.18, (chassisD - railT) / 2)
    front.castShadow = true
    front.receiveShadow = true
    const back = new THREE.Mesh(fbGeo.clone(), chassisMat)
    back.position.set(0, 0.18, -(chassisD - railT) / 2)
    back.castShadow = true
    back.receiveShadow = true
    chassisGroup.add(front, back)

    const sideGeo = new THREE.RoundedBoxGeometry(railT, railH, wellD + 0.02, 2, 0.03)
    const left = new THREE.Mesh(sideGeo, sideMat)
    left.position.set(-(chassisW - railT) / 2, 0.18, 0)
    left.castShadow = true
    left.receiveShadow = true
    const right = new THREE.Mesh(sideGeo.clone(), sideMat)
    right.position.set((chassisW - railT) / 2, 0.18, 0)
    right.castShadow = true
    right.receiveShadow = true
    chassisGroup.add(left, right)

    // 4 instanced machined hex corner fasteners
    const screws = new THREE.InstancedMesh(screwGeo.clone(), screwMat, 4)
    const dummy = new THREE.Object3D()
    const sx = chassisW / 2 - 0.14
    const sz = chassisD / 2 - 0.11
    ;[
      [-sx, 0.275, -sz],
      [sx, 0.275, -sz],
      [-sx, 0.275, sz],
      [sx, 0.275, sz]
    ].forEach(([x, y, z], idx) => {
      dummy.position.set(x, y, z)
      dummy.updateMatrix()
      screws.setMatrixAt(idx, dummy.matrix)
    })
    screws.instanceMatrix.needsUpdate = true
    chassisGroup.add(screws)

    nextTick.position.set(0, 0.28, (chassisD - railT) / 2)
    currentBarSpan = Math.max(2.2, chassisW - 0.56)
    const frontZ = chassisD / 2 + 0.008
    barTrack.scale.x = currentBarSpan
    barTrack.position.set(0, 0.06, frontZ)
    barFill.position.set(-currentBarSpan * 0.5 * (1 - currentRatio), 0.06, frontZ + 0.006)
    barFill.scale.x = Math.max(0.001, currentBarSpan * currentRatio)
    barFill.visible = currentRatio > 0.001
    const dialScale = Math.max(0.72, chassisW / 6.2)
    dialOuter.scale.set(dialScale, dialScale, 1)
    dialInner.scale.set(dialScale, dialScale, 1)
    fitCamera()
  }

  function fitCamera() {
    const rect = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width))
    const h = Math.max(1, Math.round(rect.height))
    renderer.setSize(w, h, false)
    const aspect = w / h

    const padX = activePreset === 'iso' ? 1.18 : 1.08
    const neededW = (currentChassisSpan * padX + 1.1) / zoomScale
    const neededH = (activePreset === 'top' ? 3.55 : 3.35) / zoomScale
    let frustumH = neededH
    if (frustumH * aspect < neededW) {
      frustumH = neededW / aspect
    }
    const frustumW = frustumH * aspect
    camera.left = -frustumW / 2
    camera.right = frustumW / 2
    camera.top = frustumH / 2
    camera.bottom = -frustumH / 2
    camera.lookAt(lookTarget)
    camera.updateProjectionMatrix()
    requestRender()
  }

  function targetY(slot) {
    let base = slot.status === 'Ongoing' ? 0.62 : slot.status === 'Completed' ? 0.34 : 0.21
    if (slot.id === latestState.selectedId) base += 0.055
    if (slot.id === hoveredId) base += 0.095
    if (slot.id === pressedId) base -= 0.095
    return base
  }

  function targetColorHex(status, dark) {
    const p = paletteForTheme(dark)
    if (status === 'Completed') return p.done
    if (status === 'Ongoing') return p.ongoing
    return p.pending
  }

  function animateSlot(slot, immediate = false) {
    const dark = isDark()
    const dur = immediate || reduced.matches ? 0 : 0.34
    const y = targetY(slot)
    const tilt = slot.id === pressedId ? 0.05 : slot.id === hoveredId ? -0.025 : 0
    const col = new THREE.Color(targetColorHex(slot.status, dark))

    if (gsap && dur > 0) {
      gsap.to(slot.group.position, { y, duration: dur, ease: 'power3.out', overwrite: 'auto', onUpdate: requestRender })
      gsap.to(slot.group.rotation, { x: tilt, duration: 0.15, ease: 'power2.out', overwrite: 'auto', onUpdate: requestRender })
      gsap.to(slot.bodyMat.color, { r: col.r, g: col.g, b: col.b, duration: 0.26, ease: 'power2.out', overwrite: 'auto', onUpdate: requestRender })
    } else {
      slot.group.position.y = y
      slot.group.rotation.x = tilt
      slot.bodyMat.color.copy(col)
    }
    slot.bodyMat.roughness = slot.status === 'Pending' ? 0.66 : slot.status === 'Ongoing' ? 0.24 : 0.28
    slot.bodyMat.metalness = slot.status === 'Pending' ? 0.12 : 0.2
    slot.bodyMat.clearcoat = slot.status === 'Completed' ? 0.5 : slot.status === 'Ongoing' ? 0.3 : 0.08
    slot.bodyMat.clearcoatRoughness = 0.18
    slot.collar.visible = slot.id === latestState.selectedId
    requestRender()
  }

  function sync(state, immediate = false) {
    const tasks = state.project ? state.project.tasks.slice(0, MAX_KEYS) : []
    const dark = isDark()
    rebuildChassis(tasks.length)

    const n = tasks.length
    const span = n > 0 ? n * KEY_W + (n - 1) * GAP : 0
    const keep = new Set(tasks.map(t => t.id))

    for (const [id, slot] of slots.entries()) {
      if (!keep.has(id)) {
        gsap?.killTweensOf(slot.group.position)
        gsap?.killTweensOf(slot.group.rotation)
        gsap?.killTweensOf(slot.bodyMat.color)
        keysGroup.remove(slot.group)
        slot.bodyMat.dispose()
        slot.capMat.dispose()
        slots.delete(id)
      }
    }

    let nextX = null
    for (let i = 0; i < n; i++) {
      const task = tasks[i]
      const x = -span / 2 + KEY_W / 2 + i * STEP
      const urgency =
        task.status !== 'Completed' && state.today
          ? task.due < state.today
            ? 'overdue'
            : task.due === state.today
              ? 'today'
              : 'normal'
          : 'normal'
      const legend = shortLegend(task.title)
      const initials = ownerInitials(ownerName(state.project, task))

      let slot = slots.get(task.id)
      let isNew = false
      if (!slot) {
        isNew = true
        const group = new THREE.Group()
        const stem = new THREE.Mesh(sharedStemGeo, stemMat)
        stem.position.y = -KEY_H / 2 - 0.08
        group.add(stem)

        const bodyMat = new THREE.MeshPhysicalMaterial({
          color: targetColorHex(task.status, dark),
          metalness: 0.16,
          roughness: 0.34,
          clearcoat: 0.25,
          clearcoatRoughness: 0.18,
          dithering: false
        })
        const body = new THREE.Mesh(sharedKeyGeo, bodyMat)
        body.castShadow = true
        body.receiveShadow = true
        body.userData.taskId = task.id
        group.add(body)

        const edges = new THREE.LineSegments(sharedEdgeGeo, keyEdgeMat)
        group.add(edges)

        const capMat = new THREE.MeshBasicMaterial({
          map: getTex({ status: task.status, legend, initials, urgency, dark }),
          transparent: true,
          dithering: false
        })
        const cap = new THREE.Mesh(sharedCapGeo, capMat)
        cap.rotation.x = -Math.PI / 2
        cap.position.y = KEY_H / 2 + 0.004
        cap.userData.taskId = task.id
        group.add(cap)

        const collar = new THREE.Mesh(sharedCollarGeo, collarMat)
        collar.position.y = -KEY_H / 2 + 0.03
        collar.visible = false
        group.add(collar)

        group.position.set(x, 0.2, 0)
        keysGroup.add(group)
        slot = { id: task.id, group, body, bodyMat, capMat, collar, status: task.status, texKey: '' }
        slots.set(task.id, slot)
      }

      slot.status = task.status
      const texKey = `${task.status}|${legend}|${initials}|${urgency}|${dark ? 1 : 0}`
      if (slot.texKey !== texKey) {
        slot.texKey = texKey
        slot.capMat.map = getTex({ status: task.status, legend, initials, urgency, dark })
        slot.capMat.needsUpdate = true
      }

      if (gsap && !immediate && !isNew && !reduced.matches) {
        gsap.to(slot.group.position, { x, duration: 0.3, ease: 'power3.out', overwrite: 'auto', onUpdate: requestRender })
      } else {
        slot.group.position.x = x
      }
      animateSlot(slot, immediate || isNew)

      if (task.id === state.nextId) nextX = x
    }

    if (nextX !== null) {
      nextTick.visible = true
      if (gsap && !immediate && !reduced.matches) {
        gsap.to(nextTick.position, { x: nextX, duration: 0.32, ease: 'power3.out', overwrite: 'auto', onUpdate: requestRender })
      } else {
        nextTick.position.x = nextX
      }
    } else {
      nextTick.visible = false
    }

    // Sync embedded front-lip live progress lightbar to exact stored ratio
    const allTasks = state.project ? state.project.tasks : []
    const doneCount = allTasks.filter(t => t.status === 'Completed').length
    const nextRatio = allTasks.length ? doneCount / allTasks.length : 0
    const frontZ = (KEY_D + 0.82) / 2 + 0.014
    const applyBar = r => {
      currentRatio = r
      barFill.visible = r > 0.001
      barFill.scale.x = Math.max(0.001, currentBarSpan * r)
      barFill.position.set(-currentBarSpan * 0.5 * (1 - r), 0.06, frontZ)
    }
    if (gsap && !immediate && !reduced.matches) {
      const p = { r: currentRatio }
      gsap.to(p, { r: nextRatio, duration: 0.42, ease: 'power3.out', onUpdate: () => { applyBar(p.r); requestRender() } })
    } else {
      applyBar(nextRatio)
    }
    requestRender()
  }

  function applyTheme() {
    const dark = isDark()
    const p = paletteForTheme(dark)
    chassisMat.color.setHex(p.chassis)
    sideMat.color.setHex(p.chassisSide)
    wellMat.color.setHex(p.well)
    screwMat.color.setHex(p.screw)
    stemMat.color.setHex(p.stem)
    edgeMat.color.setHex(p.chassisEdge)
    accentMat.color.setHex(p.accent)
    accentMat.emissive.setHex(p.accent)
    accentMat.emissiveIntensity = dark ? 0.35 : 0.1
    collarMat.color.setHex(p.accent)
    shadowMat.opacity = p.shadowOpacity
    keyLight.intensity = p.keyLight
    rimLight.intensity = p.rimLight
    rimLight.color.setHex(p.rimColor)
    specLight.color.setHex(p.accent)
    specLight.intensity = dark ? 18 : 8
    dialRingMat.color.setHex(dark ? 0x3b4a66 : 0x8e9bb0)
    dialRingMat.opacity = dark ? 0.55 : 0.45
    dialAccentMat.color.setHex(p.accent)
    shockMat.color.setHex(p.accent)
    barTrackMat.color.setHex(dark ? 0x1e2532 : 0xaab4c4)
    barFillMat.color.setHex(p.accent)
    hemi.color.setHex(p.hemiSky)
    hemi.groundColor.setHex(p.hemiGround)
    hemi.intensity = p.hemiIntensity
    scene3d.environmentIntensity = p.envIntensity
    keyEdgeMat.color.setHex(dark ? 0x8ea0ba : 0x7c8796)
    keyEdgeMat.opacity = dark ? 0.24 : 0.44
    sync(latestState, true)
  }

  function setCameraPreset(name, immediate = false) {
    const preset = CAMERA_PRESETS[name] || CAMERA_PRESETS.iso
    activePreset = name
    zoomScale = preset.scale
    const dur = immediate || reduced.matches ? 0 : 0.48
    if (gsap && dur > 0) {
      const proxy = { rx: baseRotX, ry: baseRotY, ox: dragOrbitX, oy: dragOrbitY, px: camera.position.x, py: camera.position.y, pz: camera.position.z, ly: lookTarget.y }
      gsap.to(proxy, {
        rx: preset.rotX,
        ry: preset.rotY,
        ox: 0,
        oy: 0,
        px: preset.pos[0],
        py: preset.pos[1],
        pz: preset.pos[2],
        ly: preset.lookY,
        duration: dur,
        ease: 'power3.out',
        overwrite: 'auto',
        onUpdate: () => {
          baseRotX = proxy.rx
          baseRotY = proxy.ry
          dragOrbitX = proxy.ox
          dragOrbitY = proxy.oy
          camera.position.set(proxy.px, proxy.py, proxy.pz)
          lookTarget.y = proxy.ly
          fitCamera()
        }
      })
    } else {
      baseRotX = preset.rotX
      baseRotY = preset.rotY
      dragOrbitX = 0
      dragOrbitY = 0
      camera.position.set(...preset.pos)
      lookTarget.y = preset.lookY
      fitCamera()
    }
  }

  function tapPulse(index = null) {
    if (reduced.matches || !slots.size) return
    const list = [...slots.values()]
    const target = index !== null ? list[Math.abs(index) % list.length] : list[Math.floor(Math.random() * list.length)]
    if (!target) return
    const rest = targetY(target)
    if (gsap) {
      gsap.to(target.group.position, {
        y: rest - 0.1,
        duration: 0.06,
        yoyo: true,
        repeat: 1,
        ease: 'power2.inOut',
        overwrite: 'auto',
        onUpdate: requestRender
      })
    }
  }

  function pickTaskId(ev) {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera)
    const meshes = []
    for (const s of slots.values()) meshes.push(s.body)
    const hits = raycaster.intersectObjects(meshes, false)
    return hits[0]?.object?.userData?.taskId || null
  }

  let dragging = false
  let dragStartX = 0
  let dragStartY = 0
  let dragMoved = false

  const onPointerMove = ev => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width && rect.height && !reduced.matches) {
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      const ny = ((ev.clientY - rect.top) / rect.height) * 2 - 1
      pointerTiltY = nx * 0.055
      pointerTiltX = ny * 0.03
      requestRender()
    }
    if (dragging) {
      const dx = ev.clientX - dragStartX
      const dy = ev.clientY - dragStartY
      if (Math.hypot(dx, dy) > 5) dragMoved = true
      if (dragMoved) {
        dragOrbitY = THREE.MathUtils.clamp(dragOrbitY + dx * 0.0045, -0.5, 0.5)
        dragOrbitX = THREE.MathUtils.clamp(dragOrbitX + dy * 0.0035, -0.25, 0.25)
        dragStartX = ev.clientX
        dragStartY = ev.clientY
        pressedId = null
        canvas.classList.add('is-dragging')
        requestRender()
        return
      }
    }
    const hit = pickTaskId(ev)
    canvas.style.cursor = hit ? 'pointer' : 'grab'
    setHovered(hit)
  }

  const onPointerDown = ev => {
    if (ev.button !== 0) return
    dragging = true
    dragMoved = false
    dragStartX = ev.clientX
    dragStartY = ev.clientY
    const hit = pickTaskId(ev)
    pressedId = hit
    if (hit && slots.has(hit)) animateSlot(slots.get(hit), false)
    try {
      canvas.setPointerCapture(ev.pointerId)
    } catch {}
  }

  const onPointerUp = ev => {
    const wasPressed = pressedId
    const wasMoved = dragMoved
    dragging = false
    dragMoved = false
    pressedId = null
    canvas.classList.remove('is-dragging')
    try {
      canvas.releasePointerCapture(ev.pointerId)
    } catch {}
    if (wasPressed && slots.has(wasPressed)) animateSlot(slots.get(wasPressed), false)
    if (!wasMoved && wasPressed) {
      const hit = pickTaskId(ev)
      if (hit === wasPressed) {
        relayAudio.playClick()
        if (ev.shiftKey && latestState.onQuickCycle) latestState.onQuickCycle(hit)
        else latestState.onSelect?.(hit)
      }
    }
  }

  const onPointerLeave = () => {
    pointerTiltX = 0
    pointerTiltY = 0
    if (!dragging) {
      const was = pressedId
      pressedId = null
      if (was && slots.has(was)) animateSlot(slots.get(was), false)
      setHovered(null)
    }
    requestRender()
  }

  const onDblClick = () => setCameraPreset('iso')

  const onContextLost = ev => {
    ev.preventDefault()
    host.dataset.mode = 'css'
    dispose()
    activeController = null
    renderAccessibleRack()
  }

  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
  canvas.addEventListener('pointerleave', onPointerLeave)
  canvas.addEventListener('dblclick', onDblClick)
  canvas.addEventListener('webglcontextlost', onContextLost)

  const ro = new ResizeObserver(() => fitCamera())
  ro.observe(host)
  ro.observe(canvas)

  const io = new IntersectionObserver(entries => {
    visible = Boolean(entries[0]?.isIntersecting)
    if (visible) requestRender()
  }, { rootMargin: '400px 0px' })
  io.observe(host)

  const onVis = () => {
    if (!document.hidden) requestRender()
  }
  document.addEventListener('visibilitychange', onVis)

  function dispose() {
    if (disposed) return
    disposed = true
    if (rafId) cancelAnimationFrame(rafId)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('pointercancel', onPointerUp)
    canvas.removeEventListener('pointerleave', onPointerLeave)
    canvas.removeEventListener('dblclick', onDblClick)
    canvas.removeEventListener('webglcontextlost', onContextLost)
    document.removeEventListener('visibilitychange', onVis)
    ro.disconnect()
    io.disconnect()
    for (const s of slots.values()) {
      gsap?.killTweensOf(s.group.position)
      gsap?.killTweensOf(s.group.rotation)
      gsap?.killTweensOf(s.bodyMat.color)
      s.bodyMat.dispose()
      s.capMat.dispose()
    }
    slots.clear()
    disposeGroupChildren(chassisGroup)
    for (const tex of textureCache.values()) tex.dispose()
    textureCache.clear()
    brushedTex.dispose()
    gsap?.killTweensOf(nextTick.position)
    keyLight.shadow.map?.dispose?.()
    sharedStemGeo.dispose()
    sharedKeyGeo.dispose()
    sharedCapGeo.dispose()
    sharedEdgeGeo.dispose()
    sharedCollarGeo.dispose()
    screwGeo.dispose()
    nextTickGeo.dispose()
    shadowPlane.geometry.dispose()
    shadowMat.dispose()
    dialOuterGeo.dispose()
    dialInnerGeo.dispose()
    dialRingMat.dispose()
    dialAccentMat.dispose()
    shockGeo.dispose()
    shockMat.dispose()
    barTrackGeo.dispose()
    barFillGeo.dispose()
    barTrackMat.dispose()
    barFillMat.dispose()
    chassisMat.dispose()
    sideMat.dispose()
    wellMat.dispose()
    screwMat.dispose()
    stemMat.dispose()
    edgeMat.dispose()
    accentMat.dispose()
    collarMat.dispose()
    keyEdgeMat.dispose()
    envTarget.dispose()
    renderer.dispose()
  }

    return {
      sync,
      applyTheme,
      fitCamera,
      setCameraPreset,
      tapPulse,
      celebrateKey(taskId) {
        if (reduced.matches || !gsap) return
        const slot = slots.get(taskId)
        const x = slot ? slot.group.position.x : 0
        shockRing.position.set(x, 0.36, 0)
        shockRing.scale.set(0.65, 0.65, 1)
        shockMat.opacity = 0.92
        shockRing.visible = true
        gsap.killTweensOf(shockRing.scale)
        gsap.killTweensOf(shockMat)
        gsap.to(shockRing.scale, { x: 2.9, y: 2.9, duration: 0.62, ease: 'power3.out', onUpdate: requestRender })
        gsap.to(shockMat, {
          opacity: 0,
          duration: 0.62,
          ease: 'power2.out',
          onUpdate: requestRender,
          onComplete: () => { shockRing.visible = false }
        })
      },
      unlockCascade() {
        if (reduced.matches || !gsap || !slots.size) return
        const list = [...slots.values()]
        list.forEach((slot, idx) => {
          const rest = targetY(slot)
          gsap.fromTo(
            slot.group.position,
            { y: rest },
            {
              y: Math.max(0.08, rest - 0.16),
              duration: 0.1,
              delay: idx * 0.04,
              yoyo: true,
              repeat: 1,
              ease: 'power2.inOut',
              onUpdate: requestRender
            }
          )
        })
      },
      setExternalHover(taskId) {
        setHovered(taskId || null)
      },
      setScroll: () => requestRender(),
      setHovered: () => {
        for (const s of slots.values()) animateSlot(s, false)
      },
      dispose
    }
}

function ensureEnhanced() {
  if (bootPromise) return bootPromise
  tornDown = false
  bootPromise = (async () => {
    let gsap = null
    let ScrollTrigger = null
    try {
      const mod = await import('./vendor/gsap.mjs')
      gsap = mod.gsap
      ScrollTrigger = mod.ScrollTrigger
      gsapModule = mod
    } catch {
      gsap = null
    }
    if (tornDown) return
    setupScroll(gsap, ScrollTrigger)

    if (forceNo3D) {
      host.dataset.mode = 'css'
      renderAccessibleRack()
      return
    }

    let ctrl = null
    try {
      const THREE = await import('./vendor/three.mjs')
      if (tornDown) return
      ctrl = createWebGLRack(THREE, gsap)
      if (ctrl) {
        if (tornDown) {
          ctrl.dispose()
          return
        }
        activeController = ctrl
        host.dataset.mode = 'webgl'
        renderAccessibleRack()
        ctrl.sync(latestState, true)
        requestAnimationFrame(() => ctrl.fitCamera())
      }
    } catch {
      ctrl?.dispose?.()
      host.dataset.mode = 'css'
      renderAccessibleRack()
    }
  })()
  return bootPromise
}

const onThemeChange = () => activeController?.applyTheme?.()
const themeObserver = new MutationObserver(onThemeChange)
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
lightMedia.addEventListener('change', onThemeChange)
addEventListener('pagehide', ev => {
  if (!ev.persisted) destroyScene()
})
addEventListener('pageshow', ev => {
  if (ev.persisted && !activeController) {
    bootPromise = null
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    lightMedia.addEventListener('change', onThemeChange)
    ensureEnhanced()
  }
})

export function scene(project, options = {}) {
  if (typeof options === 'function') {
    latestState = { ...latestState, project, onSelect: options }
  } else {
    latestState = {
      project,
      selectedId: options.selectedId ?? null,
      nextId: options.nextId ?? null,
      today: options.today ?? '',
      onSelect: options.onSelect ?? latestState.onSelect,
      onOpen: options.onOpen ?? latestState.onOpen,
      onQuickCycle: options.onQuickCycle ?? latestState.onQuickCycle,
      captionEl: options.captionEl ?? latestState.captionEl
    }
  }
  renderAccessibleRack()
  if (activeController) {
    activeController.sync(latestState, Boolean(options.immediate))
  } else {
    ensureEnhanced()
  }
}

export function mountConsoleInto(container, preset = null, immediate = false) {
  if (container && host.parentElement !== container) {
    container.append(host)
  }
  if (preset) activePreset = preset
  if (activeController) {
    if (preset) activeController.setCameraPreset(preset, immediate)
    requestAnimationFrame(() => activeController?.fitCamera?.())
  }
  gsapModule?.ScrollTrigger?.refresh?.()
}

export function setConsoleCamera(preset, immediate = false) {
  activePreset = preset
  activeController?.setCameraPreset?.(preset, immediate)
}

export function pulseConsoleKey(index = null) {
  activeController?.tapPulse?.(index)
}

export function celebrateConsoleKey(taskId) {
  activeController?.celebrateKey?.(taskId)
}

export function cascadeConsoleUnlock() {
  activeController?.unlockCascade?.()
}

export function hoverConsoleKey(taskId) {
  activeController?.setExternalHover?.(taskId)
}

export function getGsap() {
  return gsapModule
}

export function destroyScene() {
  tornDown = true
  bootPromise = null
  scrollCleanup?.()
  scrollCleanup = null
  activeController?.dispose?.()
  activeController = null
  themeObserver.disconnect()
  lightMedia.removeEventListener('change', onThemeChange)
  relayAudio.dispose()
}
