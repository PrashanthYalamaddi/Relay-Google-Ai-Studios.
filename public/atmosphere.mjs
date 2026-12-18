// Full-viewport living architectural background canvas.
// Renders crisp dual-harmonic contour ribbons, calibrated precision crosshairs,
// a receding perspective horizon lattice, and a slow sweeping optical meridian.
// Zero dithering, zero blurred blobs, zero extra WebGL contexts.

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function initAtmosphere() {
  const canvas = document.getElementById('bg-canvas')
  if (!canvas) return { pulse: () => {}, setTheme: () => {}, destroy: () => {} }
  const ctx = canvas.getContext('2d', { alpha: true })
  if (!ctx) return { pulse: () => {}, setTheme: () => {}, destroy: () => {} }

  let width = 0
  let height = 0
  let dpr = 1
  let raf = 0
  let destroyed = false
  let dark = document.documentElement.dataset.theme !== 'light'
  let time = 0
  let lastTs = performance.now()
  let pulseEnergy = 0
  let pulseRadius = 0
  let scrollY = window.scrollY
  let smoothScroll = window.scrollY
  let scrollVel = 0

  const pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, active: false }

  function resize() {
    width = window.innerWidth
    height = window.innerHeight
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (reducedMedia()) draw(0.016, true)
  }

  function palette() {
    if (dark) {
      return {
        grid: 'rgba(216, 226, 245, 0.1)',
        cross: 'rgba(180, 198, 228, 0.28)',
        crossHot: [94, 136, 255],
        ribbonA: 'rgba(94, 136, 255, 0.36)',
        ribbonB: 'rgba(216, 228, 250, 0.18)',
        ribbonC: 'rgba(94, 136, 255, 0.18)',
        horizon: 'rgba(120, 162, 255, 0.38)',
        meridian: 'rgba(164, 196, 255, 0.48)',
        meridianTrail: 'rgba(94, 136, 255, 0.1)',
        trace: 'rgba(110, 152, 255, 0.44)',
        packet: 'rgba(236, 244, 255, 0.96)',
        ring: 'rgba(104, 148, 255, 0.56)'
      }
    }
    return {
      grid: 'rgba(15, 23, 38, 0.085)',
      cross: 'rgba(30, 46, 74, 0.26)',
      crossHot: [29, 70, 232],
      ribbonA: 'rgba(29, 70, 232, 0.24)',
      ribbonB: 'rgba(15, 23, 38, 0.14)',
      ribbonC: 'rgba(29, 70, 232, 0.12)',
      horizon: 'rgba(29, 70, 232, 0.28)',
      meridian: 'rgba(29, 70, 232, 0.34)',
      meridianTrail: 'rgba(29, 70, 232, 0.06)',
      trace: 'rgba(29, 70, 232, 0.32)',
      packet: 'rgba(29, 70, 232, 0.92)',
      ring: 'rgba(29, 70, 232, 0.4)'
    }
  }

  function draw(dt, staticFrame = false) {
    const pal = palette()
    ctx.clearRect(0, 0, width, height)

    if (!staticFrame) {
      time += dt
      const dy = scrollY - smoothScroll
      smoothScroll += dy * Math.min(1, dt * 8)
      scrollVel += (dy * 0.14 - scrollVel) * Math.min(1, dt * 6)
      if (pointer.active) {
        pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 10)
        pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 10)
      }
      if (pulseEnergy > 0.002) {
        pulseEnergy *= Math.pow(0.08, dt)
        pulseRadius += dt * Math.max(width, height) * 1.15
      } else {
        pulseEnergy = 0
      }
    }

    const scrollPhase = smoothScroll * 0.0022
    const velBoost = Math.max(-18, Math.min(18, scrollVel))
    const px = pointer.active ? (pointer.x / Math.max(width, 1) - 0.5) * 2 : 0
    const py = pointer.active ? (pointer.y / Math.max(height, 1) - 0.5) * 2 : 0

    // 1. Subtle calibrated architectural crosshairs & micro-lattice
    const cell = width < 600 ? 64 : 84
    const offsetY = -((smoothScroll * 0.18) % cell)
    const offsetX = -(px * 8)
    ctx.lineWidth = 1

    const hotRadius = 250
    const hotRadiusSq = hotRadius * hotRadius
    for (let y = offsetY - cell; y <= height + cell; y += cell) {
      for (let x = offsetX - cell; x <= width + cell; x += cell) {
        const dx = pointer.active ? x - pointer.x : 9999
        const dy = pointer.active ? y - pointer.y : 9999
        const dSq = dx * dx + dy * dy
        let arm = 3
        if (dSq < hotRadiusSq) {
          const k = 1 - Math.sqrt(dSq) / hotRadius
          arm = 3 + k * 6
          const [r, g, b] = pal.crossHot
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.18 + k * 0.62).toFixed(3)})`
        } else {
          ctx.strokeStyle = pal.cross
        }
        ctx.beginPath()
        ctx.moveTo(x - arm, y)
        ctx.lineTo(x + arm, y)
        ctx.moveTo(x, y - arm)
        ctx.lineTo(x, y + arm)
        ctx.stroke()
      }
    }

    // 2. Receding architectural perspective floor lines across lower half
    const horizonY = height * 0.56 - py * 14
    const vanishX = width * 0.58 + px * 42
    ctx.strokeStyle = pal.grid
    ctx.lineWidth = 1
    const rayCount = width < 640 ? 9 : 15
    ctx.beginPath()
    for (let i = 0; i < rayCount; i++) {
      const t = (i / (rayCount - 1)) * 2 - 1
      const bx = vanishX + t * width * 1.15
      ctx.moveTo(vanishX, horizonY)
      ctx.lineTo(bx, height + 20)
    }
    const bandCount = 6
    const drift = (time * 0.14 + scrollPhase * 0.35) % 1
    for (let i = 0; i < bandCount; i++) {
      const u = (i + drift) / bandCount
      const eased = u * u
      const ry = horizonY + eased * (height - horizonY + 20)
      ctx.moveTo(0, ry)
      ctx.lineTo(width, ry)
    }
    ctx.stroke()

    // Crisp horizon datum hairline
    ctx.strokeStyle = pal.horizon
    ctx.beginPath()
    ctx.moveTo(0, horizonY)
    ctx.lineTo(width, horizonY)
    ctx.stroke()

    // 3. Flowing mathematical contour ribbons (dual-harmonic topographic waves)
    const ribbonSpecs = [
      { yBase: 0.24, amp: 24, freq: 0.0028, speed: 0.48, color: pal.ribbonC, count: 3, gap: 18 },
      { yBase: 0.52, amp: 34, freq: 0.0022, speed: 0.36, color: pal.ribbonA, count: 5, gap: 14 },
      { yBase: 0.78, amp: 22, freq: 0.0031, speed: -0.42, color: pal.ribbonB, count: 3, gap: 16 }
    ]
    const step = width < 640 ? 36 : 24
    for (const spec of ribbonSpecs) {
      ctx.strokeStyle = spec.color
      ctx.lineWidth = 1
      for (let c = 0; c < spec.count; c++) {
        const phase = time * spec.speed + c * 0.42 + scrollPhase
        const baseY = height * spec.yBase + (c - (spec.count - 1) / 2) * spec.gap - py * (12 + c * 4)
        ctx.beginPath()
        for (let x = -step; x <= width + step; x += step) {
          let y =
            baseY +
            Math.sin(x * spec.freq + phase) * (spec.amp + velBoost * 0.55) +
            Math.cos(x * spec.freq * 1.9 - phase * 0.7) * (spec.amp * 0.32)
          if (pointer.active) {
            const dx = x - pointer.x
            const dy = y - pointer.y
            const dist = Math.hypot(dx, dy)
            if (dist < 220) {
              const push = (1 - dist / 220) * 18
              y += dy >= 0 ? push : -push
            }
          }
          if (x === -step) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
    }

    // 4. Slow sweeping optical scanline meridian (keeps viewport alive while still)
    const sweepU = (time * 0.065) % 1
    const sweepX = -120 + sweepU * (width + 240)
    const trail = ctx.createLinearGradient(sweepX - 96, 0, sweepX, 0)
    trail.addColorStop(0, 'rgba(91, 130, 255, 0)')
    trail.addColorStop(1, pal.meridianTrail)
    ctx.fillStyle = trail
    ctx.fillRect(sweepX - 96, 0, 96, height)
    ctx.strokeStyle = pal.meridian
    ctx.beginPath()
    ctx.moveTo(sweepX, 0)
    ctx.lineTo(sweepX, height)
    ctx.stroke()

    // 5. Horizontal signal trace rails with traveling cobalt packet ticks
    const traceYs = [height * 0.16, height * 0.88]
    for (let i = 0; i < traceYs.length; i++) {
      const ty = traceYs[i]
      const u = ((time * (0.18 + i * 0.05) + i * 0.45) % 1)
      const headX = i === 0 ? u * (width + 180) - 90 : width + 90 - u * (width + 180)
      const dir = i === 0 ? 1 : -1
      ctx.strokeStyle = pal.trace
      ctx.beginPath()
      ctx.moveTo(headX - dir * 88, ty)
      ctx.lineTo(headX, ty)
      ctx.stroke()
      ctx.fillStyle = pal.packet
      ctx.fillRect(headX - 2, ty - 1.5, 4, 3)
    }

    // 6. Crisp geometric expanding pulse ring on unlock / completion
    if (pulseEnergy > 0.01) {
      ctx.save()
      ctx.globalAlpha = Math.min(1, pulseEnergy)
      ctx.strokeStyle = pal.ring
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(width * 0.52, height * 0.44, pulseRadius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }

  function loop(now) {
    if (destroyed) return
    raf = requestAnimationFrame(loop)
    if (document.hidden) {
      lastTs = now
      return
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
    lastTs = now
    draw(dt, false)
  }

  const onMove = ev => {
    pointer.tx = ev.clientX
    pointer.ty = ev.clientY
    if (!pointer.active) {
      pointer.x = ev.clientX
      pointer.y = ev.clientY
      pointer.active = true
    }
  }
  const onLeave = () => {
    pointer.active = false
  }
  const onScroll = () => {
    scrollY = window.scrollY
  }
  const onMotionChange = () => {
    if (reducedMedia()) {
      cancelAnimationFrame(raf)
      raf = 0
      draw(0.016, true)
    } else if (!raf && !destroyed) {
      lastTs = performance.now()
      raf = requestAnimationFrame(loop)
    }
  }

  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  window.addEventListener('resize', resize, { passive: true })
  window.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerleave', onLeave)
  window.addEventListener('scroll', onScroll, { passive: true })
  mq.addEventListener('change', onMotionChange)

  resize()
  if (reducedMedia()) draw(0.016, true)
  else raf = requestAnimationFrame(loop)

  return {
    pulse() {
      if (reducedMedia()) return
      pulseEnergy = 0.85
      pulseRadius = 24
    },
    setTheme(isDark) {
      dark = Boolean(isDark)
      if (reducedMedia()) draw(0.016, true)
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onScroll)
      mq.removeEventListener('change', onMotionChange)
    }
  }
}
