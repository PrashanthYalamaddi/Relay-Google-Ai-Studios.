// Original, offline, smooth animated SVG line graph for Relay.
// Computes delivery delay days, rework/redone transitions, and activity trends
// strictly from stored project tasks and recorded activity (zero invented data).

const NS = 'http://www.w3.org/2000/svg'
const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

function daysBetween(aIso, bIso) {
  return Math.round((Date.parse(bIso + 'T12:00:00Z') - Date.parse(aIso + 'T12:00:00Z')) / 86400000)
}

function shiftIso(iso, delta) {
  return new Date(Date.parse(iso + 'T12:00:00Z') + delta * 86400000).toISOString().slice(0, 10)
}

function shortDay(iso, todayIso) {
  if (iso === todayIso) return 'Today'
  return new Date(Date.parse(iso + 'T12:00:00Z')).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short'
  })
}

function isoDateInKolkata(stamp) {
  if (!stamp) return null
  const d = new Date(stamp)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
}

// Smooth Catmull-Rom spline clamped to avoid overshoot below 0 or above peak
function smoothPath(points, minY = 0, maxY = 9999) {
  if (!points.length) return ''
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  const clamp = v => Math.max(minY, Math.min(maxY, v))
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6)
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6)
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

export function computeGraphData(project, todayIso) {
  const tasks = project?.tasks || []
  const activity = project?.activity || []

  const delayDaysTotal = tasks.reduce((acc, t) => {
    if (t.status === 'Completed' || !t.due || t.due >= todayIso) return acc
    return acc + Math.max(0, daysBetween(t.due, todayIso))
  }, 0)

  const reworkTotal = tasks.reduce((acc, t) => acc + (Number(t.reopenCount) || 0), 0)
  const completedCount = tasks.filter(t => t.status === 'Completed').length
  const overdueCount = tasks.filter(t => t.status !== 'Completed' && t.due && t.due < todayIso).length

  // 7-day window anchored around today: [-3 .. +3]
  const labels = []
  const isos = []
  for (let i = -3; i <= 3; i++) {
    const iso = shiftIso(todayIso, i)
    isos.push(iso)
    labels.push(shortDay(iso, todayIso))
  }

  // Series 1: Delivery & Delay (cumulative tasks due vs completed-by-due vs overdue count on each date)
  const dueCum = isos.map(iso => tasks.filter(t => t.due && t.due <= iso).length)
  const doneCum = isos.map(iso => tasks.filter(t => t.status === 'Completed' && t.due && t.due <= iso).length)
  const delayByDay = isos.map(iso =>
    tasks.filter(t => t.status !== 'Completed' && t.due && t.due < iso && iso <= todayIso).length
  )

  // Series 2: Rework & Activity (last 7 days ending today, recorded server activity)
  const pastIsos = []
  const pastLabels = []
  for (let i = -6; i <= 0; i++) {
    const iso = shiftIso(todayIso, i)
    pastIsos.push(iso)
    pastLabels.push(shortDay(iso, todayIso))
  }
  const updatesPerDay = pastIsos.map(iso => activity.filter(a => isoDateInKolkata(a.createdAt) === iso).length)
  const reworkPerDay = pastIsos.map(iso =>
    activity.filter(a => a.action === 'reopen' && isoDateInKolkata(a.createdAt) === iso).length
  )

  return {
    kpis: {
      delayDaysTotal,
      overdueCount,
      reworkTotal,
      completedCount,
      total: tasks.length
    },
    modes: {
      delay: {
        labels,
        caption: 'Cumulative tasks due across the 7-day Asia/Kolkata window versus completed tasks and overdue open items.',
        series: [
          { name: 'Completed', values: doneCum, tone: 'cobalt' },
          { name: 'Scheduled due', values: dueCum, tone: 'muted' },
          { name: 'Overdue open', values: delayByDay, tone: 'danger' }
        ]
      },
      rework: {
        labels: pastLabels,
        caption: 'Recorded project updates and reopened rework transitions over the last 7 days (reopening a completed task increments rework).',
        series: [
          { name: 'Rework (reopened)', values: reworkPerDay, tone: 'amber' },
          { name: 'Recorded updates', values: updatesPerDay, tone: 'cobalt' }
        ]
      }
    }
  }
}

export function initGraph(containerId, tooltipId) {
  const container = document.getElementById(containerId)
  const tooltip = document.getElementById(tooltipId)
  if (!container) return { render: () => {}, setMode: () => {} }

  let mode = 'delay'
  let lastProject = null
  let lastToday = ''

  function render(project = lastProject, todayIso = lastToday) {
    lastProject = project
    lastToday = todayIso
    if (!project || !todayIso) return

    const data = computeGraphData(project, todayIso)
    const spec = data.modes[mode] || data.modes.delay

    // Update KPI readouts if present
    const setKpi = (id, val) => {
      const el = document.getElementById(id)
      if (el) el.textContent = String(val)
    }
    setKpi('kpi-delay-days', `${data.kpis.delayDaysTotal}d`)
    setKpi('kpi-rework', data.kpis.reworkTotal)
    setKpi('kpi-overdue', data.kpis.overdueCount)
    setKpi('kpi-completed', `${data.kpis.completedCount}/${data.kpis.total}`)
    const cap = document.getElementById('graph-caption')
    if (cap) cap.textContent = spec.caption

    // Legend
    const legend = document.getElementById('graph-legend')
    if (legend) {
      legend.replaceChildren()
      for (const s of spec.series) {
        const item = document.createElement('span')
        item.className = `graph-legend-item tone-${s.tone}`
        const swatch = document.createElement('i')
        swatch.setAttribute('aria-hidden', 'true')
        item.append(swatch, document.createTextNode(s.name))
        legend.append(item)
      }
    }

    const W = 620
    const H = 220
    const pad = { top: 20, right: 20, bottom: 32, left: 34 }
    const plotW = W - pad.left - pad.right
    const plotH = H - pad.top - pad.bottom
    const maxVal = Math.max(2, ...spec.series.flatMap(s => s.values))
    const count = spec.labels.length

    const xOf = i => pad.left + (count > 1 ? (i / (count - 1)) * plotW : plotW / 2)
    const yOf = v => pad.top + plotH - (v / maxVal) * plotH

    const svg = svgEl('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: 'graph-svg',
      role: 'img',
      'aria-label': `Line graph showing ${spec.series.map(s => s.name).join(', ')}`
    })

    // Subtle crisp vertical gradient defs for area fill under primary curve
    const defs = svgEl('defs')
    const grad = svgEl('linearGradient', { id: 'relay-graph-fill', x1: '0', y1: '0', x2: '0', y2: '1' })
    grad.append(
      svgEl('stop', { offset: '0%', 'stop-color': 'var(--cobalt)', 'stop-opacity': '0.22' }),
      svgEl('stop', { offset: '100%', 'stop-color': 'var(--cobalt)', 'stop-opacity': '0' })
    )
    defs.append(grad)
    svg.append(defs)

    // Horizontal grid lines & Y ticks
    const gridSteps = Math.min(4, maxVal)
    for (let g = 0; g <= gridSteps; g++) {
      const val = Math.round((maxVal * g) / gridSteps)
      const y = yOf(val)
      svg.append(svgEl('line', { x1: pad.left, y1: y, x2: W - pad.right, y2: y, class: 'graph-grid-line' }))
      const txt = svgEl('text', { x: pad.left - 8, y: y + 4, class: 'graph-axis-text', 'text-anchor': 'end' })
      txt.textContent = String(val)
      svg.append(txt)
    }

    // X axis labels
    for (let i = 0; i < count; i++) {
      const x = xOf(i)
      const txt = svgEl('text', { x, y: H - 10, class: 'graph-axis-text', 'text-anchor': 'middle' })
      txt.textContent = spec.labels[i]
      svg.append(txt)
    }

    // Vertical hover guide line
    const guide = svgEl('line', { x1: pad.left, y1: pad.top, x2: pad.left, y2: pad.top + plotH, class: 'graph-guide', opacity: '0' })
    svg.append(guide)

    // Series curves
    spec.series.forEach((s, sIdx) => {
      const pts = s.values.map((v, i) => ({ x: xOf(i), y: yOf(v), v, label: spec.labels[i] }))
      const d = smoothPath(pts, pad.top, pad.top + plotH)
      if (sIdx === 0 && pts.length > 1) {
        const areaD = `${d} L ${pts.at(-1).x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
        svg.append(svgEl('path', { d: areaD, fill: 'url(#relay-graph-fill)' }))
      }
      const path = svgEl('path', { d, class: `graph-line tone-${s.tone}` })
      svg.append(path)

      // Smooth stroke-draw animation
      if (!reducedMedia()) {
        requestAnimationFrame(() => {
          try {
            const len = path.getTotalLength()
            path.style.strokeDasharray = `${len}`
            path.style.strokeDashoffset = `${len}`
            path.getBoundingClientRect()
            path.style.transition = `stroke-dashoffset ${0.72 + sIdx * 0.14}s cubic-bezier(.2,.7,.1,1)`
            path.style.strokeDashoffset = '0'
          } catch {}
        })
      }

      // Data points
      for (const pt of pts) {
        const dot = svgEl('circle', { cx: pt.x, cy: pt.y, r: '3.2', class: `graph-dot tone-${s.tone}` })
        svg.append(dot)
      }
    })

    // Interactive hover hit columns
    const colW = plotW / Math.max(1, count)
    for (let i = 0; i < count; i++) {
      const x = xOf(i)
      const hit = svgEl('rect', {
        x: x - colW / 2,
        y: pad.top,
        width: colW,
        height: plotH,
        fill: 'transparent',
        class: 'graph-hit'
      })
      hit.addEventListener('pointerenter', () => {
        guide.setAttribute('x1', String(x))
        guide.setAttribute('x2', String(x))
        guide.setAttribute('opacity', '1')
        if (tooltip) {
          const parts = spec.series.map(s => `${s.name}: ${s.values[i]}`).join(', ')
          tooltip.textContent = `${spec.labels[i]} / ${parts}`
          tooltip.hidden = false
        }
      })
      svg.append(hit)
    }

    svg.addEventListener('pointerleave', () => {
      guide.setAttribute('opacity', '0')
      if (tooltip) tooltip.hidden = true
    })

    container.replaceChildren(svg)
  }

  return {
    render,
    setMode(next) {
      mode = next
      render()
    }
  }
}
