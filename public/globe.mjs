// Interactive 3D Continental Dotted Earth Globe with glowing Fresnel atmosphere,
// arching great-circle arcs with traveling tracer pulses, floating city/task pills,
// and silky 360-degree inertial drag-to-orbit. 100% offline, zero external assets.

const DEG = Math.PI / 180
const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Compact accurate world continent polygons [lon, lat] for dot-matrix landmass sampling
const LAND_POLYGONS = [
  // North America
  [[-166,65],[-160,70],[-140,70],[-124,70],[-98,69],[-80,63],[-64,60],[-56,52],[-66,44],[-70,41],[-76,35],[-81,25],[-83,30],[-90,29],[-97,26],[-97,19],[-88,21],[-84,10],[-78,8],[-84,9],[-92,15],[-105,20],[-112,28],[-117,32],[-124,41],[-125,49],[-136,57],[-152,60],[-162,56]],
  // Greenland
  [[-52,60],[-42,60],[-20,70],[-18,81],[-46,83],[-64,77],[-56,68]],
  // South America
  [[-78,9],[-70,12],[-60,8],[-50,1],[-35,-6],[-38,-14],[-41,-22],[-52,-33],[-62,-40],[-67,-54],[-73,-53],[-74,-40],[-71,-18],[-81,-5],[-79,2]],
  // Europe
  [[-9,37],[-9,43],[-2,43],[-5,48],[2,51],[8,54],[10,58],[5,61],[14,68],[28,71],[42,67],[58,68],[60,55],[46,48],[38,45],[29,41],[24,37],[16,40],[13,45],[8,44],[3,42],[-5,36]],
  // UK & Ireland
  [[-6,50],[1,51],[0,58],[-6,58],[-9,52]],
  // Africa
  [[-17,15],[-13,28],[-6,36],[10,37],[12,33],[25,32],[33,31],[43,12],[51,11],[41,-2],[40,-16],[33,-26],[20,-35],[15,-27],[12,-6],[9,4],[-8,5],[-16,11]],
  // Madagascar
  [[44,-25],[49,-25],[50,-13],[44,-16]],
  // Asia & India (detailed Indian peninsula, Arabia, China, Siberia, SE Asia)
  [[27,41],[40,42],[48,40],[55,46],[60,55],[60,68],[80,73],[110,74],[145,71],[176,66],[162,59],[142,54],[136,44],[129,35],[121,39],[122,31],[119,23],[108,21],[109,12],[103,2],[99,8],[96,17],[90,22],[85,20],[80,12],[77,8],[72,20],[68,24],[62,25],[56,26],[50,29],[58,22],[52,15],[44,13],[36,28],[35,36]],
  // Sri Lanka
  [[79.5,9.5],[81.8,8],[81,6],[79.8,7]],
  // Japan
  [[130,31],[136,34],[141,38],[145,44],[140,42],[135,36]],
  // Indonesia / Sumatra / Java / Borneo / Philippines
  [[96,5],[105,-6],[115,-8],[114,-6],[102,0]],
  [[109,1],[118,5],[118,-3],[111,-3]],
  [[120,18],[126,10],[124,6],[120,13]],
  // Papua New Guinea
  [[132,-2],[148,-6],[150,-10],[138,-8]],
  // Australia
  [[114,-22],[122,-17],[131,-12],[136,-12],[142,-11],[149,-20],[153,-28],[150,-37],[140,-38],[132,-32],[122,-34],[115,-34],[113,-26]],
  // New Zealand
  [[167,-46],[174,-41],[178,-37],[172,-35],[167,-44]],
  // Antarctica
  [[-180,-72],[-120,-73],[-60,-64],[-20,-71],[40,-68],[110,-67],[170,-72],[180,-74],[180,-88],[-180,-88]]
]

function pointInPoly(lon, lat, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1]
    const xj = poly[j][0], yj = poly[j][1]
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

function isLand(lon, lat) {
  for (let i = 0; i < LAND_POLYGONS.length; i++) {
    if (pointInPoly(lon, lat, LAND_POLYGONS[i])) return true
  }
  return false
}

function latLonToVec(lat, lon) {
  const phi = (90 - lat) * DEG
  const theta = (lon + 180) * DEG
  return {
    x: -Math.sin(phi) * Math.cos(theta),
    y: Math.cos(phi),
    z: Math.sin(phi) * Math.sin(theta)
  }
}

// Precompute crisp latitude-row dotted continental mesh once per module load
const LAND_DOTS = (() => {
  const dots = []
  const latStep = 2.75
  for (let lat = -82; lat <= 82; lat += latStep) {
    const cosLat = Math.max(0.14, Math.cos(lat * DEG))
    const count = Math.max(8, Math.round(138 * cosLat))
    for (let i = 0; i < count; i++) {
      const lon = -180 + (i / count) * 360
      if (isLand(lon, lat)) {
        dots.push(latLonToVec(lat, lon))
      }
    }
  }
  return dots
})()

const SHOWCASE_NODES = [
  { id: 'blr', label: 'Bengaluru', lat: 12.97, lon: 77.59, tone: 'primary' },
  { id: 'del', label: 'Delhi NCR', lat: 28.61, lon: 77.21, tone: 'accent' },
  { id: 'sin', label: 'Singapore', lat: 1.35, lon: 103.82, tone: 'global' },
  { id: 'dxb', label: 'Dubai', lat: 25.2, lon: 55.27, tone: 'global' },
  { id: 'tyo', label: 'Tokyo', lat: 35.68, lon: 139.69, tone: 'global' },
  { id: 'syd', label: 'Sydney', lat: -33.87, lon: 151.21, tone: 'global' },
  { id: 'lon', label: 'London', lat: 51.51, lon: -0.13, tone: 'global' },
  { id: 'jnb', label: 'Johannesburg', lat: -26.2, lon: 28.04, tone: 'global' },
  { id: 'nyc', label: 'New York', lat: 40.71, lon: -74.01, tone: 'global' },
  { id: 'sfo', label: 'San Francisco', lat: 37.77, lon: -122.42, tone: 'global' },
  { id: 'gru', label: 'Sao Paulo', lat: -23.55, lon: -46.63, tone: 'global' }
]

const SHOWCASE_PAIRS = [
  ['blr', 'del'], ['blr', 'sin'], ['blr', 'dxb'], ['del', 'tyo'],
  ['dxb', 'jnb'], ['sin', 'tyo'], ['sin', 'syd'], ['dxb', 'lon'],
  ['lon', 'nyc'], ['nyc', 'sfo'], ['nyc', 'gru'], ['sfo', 'tyo']
]

// Well-spaced global coordinates centered around India so task pins never overlap
const TASK_ANCHORS = [
  { lat: 12.97, lon: 77.59, city: 'Bengaluru' },
  { lat: 35.68, lon: 139.69, city: 'Tokyo' },
  { lat: 25.2, lon: 55.27, city: 'Dubai' },
  { lat: 1.35, lon: 103.82, city: 'Singapore' },
  { lat: -33.87, lon: 151.21, city: 'Sydney' },
  { lat: 51.51, lon: -0.13, city: 'London' },
  { lat: 28.61, lon: 77.21, city: 'Delhi NCR' },
  { lat: -26.2, lon: 28.04, city: 'Johannesburg' },
  { lat: 40.71, lon: -74.01, city: 'New York' }
]

const NETWORK_ANCHORS = [
  { lat: 12.97, lon: 77.59 },
  { lat: 19.07, lon: 72.87 },
  { lat: 28.61, lon: 77.21 },
  { lat: 1.35, lon: 103.82 },
  { lat: 25.2, lon: 55.27 },
  { lat: 35.68, lon: 139.69 },
  { lat: 51.51, lon: -0.13 },
  { lat: -33.87, lon: 151.21 }
]

function rotateVec(v, rotY, rotX) {
  const cy = Math.cos(rotY), sy = Math.sin(rotY)
  const x1 = v.x * cy - v.z * sy
  const z1 = v.x * sy + v.z * cy
  const cx = Math.cos(rotX), sx = Math.sin(rotX)
  const y2 = v.y * cx - z1 * sx
  const z2 = v.y * sx + z1 * cx
  return { x: x1, y: y2, z: z2 }
}

function slerpVec(a, b, t) {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))
  const omega = Math.acos(dot)
  if (omega < 1e-4) return a
  const s = Math.sin(omega)
  const w0 = Math.sin((1 - t) * omega) / s
  const w1 = Math.sin(t * omega) / s
  return { x: a.x * w0 + b.x * w1, y: a.y * w0 + b.y * w1, z: a.z * w0 + b.z * w1 }
}

function drawRoundedPill(ctx, x, y, w, h, r) {
  const rr = Math.min(r, h / 2, w / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

export function createEarthGlobe(canvas, { mode = 'showcase', tooltipEl = null } = {}) {
  if (!canvas) {
    return {
      setProject: () => {},
      setData: () => {},
      setView: () => {},
      pulseTask: () => {},
      setTheme: () => {},
      destroy: () => {}
    }
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return {
      setProject: () => {},
      setData: () => {},
      setView: () => {},
      pulseTask: () => {},
      setTheme: () => {},
      destroy: () => {}
    }
  }

  let w = 0
  let h = 0
  let dpr = 1
  let raf = 0
  let visible = true
  let destroyed = false
  let dark = document.documentElement.dataset.theme === 'dark'

  // Center initial camera cleanly on India (Bengaluru lon ~78E, lat ~18N)
  const indiaYaw = -(78 + 90) * DEG
  const indiaPitch = 18 * DEG
  let rotY = indiaYaw
  let rotX = indiaPitch
  let targetRotY = null
  let targetRotX = null
  let velY = 0
  let velX = 0
  let dragging = false
  let dragMoved = false
  let lastX = 0
  let lastY = 0
  let time = 0
  let lastTs = performance.now()
  let hoverNode = null
  let projectedNodes = []
  let onSelectCb = null
  let pulses = []

  let nodes = []
  let arcs = []

  function loadShowcase() {
    nodes = SHOWCASE_NODES.map(n => ({
      ...n,
      vec: latLonToVec(n.lat, n.lon),
      sub: 'IST / Global node'
    }))
    const byId = new Map(nodes.map(n => [n.id, n]))
    arcs = SHOWCASE_PAIRS.map(([a, b], i) => ({
      from: byId.get(a),
      to: byId.get(b),
      phase: (i * 0.19) % 1,
      speed: 0.14 + (i % 4) * 0.035,
      tone: i < 4 ? 'cobalt' : 'violet'
    })).filter(a => a.from && a.to)
  }

  if (mode === 'showcase') loadShowcase()
  else if (mode === 'network') {
    nodes = [{ id: 'hub', label: 'Bengaluru Hub', lat: 12.97, lon: 77.59, vec: latLonToVec(12.97, 77.59), tone: 'primary', sub: '127.0.0.1 / IST' }]
    arcs = []
  }

  function resize() {
    const rect = canvas.getBoundingClientRect()
    w = Math.max(1, Math.round(rect.width))
    h = Math.max(1, Math.round(rect.height))
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.max(1, Math.round(w * dpr))
    canvas.height = Math.max(1, Math.round(h * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (reducedMedia()) draw(0.016, true)
  }

  function draw(dt, staticFrame = false) {
    ctx.clearRect(0, 0, w, h)
    if (!staticFrame) {
      time += dt
      if (targetRotY !== null && targetRotX !== null && !dragging) {
        const k = Math.min(1, dt * 5.2)
        rotY += (targetRotY - rotY) * k
        rotX += (targetRotX - rotX) * k
        if (Math.abs(targetRotY - rotY) < 0.004 && Math.abs(targetRotX - rotX) < 0.004) {
          targetRotY = null
          targetRotX = null
        }
      } else if (!dragging) {
        rotY += velY * dt + 0.13 * dt
        rotX = Math.max(-1.05, Math.min(1.05, rotX + velX * dt))
        const friction = Math.pow(0.06, dt)
        velY *= friction
        velX *= friction
      }
      for (let i = pulses.length - 1; i >= 0; i--) {
        pulses[i].age += dt
        if (pulses[i].age >= 1.4) pulses.splice(i, 1)
      }
    }

    const cx = w * 0.5
    const cy = h * 0.5
    const R = Math.min(w, h) * (mode === 'network' ? 0.37 : 0.385)

    // 1. Atmospheric Fresnel halo (dark obsidian violet-cobalt vs light studio sky-cobalt)
    const outerHalo = ctx.createRadialGradient(cx, cy, R * 0.86, cx, cy, R * 1.34)
    if (dark) {
      outerHalo.addColorStop(0, 'rgba(84, 72, 255, 0.34)')
      outerHalo.addColorStop(0.32, 'rgba(62, 86, 255, 0.2)')
      outerHalo.addColorStop(0.65, 'rgba(42, 62, 210, 0.06)')
      outerHalo.addColorStop(1, 'rgba(0, 0, 0, 0)')
    } else {
      outerHalo.addColorStop(0, 'rgba(46, 91, 255, 0.22)')
      outerHalo.addColorStop(0.36, 'rgba(72, 118, 255, 0.11)')
      outerHalo.addColorStop(0.7, 'rgba(92, 138, 255, 0.035)')
      outerHalo.addColorStop(1, 'rgba(235, 241, 252, 0)')
    }
    ctx.fillStyle = outerHalo
    ctx.beginPath()
    ctx.arc(cx, cy, R * 1.34, 0, Math.PI * 2)
    ctx.fill()

    // 2. 3D shaded globe sphere body + Fresnel rim
    const sphereGrad = ctx.createRadialGradient(cx - R * 0.26, cy - R * 0.24, R * 0.08, cx, cy, R)
    if (dark) {
      sphereGrad.addColorStop(0, '#0c1020')
      sphereGrad.addColorStop(0.55, '#020308')
      sphereGrad.addColorStop(0.86, '#070c22')
      sphereGrad.addColorStop(0.96, '#242e88')
      sphereGrad.addColorStop(1, '#585cff')
    } else {
      sphereGrad.addColorStop(0, '#ffffff')
      sphereGrad.addColorStop(0.56, '#f2f6ff')
      sphereGrad.addColorStop(0.85, '#dce7ff')
      sphereGrad.addColorStop(0.96, '#a4c0ff')
      sphereGrad.addColorStop(1, '#4b78ff')
    }
    ctx.fillStyle = sphereGrad
    ctx.beginPath()
    ctx.arc(cx, cy, R, 0, Math.PI * 2)
    ctx.fill()

    // Crisp inner atmospheric edge ring
    ctx.strokeStyle = dark ? 'rgba(138, 132, 255, 0.55)' : 'rgba(46, 91, 255, 0.45)'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(cx, cy, R, 0, Math.PI * 2)
    ctx.stroke()

    // 3. Dotted continents (bright silver on dark; crisp deep indigo-slate on light)
    const dotBase = Math.max(0.95, R * 0.0068)
    for (let i = 0; i < LAND_DOTS.length; i++) {
      const p = rotateVec(LAND_DOTS[i], rotY, rotX)
      const sx = cx + p.x * R
      const sy = cy - p.y * R
      if (p.z < -0.05) {
        ctx.fillStyle = dark ? 'rgba(148, 162, 212, 0.065)' : 'rgba(34, 62, 138, 0.1)'
        ctx.fillRect(sx - 0.6, sy - 0.6, 1.2, 1.2)
        continue
      }
      const lit = Math.max(0.24, Math.min(1, p.z * 0.85 + 0.28))
      const rad = dotBase * (0.72 + p.z * 0.42)
      ctx.fillStyle = dark
        ? `rgba(224, 232, 252, ${lit.toFixed(3)})`
        : `rgba(24, 46, 108, ${(lit * 0.88).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(sx, sy, rad, 0, Math.PI * 2)
      ctx.fill()
    }

    // 4. Arching 3D great-circle arcs + glowing traveling light pulses
    const segs = 28
    for (const arc of arcs) {
      const a = arc.from.vec
      const b = arc.to.vec
      const dotAB = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))
      const ang = Math.acos(dotAB)
      const lift = 0.14 + Math.min(0.28, ang * 0.16)

      const pts = []
      let avgZ = 0
      for (let i = 0; i <= segs; i++) {
        const u = i / segs
        const v = slerpVec(a, b, u)
        const alt = 1 + Math.sin(u * Math.PI) * lift
        const rv = rotateVec({ x: v.x * alt, y: v.y * alt, z: v.z * alt }, rotY, rotX)
        pts.push({ x: cx + rv.x * R, y: cy - rv.y * R, z: rv.z })
        avgZ += rv.z
      }
      avgZ /= pts.length
      const visAlpha = Math.max(0.16, Math.min(0.88, (avgZ + 0.55) * 0.72))

      // Base translucent arc rail
      if (dark) {
        ctx.strokeStyle =
          arc.tone === 'completed'
            ? `rgba(96, 152, 255, ${(visAlpha * 0.78).toFixed(3)})`
            : `rgba(132, 118, 255, ${(visAlpha * 0.62).toFixed(3)})`
      } else {
        ctx.strokeStyle =
          arc.tone === 'completed'
            ? `rgba(29, 70, 232, ${(visAlpha * 0.66).toFixed(3)})`
            : `rgba(79, 70, 229, ${(visAlpha * 0.54).toFixed(3)})`
      }
      ctx.lineWidth = 1.25
      ctx.beginPath()
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y)
        else ctx.lineTo(pts[i].x, pts[i].y)
      }
      ctx.stroke()

      // Animated comet pulse traveling along the arc
      const head = staticFrame ? 0.55 : (time * arc.speed + arc.phase) % 1
      const tailLen = 0.24
      const iEnd = Math.min(segs, Math.floor(head * segs))
      const iStart = Math.max(0, Math.floor((head - tailLen) * segs))
      if (iEnd > iStart) {
        const p0 = pts[iStart]
        const p1 = pts[iEnd]
        const g = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
        if (dark) {
          g.addColorStop(0, 'rgba(132, 118, 255, 0)')
          g.addColorStop(0.75, 'rgba(166, 156, 255, 0.92)')
          g.addColorStop(1, 'rgba(255, 255, 255, 1)')
        } else {
          g.addColorStop(0, 'rgba(46, 91, 255, 0)')
          g.addColorStop(0.72, 'rgba(46, 91, 255, 0.85)')
          g.addColorStop(1, 'rgba(14, 42, 168, 1)')
        }
        ctx.strokeStyle = g
        ctx.lineWidth = 2.1
        ctx.beginPath()
        for (let i = iStart; i <= iEnd; i++) {
          if (i === iStart) ctx.moveTo(pts[i].x, pts[i].y)
          else ctx.lineTo(pts[i].x, pts[i].y)
        }
        ctx.stroke()

        // Bright comet head
        if (p1.z > -0.25) {
          ctx.fillStyle = dark ? '#ffffff' : '#1d46e8'
          ctx.beginPath()
          ctx.arc(p1.x, p1.y, 2.3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    // 5. Project nodes & sort back-to-front for crisp floating pill labels
    projectedNodes = nodes
      .map(n => {
        const rv = rotateVec(n.vec, rotY, rotX)
        return {
          ...n,
          sx: cx + rv.x * R,
          sy: cy - rv.y * R,
          z: rv.z
        }
      })
      .sort((a, b) => a.z - b.z)

    ctx.font = '600 11.5px "Plus Jakarta Sans", system-ui, sans-serif'
    const placedBoxes = []
    for (const n of projectedNodes) {
      if (n.z < -0.18) continue
      const alpha = Math.max(0, Math.min(1, (n.z + 0.18) / 0.42))
      const isSel = Boolean(n.selected) || hoverNode?.id === n.id
      const pinColor = dark
        ? n.tone === 'completed'
          ? '#4b7bff'
          : n.tone === 'overdue'
            ? '#ff5b74'
            : n.tone === 'ongoing'
              ? '#8f7cff'
              : n.tone === 'primary'
                ? '#4f76ff'
                : '#7367ff'
        : n.tone === 'completed'
          ? '#1d46e8'
          : n.tone === 'overdue'
            ? '#d92d4a'
            : n.tone === 'ongoing'
              ? '#4f46e5'
              : n.tone === 'primary'
                ? '#1d46e8'
                : '#3f52d6'

      // Expanding pulse ring on recently updated task pin
      for (const pl of pulses) {
        if (pl.id === n.id) {
          const pr = 6 + pl.age * 26
          const pa = Math.max(0, 1 - pl.age / 1.4) * alpha
          ctx.strokeStyle = dark
            ? `rgba(148, 178, 255, ${pa.toFixed(3)})`
            : `rgba(29, 70, 232, ${(pa * 0.85).toFixed(3)})`
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.arc(n.sx, n.sy, pr, 0, Math.PI * 2)
          ctx.stroke()
        }
      }

      // Surface anchor pin ring + crisp dot
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.strokeStyle = pinColor
      ctx.lineWidth = isSel ? 2 : 1.4
      ctx.beginPath()
      ctx.arc(n.sx, n.sy, isSel ? 7.5 : 5.5, 0, Math.PI * 2)
      ctx.stroke()

      ctx.fillStyle = dark ? '#ffffff' : pinColor
      ctx.beginPath()
      ctx.arc(n.sx, n.sy, isSel ? 3.2 : 2.6, 0, Math.PI * 2)
      ctx.fill()

      // Floating glowing pill label with collision avoidance so pills never overlap
      const label = n.label.length > 20 ? n.label.slice(0, 19) + '..' : n.label
      const textW = ctx.measureText(label).width
      const pillW = textW + 18
      const pillH = 22
      const px = Math.max(8, Math.min(w - pillW - 8, n.sx - pillW / 2))
      let py = Math.max(8, n.sy - pillH - 10)
      for (let tries = 0; tries < 5; tries++) {
        const clash = placedBoxes.find(
          b => px < b.x + b.w + 6 && px + pillW + 6 > b.x && py < b.y + b.h + 5 && py + pillH + 5 > b.y
        )
        if (!clash) break
        py = clash.y - pillH - 6
        if (py < 8) py = clash.y + clash.h + 6
      }
      py = Math.max(8, Math.min(h - pillH - 8, py))
      const box = { x: px, y: py, w: pillW, h: pillH }
      placedBoxes.push(box)
      n._box = box

      // Subtle leader hairline when nudged above pin
      if (n.sy - (py + pillH) > 12 || py > n.sy + 6) {
        ctx.strokeStyle = dark ? 'rgba(200, 212, 255, 0.45)' : 'rgba(29, 70, 232, 0.42)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(n.sx, n.sy)
        ctx.lineTo(px + pillW / 2, py > n.sy ? py : py + pillH)
        ctx.stroke()
      }

      drawRoundedPill(ctx, px, py, pillW, pillH, 11)
      ctx.fillStyle = isSel ? '#1d46e8' : pinColor
      ctx.fill()
      ctx.strokeStyle = isSel
        ? 'rgba(255, 255, 255, 0.9)'
        : dark
          ? 'rgba(220, 224, 255, 0.42)'
          : 'rgba(255, 255, 255, 0.65)'
      ctx.lineWidth = isSel ? 1.4 : 1
      ctx.stroke()

      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, px + pillW / 2, py + pillH / 2 + 0.5)
      ctx.restore()
    }
  }

  function frame(ts) {
    if (destroyed) return
    raf = 0
    if (!visible || document.hidden || reducedMedia()) return
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000))
    lastTs = ts
    draw(dt, false)
    raf = requestAnimationFrame(frame)
  }

  function startLoop() {
    if (destroyed || raf || !visible || document.hidden) return
    if (reducedMedia()) {
      draw(0.016, true)
      return
    }
    lastTs = performance.now()
    raf = requestAnimationFrame(frame)
  }

  function hitTest(clientX, clientY) {
    const r = canvas.getBoundingClientRect()
    const x = clientX - r.left
    const y = clientY - r.top
    for (let i = projectedNodes.length - 1; i >= 0; i--) {
      const n = projectedNodes[i]
      if (n.z < -0.1) continue
      if (n._box && x >= n._box.x - 4 && x <= n._box.x + n._box.w + 4 && y >= n._box.y - 4 && y <= n._box.y + n._box.h + 16) {
        return n
      }
      if (Math.hypot(x - n.sx, y - n.sy) <= 14) return n
    }
    return null
  }

  const onDown = ev => {
    dragging = true
    dragMoved = false
    targetRotY = null
    targetRotX = null
    lastX = ev.clientX
    lastY = ev.clientY
    velY = 0
    velX = 0
    canvas.setPointerCapture?.(ev.pointerId)
    canvas.style.cursor = 'grabbing'
  }

  const onMove = ev => {
    if (dragging) {
      const dx = ev.clientX - lastX
      const dy = ev.clientY - lastY
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true
      lastX = ev.clientX
      lastY = ev.clientY
      rotY += dx * 0.0072
      rotX = Math.max(-1.05, Math.min(1.05, rotX + dy * 0.0072))
      velY = dx * 0.24
      velX = dy * 0.24
      if (reducedMedia()) draw(0.016, true)
      return
    }
    const hit = hitTest(ev.clientX, ev.clientY)
    hoverNode = hit
    canvas.style.cursor = hit && onSelectCb ? 'pointer' : 'grab'
    if (tooltipEl) {
      if (hit) {
        tooltipEl.hidden = false
        tooltipEl.textContent = hit.sub ? `${hit.label}: ${hit.sub}` : hit.label
      } else {
        tooltipEl.hidden = true
      }
    }
  }

  const onUp = ev => {
    const wasClick = dragging && !dragMoved
    dragging = false
    canvas.style.cursor = hoverNode && onSelectCb ? 'pointer' : 'grab'
    if (wasClick) {
      const hit = hitTest(ev.clientX, ev.clientY)
      if (hit && onSelectCb && hit.taskId) {
        onSelectCb(hit.taskId)
      }
    }
  }

  const onLeave = () => {
    dragging = false
    hoverNode = null
    canvas.style.cursor = 'grab'
    if (tooltipEl) tooltipEl.hidden = true
  }

  const onVis = () => {
    if (!document.hidden) startLoop()
  }

  canvas.style.cursor = 'grab'
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointerleave', onLeave)
  document.addEventListener('visibilitychange', onVis)

  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  const io = new IntersectionObserver(
    entries => {
      visible = Boolean(entries[0]?.isIntersecting)
      if (visible) startLoop()
      else if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    },
    { rootMargin: '180px 0px' }
  )
  io.observe(canvas)

  resize()
  startLoop()

  return {
    setProject(project, { selectedId = null, nextId = null, today = '', onSelect = null } = {}) {
      onSelectCb = onSelect
      const tasks = (project?.tasks || []).slice(0, 9)
      const ownerOf = id => project?.members?.find(m => m.id === id)?.name || ''
      if (!tasks.length) {
        loadShowcase()
        return
      }
      nodes = tasks.map((t, i) => {
        const anchor = TASK_ANCHORS[i % TASK_ANCHORS.length]
        const isOverdue = t.status !== 'Completed' && t.due && today && t.due < today
        const tone =
          t.status === 'Completed'
            ? 'completed'
            : isOverdue
              ? 'overdue'
              : t.status === 'Ongoing'
                ? 'ongoing'
                : 'pending'
        return {
          id: t.id,
          taskId: t.id,
          label: t.title,
          lat: anchor.lat,
          lon: anchor.lon,
          vec: latLonToVec(anchor.lat, anchor.lon),
          tone,
          selected: t.id === selectedId,
          isNext: t.id === nextId,
          sub: `${ownerOf(t.owner)} / ${t.status}`
        }
      })
      // Connect task pins into a glowing mesh around index 0 (Bengaluru anchor)
      const hub = nodes[0]
      arcs = nodes.slice(1).map((n, i) => ({
        from: hub,
        to: n,
        phase: (i * 0.21) % 1,
        speed: 0.16 + (i % 3) * 0.04,
        tone: n.tone === 'completed' ? 'completed' : 'violet'
      }))
      if (nodes.length >= 4) {
        arcs.push({ from: nodes[1], to: nodes[3], phase: 0.35, speed: 0.15, tone: 'violet' })
      }
      if (reducedMedia() || !raf) draw(0.016, true)
    },
    setData({ clients = [], revision = 0 } = {}) {
      const hub = {
        id: 'hub',
        label: 'Bengaluru IST',
        lat: 12.97,
        lon: 77.59,
        vec: latLonToVec(12.97, 77.59),
        tone: 'primary',
        sub: `Server rev ${revision}`
      }
      const list = [hub]
      const listArcs = []
      clients.slice(0, 7).forEach((c, idx) => {
        const anchor = NETWORK_ANCHORS[(idx + 1) % NETWORK_ANCHORS.length]
        const node = {
          id: c.id || `c-${idx}`,
          label: c.userName || 'Live tab',
          lat: anchor.lat,
          lon: anchor.lon,
          vec: latLonToVec(anchor.lat, anchor.lon),
          tone: c.status === 'up-to-date' ? 'completed' : 'overdue',
          sub: `${c.device || 'Browser'} / rev ${c.clientRevision ?? revision}`
        }
        list.push(node)
        listArcs.push({
          from: hub,
          to: node,
          phase: (idx * 0.23) % 1,
          speed: 0.18,
          tone: node.tone === 'completed' ? 'completed' : 'violet'
        })
      })
      if (list.length === 1) {
        // Show clean Indian + regional reference ring when no extra peers are connected yet
        for (const ref of SHOWCASE_NODES.slice(1, 5)) {
          const rn = { ...ref, vec: latLonToVec(ref.lat, ref.lon), sub: 'Ready for live tab' }
          list.push(rn)
          listArcs.push({ from: hub, to: rn, phase: listArcs.length * 0.25, speed: 0.14, tone: 'violet' })
        }
      }
      nodes = list
      arcs = listArcs
      if (reducedMedia() || !raf) draw(0.016, true)
    },
    setView(preset) {
      velY = 0
      velX = 0
      if (preset === 'india' || preset === 'iso' || preset === 'reset') {
        targetRotY = indiaYaw
        targetRotX = indiaPitch
      } else if (preset === 'global' || preset === 'front') {
        targetRotY = indiaYaw - 0.85
        targetRotX = 0.08
      } else if (preset === 'focus' || preset === 'top') {
        const sel = nodes.find(n => n.selected) || nodes[0]
        if (sel) {
          targetRotY = -(sel.lon + 90) * DEG
          targetRotX = Math.max(-0.9, Math.min(0.9, sel.lat * DEG))
        }
      }
      if (reducedMedia() && targetRotY !== null) {
        rotY = targetRotY
        rotX = targetRotX
        targetRotY = null
        targetRotX = null
        draw(0.016, true)
      }
    },
    pulseTask(taskId) {
      if (taskId) pulses.push({ id: taskId, age: 0 })
    },
    setTheme(isDark) {
      dark = Boolean(isDark)
      if (reducedMedia() || !raf) draw(0.016, true)
    },
    destroy() {
      destroyed = true
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVis)
    }
  }
}

export function initGlobe(canvasId, tooltipId) {
  return createEarthGlobe(document.getElementById(canvasId), {
    mode: 'network',
    tooltipEl: document.getElementById(tooltipId)
  })
}
