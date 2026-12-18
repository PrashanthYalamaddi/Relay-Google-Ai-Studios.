import { priorities } from './domain.mjs'
import { api } from './api.mjs'
import { FREE_AI_MODELS, DEFAULT_AI_MODEL } from './ai-models.mjs'

const $ = id => document.getElementById(id)
const SVG_NS = 'http://www.w3.org/2000/svg'

function make(tag, txt = '', cls = '') {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  el.textContent = txt
  return el
}

function svgEl(tag, attrs = {}, txt = '') {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  if (txt) el.textContent = txt
  return el
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function smoothPath(pts, topY, botY) {
  if (!pts.length) return ''
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const segMin = Math.max(topY, Math.min(p1.y, p2.y))
    const segMax = Math.min(botY, Math.max(p1.y, p2.y))
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6, segMin, segMax)
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6, segMin, segMax)
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

function legendItem(label, color) {
  const span = document.createElement('span')
  const sw = document.createElement('i')
  sw.className = 'ai-chart-swatch'
  sw.style.background = color
  span.append(sw, document.createTextNode(label))
  return span
}

function renderInlineChart(kind, data) {
  if (!Array.isArray(data) || !data.length) return null
  const wrap = make('div', '', 'ai-inline-chart')
  const head = make('div', '', 'ai-chart-head')
  const title = make('span', '', 'ai-chart-title')
  const legend = make('div', '', 'ai-chart-legend')
  head.append(title, legend)
  wrap.append(head)

  if (kind === 'bar-member') {
    title.textContent = 'Tasks by member'
    legend.append(
      legendItem('Done', 'var(--cobalt)'),
      legendItem('Ongoing', 'var(--ink)'),
      legendItem('Pending', 'var(--strong-line)')
    )
    const rowH = 26
    const padTop = 6
    const h = padTop + data.length * rowH + 6
    const leftX = 96
    const rightX = 318
    const barW = rightX - leftX
    const maxTotal = Math.max(1, ...data.map(d => Number(d.total) || 0))
    const svg = svgEl('svg', { viewBox: `0 0 360 ${h}`, role: 'img', 'aria-label': 'Stacked bar chart of task counts per team member' })
    data.forEach((d, idx) => {
      const y = padTop + idx * rowH
      const short = String(d.label || '').length > 13 ? String(d.label).slice(0, 12) + '..' : String(d.label || '')
      svg.append(svgEl('text', { x: 0, y: y + 13, class: 'ai-bar-label' }, short))
      svg.append(svgEl('rect', { x: leftX, y: y + 3, width: barW, height: 14, rx: 3, fill: 'var(--hairline)' }))
      let cx = leftX
      const segs = [
        [Number(d.a) || 0, 'var(--cobalt)'],
        [Number(d.b) || 0, 'var(--ink)'],
        [Number(d.c) || 0, 'var(--strong-line)']
      ]
      for (const [val, fill] of segs) {
        if (val <= 0) continue
        const w = (val / maxTotal) * barW
        svg.append(svgEl('rect', { x: cx.toFixed(1), y: y + 3, width: Math.max(2, w).toFixed(1), height: 14, rx: 2, fill }))
        cx += w
      }
      svg.append(svgEl('text', { x: 356, y: y + 13, 'text-anchor': 'end', class: 'ai-bar-val' }, `${d.a || 0}/${d.total || 0}`))
    })
    wrap.append(svg)
    return wrap
  }

  if (kind === 'line-delay') {
    title.textContent = '7-day due and delay curve'
    legend.append(
      legendItem('Due', 'var(--ink)'),
      legendItem('Completed', 'var(--cobalt)'),
      legendItem('Late', 'var(--danger)')
    )
    const w = 360
    const h = 136
    const padL = 26
    const padR = 14
    const padT = 14
    const padB = 26
    const plotW = w - padL - padR
    const plotH = h - padT - padB
    const maxV = Math.max(1, ...data.flatMap(d => [Number(d.due) || 0, Number(d.done) || 0, Number(d.late) || 0]))
    const xAt = i => padL + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW)
    const yAt = v => padT + plotH - (clamp(Number(v) || 0, 0, maxV) / maxV) * plotH
    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Line chart of cumulative due, completed, and late tasks across seven days' })

    for (const frac of [0, 0.5, 1]) {
      const gy = padT + plotH * frac
      svg.append(svgEl('line', { x1: padL, y1: gy.toFixed(1), x2: w - padR, y2: gy.toFixed(1), stroke: 'var(--hairline)', 'stroke-width': 1 }))
      if (frac !== 0.5) {
        const lbl = frac === 0 ? String(maxV) : '0'
        svg.append(svgEl('text', { x: padL - 6, y: gy + 3, 'text-anchor': 'end', class: 'ai-bar-label' }, lbl))
      }
    }

    const duePts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.due) }))
    const donePts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.done) }))
    const latePts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.late) }))

    const doneLine = smoothPath(donePts, padT, padT + plotH)
    if (doneLine) {
      const areaD = `${doneLine} L ${donePts[donePts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${donePts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      svg.append(svgEl('path', { d: areaD, fill: 'var(--cobalt)', 'fill-opacity': '0.12' }))
    }
    svg.append(svgEl('path', { d: smoothPath(duePts, padT, padT + plotH), fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.6, 'stroke-dasharray': '4 3', 'stroke-opacity': '0.72' }))
    svg.append(svgEl('path', { d: doneLine, fill: 'none', stroke: 'var(--cobalt)', 'stroke-width': 2.2 }))
    svg.append(svgEl('path', { d: smoothPath(latePts, padT, padT + plotH), fill: 'none', stroke: 'var(--danger)', 'stroke-width': 1.8 }))

    for (const pt of donePts) {
      svg.append(svgEl('circle', { cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: 2.6, fill: 'var(--cobalt)' }))
    }
    data.forEach((d, i) => {
      const isToday = d.label === 'Today'
      svg.append(
        svgEl(
          'text',
          {
            x: xAt(i).toFixed(1),
            y: h - 6,
            'text-anchor': 'middle',
            class: isToday ? 'ai-bar-val' : 'ai-bar-label'
          },
          String(d.label || '')
        )
      )
    })
    wrap.append(svg)
    return wrap
  }

  // Default: vertical bar-status
  title.textContent = 'Task status distribution'
  const toneFill = {
    muted: 'var(--strong-line)',
    ink: 'var(--ink)',
    cobalt: 'var(--cobalt)',
    danger: 'var(--danger)'
  }
  const w = 360
  const h = 128
  const padT = 20
  const padB = 24
  const padX = 16
  const plotH = h - padT - padB
  const maxV = Math.max(1, ...data.map(d => Number(d.value) || 0))
  const slotW = (w - padX * 2) / data.length
  const barW = Math.min(48, slotW * 0.56)
  const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': 'Bar chart of task counts by status' })
  svg.append(svgEl('line', { x1: padX, y1: padT + plotH, x2: w - padX, y2: padT + plotH, stroke: 'var(--hairline)', 'stroke-width': 1 }))
  data.forEach((d, i) => {
    const val = Number(d.value) || 0
    const bh = val > 0 ? Math.max(6, (val / maxV) * plotH) : 2
    const cx = padX + i * slotW + slotW / 2
    const bx = cx - barW / 2
    const by = padT + plotH - bh
    svg.append(svgEl('rect', { x: bx.toFixed(1), y: by.toFixed(1), width: barW.toFixed(1), height: bh.toFixed(1), rx: 4, fill: toneFill[d.tone] || 'var(--cobalt)' }))
    svg.append(svgEl('text', { x: cx.toFixed(1), y: (by - 5).toFixed(1), 'text-anchor': 'middle', class: 'ai-bar-val' }, String(val)))
    svg.append(svgEl('text', { x: cx.toFixed(1), y: h - 6, 'text-anchor': 'middle', class: 'ai-bar-label' }, String(d.label || '')))
  })
  wrap.append(svg)
  return wrap
}

export function initStudio(ctx) {
  let pendingImage = null
  let recognition = null
  let listening = false
  let studioSeq = 0
  let effort = 'medium'
  let chatSeq = 0
  let chatRec = null
  let chatListening = false
  let chatBusy = false
  let defaultModel = DEFAULT_AI_MODEL
  const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition
  for (const id of ['ai-model-select', 'ai-default-model-input']) {
    $(id).replaceChildren(...FREE_AI_MODELS.map(({ id, label }) => new Option(label, id)))
  }

  function isStaleOrigin(origin) {
    if (!origin) return false
    return ctx.currentProject()?.id !== origin.projectId || ctx.revision() !== origin.revision
  }

  function showLastPayload(payload) {
    const wrap = $('ai-last-payload-wrap')
    const pre = $('ai-last-payload')
    if (!payload) {
      wrap.hidden = true
      pre.textContent = ''
      return
    }
    wrap.hidden = false
    pre.textContent = JSON.stringify(payload, null, 2)
  }

  function selectedModel() {
    return $('ai-model-select').value || DEFAULT_AI_MODEL
  }

  function setEffort(next) {
    effort = ['low', 'medium', 'high'].includes(next) ? next : 'medium'
    for (const btn of document.querySelectorAll('#ai-effort-group button[data-effort]')) {
      btn.setAttribute('aria-pressed', btn.dataset.effort === effort ? 'true' : 'false')
    }
  }

  for (const btn of document.querySelectorAll('#ai-effort-group button[data-effort]')) {
    btn.onclick = () => setEffort(btn.dataset.effort)
  }
  setEffort('medium')

  const aiTabs = [...document.querySelectorAll('#ai-tabs [data-ai-tab]')]
  function setAiTab(name) {
    $('ai-controls').hidden = name === 'settings'
    $('ai-effort-field').hidden = name !== 'chat'
    for (const btn of aiTabs) {
      const selected = btn.dataset.aiTab === name
      btn.setAttribute('aria-selected', String(selected))
      btn.tabIndex = selected ? 0 : -1
    }
    for (const pane of document.querySelectorAll('.ai-pane')) {
      pane.hidden = pane.id !== 'ai-pane-' + name
    }
  }

  for (const [index, btn] of aiTabs.entries()) {
    const name = btn.dataset.aiTab
    btn.id = 'ai-tab-' + name
    btn.setAttribute('aria-controls', 'ai-pane-' + name)
    $('ai-pane-' + name).setAttribute('aria-labelledby', btn.id)
    btn.tabIndex = name === 'chat' ? 0 : -1
    btn.onclick = () => setAiTab(btn.dataset.aiTab)
    btn.onkeydown = ev => {
      const next = {
        ArrowLeft: (index + aiTabs.length - 1) % aiTabs.length,
        ArrowRight: (index + 1) % aiTabs.length,
        Home: 0,
        End: aiTabs.length - 1
      }[ev.key]
      if (next === undefined) return
      ev.preventDefault()
      aiTabs[next].click()
      aiTabs[next].focus()
    }
  }
  $('ai-settings-back').onclick = () => {
    setAiTab('chat')
    document.querySelector('[data-ai-tab="chat"]').focus()
  }

  // 0. Data Analyst Side Chat (AI Chat 11 / 9 / 8 / 3)
  function appendWelcomeBubble() {
    const feed = $('ai-chat-feed')
    if (!feed) return
    feed.replaceChildren()
    const b = make('div', '', 'ai-bubble')
    b.classList.add('ai-welcome')
    b.append(make('h3', 'What’s happening on your board?'), make('p', 'Ask about assignments, deadlines, or what to hand off next.'))
    feed.append(b)
  }

  function scrollFeedBottom() {
    const feed = $('ai-chat-feed')
    if (feed) feed.scrollTop = feed.scrollHeight
  }

  function stopChatVoice() {
    if (chatListening && chatRec) {
      try {
        chatRec.stop()
      } catch {}
    }
    chatListening = false
    const mic = $('ai-chat-mic')
    const wave = $('ai-voice-wave')
    if (mic) {
      mic.setAttribute('aria-pressed', 'false')
      mic.setAttribute('aria-label', 'Start voice transcript')
    }
    if (wave) {
      wave.classList.remove('is-live')
      wave.hidden = true
    }
  }

  function setChatBusy(busy) {
    chatBusy = busy
    const send = $('ai-chat-send')
    if (send) send.disabled = busy
    for (const chip of document.querySelectorAll('#ai-prompts .ai-prompt-chip')) {
      chip.disabled = busy
    }
  }

  async function submitAnalystQuestion(raw) {
    const question = String(raw || '').trim()
    const project = ctx.currentProject()
    const feed = $('ai-chat-feed')
    if (!question || !feed || chatBusy) return
    if (!project) {
      const message = make('p', 'Open or create a project before asking about its tasks.', 'form-alert')
      feed.replaceChildren(message)
      return
    }
    stopChatVoice()
    const tr = $('ai-voice-transcript')
    if (tr) {
      tr.textContent = ''
      tr.hidden = true
    }
    $('ai-chat-input').value = ''

    const userBubble = make('div', '', 'ai-bubble is-user')
    const uMeta = make('div', '', 'ai-bubble-meta')
    uMeta.append(make('span', 'You'), make('span', `effort: ${effort}`))
    userBubble.append(uMeta, make('p', question))
    feed.append(userBubble)

    const replyBubble = make('div', '', 'ai-bubble')
    replyBubble.append(make('p', 'Analysing saved project metrics and building chart.', 'ai-desc'))
    feed.append(replyBubble)
    scrollFeedBottom()

    const seq = ++chatSeq
    setChatBusy(true)
    try {
      const res = await api('ai/chat', {
        projectId: project.id,
        revision: ctx.revision(),
        question,
        model: selectedModel(),
        effort
      })
      if (seq !== chatSeq) return
      showLastPayload(res.sentPayload)
      replyBubble.replaceChildren()
      const meta = make('div', '', 'ai-bubble-meta')
      meta.append(
        make('span', res.mode || 'Local analyst'),
        make('span', `${res.model || selectedModel()} / ${res.effort || effort}`)
      )
      replyBubble.append(meta, make('p', res.answer || 'No summary was returned for that question.'))
      const chart = renderInlineChart(res.chartKind, res.chartData)
      if (chart) replyBubble.append(chart)
      if (res.reason) replyBubble.append(make('span', res.reason, 'draft-reason'))
      scrollFeedBottom()
    } catch (err) {
      if (seq !== chatSeq) return
      if (err.status === 409 && err.board) ctx.syncFromConflict(err.board)
      replyBubble.replaceChildren(make('p', err.message || 'Could not reach the analyst endpoint.', 'form-alert'))
      scrollFeedBottom()
    } finally {
      if (seq === chatSeq) setChatBusy(false)
    }
  }

  const chatForm = $('ai-chat-form')
  if (chatForm) {
    chatForm.onsubmit = ev => {
      ev.preventDefault()
      submitAnalystQuestion($('ai-chat-input').value)
    }
  }
  for (const chip of document.querySelectorAll('#ai-prompts .ai-prompt-chip[data-prompt]')) {
    chip.onclick = () => {
      $('ai-chat-input').value = chip.dataset.prompt
      submitAnalystQuestion(chip.dataset.prompt)
    }
  }
  const chatMic = $('ai-chat-mic')
  if (chatMic) {
    chatMic.onclick = () => {
      const tr = $('ai-voice-transcript')
      if (chatListening) {
        stopChatVoice()
        if (tr && !$('ai-chat-input').value.trim()) tr.hidden = true
        return
      }
      if (!SpeechCtor) {
        if (tr) {
          tr.textContent = 'Voice input requires a browser with Web Speech support.'
          tr.hidden = false
        }
        return
      }
      chatRec = new SpeechCtor()
      chatRec.lang = 'en-IN'
      chatRec.interimResults = true
      chatRec.continuous = false
      chatListening = true
      chatMic.setAttribute('aria-pressed', 'true')
      chatMic.setAttribute('aria-label', 'Stop voice transcript')
      const wave = $('ai-voice-wave')
      if (wave) {
        wave.hidden = false
        wave.classList.add('is-live')
      }
      if (tr) {
        tr.textContent = 'Listening in English (India). Speak your question now.'
        tr.hidden = false
      }
      let finalText = ''
      chatRec.onresult = ev => {
        let interim = ''
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const chunk = ev.results[i]?.[0]?.transcript || ''
          if (ev.results[i].isFinal) finalText += (finalText ? ' ' : '') + chunk.trim()
          else interim += chunk
        }
        const combined = [finalText, interim.trim()].filter(Boolean).join(' ')
        if (tr) tr.textContent = combined || 'Listening in English (India). Speak your question now.'
        if (combined) $('ai-chat-input').value = combined
      }
      chatRec.onerror = () => {
        if (tr) {
          tr.textContent = 'Voice transcript could not capture audio from this browser.'
          tr.hidden = false
        }
        stopChatVoice()
      }
      chatRec.onend = () => {
        stopChatVoice()
        if (tr && !finalText && !$('ai-chat-input').value.trim()) tr.hidden = true
      }
      try {
        chatRec.start()
      } catch {
        stopChatVoice()
        if (tr) {
          tr.textContent = 'Voice transcript could not start in this browser.'
          tr.hidden = false
        }
      }
    }
  }

  function renderProposedTasks(container, result, origin = null) {
    container.replaceChildren()
    const head = make('div', '', 'ai-result-head')
    head.append(make('strong', result.mode || 'Local draft', 'draft-mode'))
    if (result.reason) head.append(make('span', result.reason, 'draft-reason'))
    container.append(head)

    const tasks = result.tasks || []
    if (!tasks.length) {
      container.append(make('p', 'No tasks were extracted from that input. Try listing each task on its own line.', 'ai-desc'))
      return
    }

    const project = ctx.currentProject()
    if (!project || !project.members.length) {
      container.append(make('p', 'Add at least one team member before applying proposed tasks.', 'form-alert'))
      return
    }

    const list = make('div', '', 'ai-proposal-list')
    const rows = []
    for (const item of tasks) {
      const card = make('div', '', 'ai-proposal-card')
      const top = make('label', '', 'checkbox-row')
      const cb = document.createElement('input')
      cb.type = 'checkbox'
      cb.checked = true
      const titleInput = document.createElement('input')
      titleInput.type = 'text'
      titleInput.maxLength = 100
      titleInput.value = item.title
      titleInput.setAttribute('aria-label', 'Proposed task title')
      top.append(cb, titleInput)

      const meta = make('div', '', 'ai-proposal-meta')
      const ownerSel = document.createElement('select')
      ownerSel.setAttribute('aria-label', 'Proposed task owner')
      for (const m of project.members) ownerSel.append(new Option(m.name, m.id))
      ownerSel.value = item.ownerId && project.members.some(m => m.id === item.ownerId) ? item.ownerId : project.members[0].id

      const dueInput = document.createElement('input')
      dueInput.type = 'date'
      dueInput.value = item.due || ctx.today()
      dueInput.setAttribute('aria-label', 'Proposed due date')

      const prioSel = document.createElement('select')
      prioSel.setAttribute('aria-label', 'Proposed priority')
      for (const pr of priorities) prioSel.append(new Option(pr, pr))
      prioSel.value = priorities.includes(item.priority) ? item.priority : 'Normal'

      meta.append(ownerSel, dueInput, prioSel)
      card.append(top, meta)
      list.append(card)
      rows.push({ cb, titleInput, ownerSel, dueInput, prioSel })
    }
    container.append(list)

    const applyBtn = make('button', 'Apply selected tasks', 'primary')
    applyBtn.type = 'button'
    applyBtn.onclick = async () => {
      if (isStaleOrigin(origin)) {
        container.replaceChildren(make('p', 'The project changed since these tasks were drafted. Run extraction again to avoid stale edits.', 'form-alert'))
        return
      }
      const chosen = rows
        .filter(r => r.cb.checked && r.titleInput.value.trim())
        .map(r => ({
          title: r.titleInput.value.trim(),
          owner: r.ownerSel.value,
          due: r.dueInput.value || ctx.today(),
          priority: r.prioSel.value,
          status: 'Pending'
        }))
      if (!chosen.length) {
        ctx.notice('Select at least one task before applying.', 'error')
        return
      }
      applyBtn.disabled = true
      try {
        const ok = await ctx.applyMutation({ action: 'applyTasks', tasks: chosen }, origin?.revision)
        if (ok) {
          container.replaceChildren(make('p', `Added ${chosen.length} reviewed ${chosen.length === 1 ? 'task' : 'tasks'} to ${project.name}.`, 'ai-desc'))
        }
      } finally {
        applyBtn.disabled = false
      }
    }
    container.append(applyBtn)
  }

  // 1. Capture
  $('ai-capture-form').onsubmit = async ev => {
    ev.preventDefault()
    const project = ctx.currentProject()
    if (!project) return
    const prompt = $('ai-capture-input').value.trim()
    if (!prompt) {
      $('ai-capture-out').replaceChildren(make('p', 'Enter a few task notes before extracting.', 'form-alert'))
      return
    }
    const btn = $('ai-capture-run')
    btn.disabled = true
    const seq = ++studioSeq
    const origin = { projectId: project.id, revision: ctx.revision() }
    $('ai-capture-out').replaceChildren(make('p', 'Extracting structured tasks from your notes.', 'ai-desc'))
    try {
      const res = await api('ai/capture', {
        projectId: origin.projectId,
        revision: origin.revision,
        prompt,
        model: selectedModel()
      })
      if (seq !== studioSeq) return
      showLastPayload(res.sentPayload)
      renderProposedTasks($('ai-capture-out'), res, origin)
    } catch (err) {
      if (seq !== studioSeq) return
      if (err.status === 409 && err.board) ctx.syncFromConflict(err.board)
      $('ai-capture-out').replaceChildren(make('p', err.message, 'form-alert'))
    } finally {
      btn.disabled = false
    }
  }

  // Optional browser Web Speech voice dictation
  if (SpeechCtor) {
    const voiceBtn = $('ai-voice-btn')
    voiceBtn.hidden = false
    voiceBtn.onclick = () => {
      if (listening && recognition) {
        recognition.stop()
        return
      }
      recognition = new SpeechCtor()
      recognition.lang = 'en-IN'
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      listening = true
      voiceBtn.textContent = 'Stop listening'
      recognition.onresult = ev => {
        const transcript = ev.results?.[0]?.[0]?.transcript || ''
        if (transcript) {
          const box = $('ai-capture-input')
          box.value = box.value ? box.value.trimEnd() + ' ' + transcript : transcript
        }
      }
      recognition.onerror = () => {
        ctx.notice('Voice dictation could not capture audio from this browser.', 'error')
      }
      recognition.onend = () => {
        listening = false
        voiceBtn.textContent = 'Dictate'
      }
      try {
        recognition.start()
      } catch {
        listening = false
        voiceBtn.textContent = 'Dictate'
      }
    }
  }

  // 2. Scan image
  $('ai-scan-file').onchange = () => {
    const file = $('ai-scan-file').files?.[0]
    const preview = $('ai-scan-preview')
    const runBtn = $('ai-scan-run')
    pendingImage = null
    if (!file) {
      preview.hidden = true
      runBtn.disabled = true
      return
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      $('ai-scan-out').replaceChildren(make('p', 'Upload a PNG, JPEG, or WebP image file.', 'form-alert'))
      preview.hidden = true
      runBtn.disabled = true
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      $('ai-scan-out').replaceChildren(make('p', 'Choose an image smaller than 4 MB.', 'form-alert'))
      preview.hidden = true
      runBtn.disabled = true
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      pendingImage = { imageData: dataUrl, mimeType: file.type }
      preview.src = dataUrl
      preview.hidden = false
      runBtn.disabled = false
      $('ai-scan-out').replaceChildren()
    }
    reader.readAsDataURL(file)
  }

  $('ai-scan-form').onsubmit = async ev => {
    ev.preventDefault()
    const project = ctx.currentProject()
    if (!project || !pendingImage) return
    const btn = $('ai-scan-run')
    btn.disabled = true
    const seq = ++studioSeq
    const origin = { projectId: project.id, revision: ctx.revision() }
    $('ai-scan-out').replaceChildren(make('p', 'Scanning your uploaded image for tasks.', 'ai-desc'))
    try {
      const res = await api('ai/scan-image', {
        projectId: origin.projectId,
        revision: origin.revision,
        imageData: pendingImage.imageData,
        mimeType: pendingImage.mimeType,
        model: selectedModel()
      })
      if (seq !== studioSeq) return
      showLastPayload(res.sentPayload)
      renderProposedTasks($('ai-scan-out'), res, origin)
    } catch (err) {
      if (seq !== studioSeq) return
      if (err.status === 409 && err.board) ctx.syncFromConflict(err.board)
      $('ai-scan-out').replaceChildren(make('p', err.message, 'form-alert'))
    } finally {
      btn.disabled = !pendingImage
    }
  }

  // 3. Project Brief
  $('ai-brief-run').onclick = async () => {
    const project = ctx.currentProject()
    if (!project) return
    const btn = $('ai-brief-run')
    const out = $('ai-brief-out')
    btn.disabled = true
    const seq = ++studioSeq
    out.replaceChildren(make('p', 'Building a readiness brief from saved project tasks.', 'ai-desc'))
    try {
      const res = await api('ai/brief', {
        projectId: project.id,
        revision: ctx.revision(),
        model: selectedModel()
      })
      if (seq !== studioSeq) return
      showLastPayload(res.sentPayload)
      out.replaceChildren()
      const head = make('div', '', 'ai-result-head')
      head.append(make('strong', res.mode || 'Local draft', 'draft-mode'))
      if (res.reason) head.append(make('span', res.reason, 'draft-reason'))
      out.append(head)

      if (res.metrics) {
        const grid = make('div', '', 'ai-metrics-grid')
        const cells = [
          [`${res.metrics.percent}%`, 'Completed'],
          [`${res.metrics.done} / ${res.metrics.total}`, 'Tasks done'],
          [String(res.metrics.ongoing), 'Ongoing'],
          [String(res.metrics.overdue), 'Overdue']
        ]
        for (const [val, lbl] of cells) {
          const c = make('div', '', 'ai-metric-cell')
          c.append(make('strong', val), make('span', lbl))
          grid.append(c)
        }
        out.append(grid)
      }

      if (res.brief) {
        out.append(make('p', res.brief.headline, 'ai-brief-headline'))
        if (res.brief.risks?.length) {
          out.append(make('h4', 'Urgent and overdue items', 'ai-subhead'))
          const ul = make('ul', '', 'ai-list')
          for (const r of res.brief.risks) {
            const li = document.createElement('li')
            li.append(make('strong', r.taskTitle + ': '), document.createTextNode(r.note))
            ul.append(li)
          }
          out.append(ul)
        }
        out.append(make('h4', 'Workload balance', 'ai-subhead'))
        out.append(make('p', res.brief.workloadNote, 'ai-desc'))
        if (res.brief.nextActions?.length) {
          out.append(make('h4', 'Recommended next steps', 'ai-subhead'))
          const ol = make('ol', '', 'ai-list')
          for (const a of res.brief.nextActions) ol.append(make('li', a))
          out.append(ol)
        }
      }
    } catch (err) {
      if (err.status === 409 && err.board) ctx.syncFromConflict(err.board)
      out.replaceChildren(make('p', err.message, 'form-alert'))
    } finally {
      btn.disabled = false
    }
  }

  // 4. Rebalance
  $('ai-rebalance-run').onclick = async () => {
    const project = ctx.currentProject()
    if (!project) return
    const btn = $('ai-rebalance-run')
    const out = $('ai-rebalance-out')
    btn.disabled = true
    const seq = ++studioSeq
    const origin = { projectId: project.id, revision: ctx.revision() }
    out.replaceChildren(make('p', 'Evaluating open task distribution across members.', 'ai-desc'))
    try {
      const res = await api('ai/rebalance', {
        projectId: origin.projectId,
        revision: origin.revision,
        model: selectedModel()
      })
      if (seq !== studioSeq) return
      showLastPayload(res.sentPayload)
      out.replaceChildren()
      const head = make('div', '', 'ai-result-head')
      head.append(make('strong', res.mode || 'Local draft', 'draft-mode'))
      if (res.reason) head.append(make('span', res.reason, 'draft-reason'))
      out.append(head)

      if (!res.proposal) {
        out.append(make('p', res.reason || 'No reassignment is needed right now.', 'ai-desc'))
        return
      }
      const p = res.proposal
      const card = make('div', '', 'ai-proposal-card')
      card.append(make('strong', p.taskTitle))
      card.append(make('p', `Proposed move from ${p.fromOwner} to ${p.toOwner}.`, 'mono-muted'))
      card.append(make('p', p.reason, 'ai-desc'))
      const actions = make('div', '', 'drawer-form-actions')
      const apply = make('button', 'Apply reassignment', 'primary')
      apply.type = 'button'
      apply.onclick = async () => {
        if (isStaleOrigin(origin)) {
          out.replaceChildren(make('p', 'The project changed since this suggestion was generated. Check balance again before applying.', 'form-alert'))
          return
        }
        const task = ctx.currentProject()?.tasks.find(t => t.id === p.taskId)
        if (!task) {
          ctx.notice('That task no longer exists on this project.', 'error')
          return
        }
        apply.disabled = true
        try {
          const ok = await ctx.applyMutation(
            {
              action: 'edit',
              taskId: task.id,
              title: task.title,
              owner: p.toOwnerId,
              due: task.due,
              status: task.status,
              priority: task.priority || 'Normal',
              description: task.description || ''
            },
            origin.revision
          )
          if (ok) out.replaceChildren(make('p', `Reassigned ${p.taskTitle} from ${p.fromOwner} to ${p.toOwner}.`, 'ai-desc'))
        } finally {
          apply.disabled = false
        }
      }
      const dismiss = make('button', 'Dismiss', 'ghost-btn')
      dismiss.type = 'button'
      dismiss.onclick = () => out.replaceChildren()
      actions.append(apply, dismiss)
      card.append(actions)
      out.append(card)
    } catch (err) {
      if (err.status === 409 && err.board) ctx.syncFromConflict(err.board)
      out.replaceChildren(make('p', err.message, 'form-alert'))
    } finally {
      btn.disabled = false
    }
  }

  // 5. Settings (server-side app/.env)
  $('ai-settings-form').onsubmit = async ev => {
    ev.preventDefault()
    const key = $('ai-key-input').value.trim()
    const model = $('ai-default-model-input').value || DEFAULT_AI_MODEL
    const msg = $('ai-settings-msg')
    const btn = $('ai-key-save')
    btn.disabled = true
    msg.textContent = 'Saving Gemini configuration to the local server.'
    try {
      const res = await api('settings/gemini', { key, model })
      $('ai-key-input').value = ''
      msg.textContent = `Saved server configuration for ${res.model}. Run Test live connection to verify.`
      await ctx.refreshHealth()
    } catch (err) {
      msg.textContent = err.message
    } finally {
      btn.disabled = false
    }
  }

  $('ai-key-test').onclick = async () => {
    const model = $('ai-default-model-input').value.trim() || selectedModel()
    const msg = $('ai-settings-msg')
    const btn = $('ai-key-test')
    btn.disabled = true
    msg.textContent = `Testing live connection to ${model}.`
    try {
      const res = await api('settings/gemini/test', { model })
      if (res.ok) {
        msg.textContent = `Connected to ${res.model} in ${res.latencyMs} ms.`
      } else {
        msg.textContent = `Connection check failed: ${res.error}`
      }
      await ctx.refreshHealth()
    } catch (err) {
      msg.textContent = err.message
    } finally {
      btn.disabled = false
    }
  }

  // Subtask breakdown helper (used inside Task Detail drawer)
  async function runBreakdown(taskId, container) {
    const project = ctx.currentProject()
    if (!project) return
    container.hidden = false
    const seq = ++studioSeq
    const origin = { projectId: project.id, revision: ctx.revision() }
    container.replaceChildren(make('p', 'Drafting checklist steps for this task.', 'ai-desc'))
    try {
      const res = await api('ai/breakdown', {
        projectId: origin.projectId,
        taskId,
        revision: origin.revision,
        model: selectedModel()
      })
      if (seq !== studioSeq) return
      showLastPayload(res.sentPayload)
      container.replaceChildren()
      const head = make('div', '', 'ai-result-head')
      head.append(make('strong', res.mode || 'Local draft', 'draft-mode'))
      if (res.reason) head.append(make('span', res.reason, 'draft-reason'))
      container.append(head)
      const checks = []
      for (const step of res.steps || []) {
        const lbl = make('label', '', 'checkbox-row')
        const cb = document.createElement('input')
        cb.type = 'checkbox'
        cb.checked = true
        lbl.append(cb, make('span', step))
        container.append(lbl)
        checks.push({ cb, title: step })
      }
      const actions = make('div', '', 'drawer-form-actions')
      const apply = make('button', 'Add selected steps', 'primary')
      apply.type = 'button'
      apply.onclick = async () => {
        if (isStaleOrigin(origin)) {
          container.replaceChildren(make('p', 'The project changed since these steps were drafted. Select Suggest steps again.', 'form-alert'))
          return
        }
        const chosen = checks.filter(c => c.cb.checked).map(c => ({ title: c.title }))
        if (!chosen.length) return
        apply.disabled = true
        try {
          const ok = await ctx.applyMutation({ action: 'applySubtasks', taskId, subtasks: chosen }, origin.revision)
          if (ok) {
            container.hidden = true
            container.replaceChildren()
            ctx.refreshOpenTaskDrawer()
          }
        } finally {
          apply.disabled = false
        }
      }
      const cancel = make('button', 'Dismiss', 'ghost-btn')
      cancel.type = 'button'
      cancel.onclick = () => {
        container.hidden = true
        container.replaceChildren()
      }
      actions.append(apply, cancel)
      container.append(actions)
    } catch (err) {
      if (err.status === 409 && err.board) ctx.syncFromConflict(err.board)
      container.replaceChildren(make('p', err.message, 'form-alert'))
    }
  }

  function syncSettingsAccess(user, geminiConfigured, geminiModel) {
    $('ai-status-sub').textContent = geminiConfigured ? 'Gemini available on the free tier' : 'Local analysis'
    const modelLabel = FREE_AI_MODELS.find(model => model.id === geminiModel)?.label
    $('ai-connection-detail').textContent = geminiConfigured
      ? `${modelLabel} is configured for this workspace.`
      : 'Relay can analyse saved tasks locally. An administrator can connect Gemini for generated replies.'
    if (geminiModel !== defaultModel && FREE_AI_MODELS.some(model => model.id === geminiModel)) {
      defaultModel = geminiModel
      $('ai-model-select').value = defaultModel
      $('ai-default-model-input').value = defaultModel
    }
    const locked = !user || Boolean(user.isGuest) || !user.isAdmin
    $('ai-settings-guest-note').hidden = !locked
    $('ai-settings-back').hidden = !locked
    $('ai-settings-form').hidden = locked
    $('ai-key-input').disabled = locked
    $('ai-default-model-input').disabled = locked
    $('ai-key-save').disabled = locked
    $('ai-key-test').disabled = locked
  }

  function reset() {
    studioSeq++
    chatSeq++
    setChatBusy(false)
    pendingImage = null
    if (listening && recognition) {
      try {
        recognition.stop()
      } catch {}
    }
    listening = false
    stopChatVoice()
    const chatInput = $('ai-chat-input')
    if (chatInput) chatInput.value = ''
    const tr = $('ai-voice-transcript')
    if (tr) {
      tr.textContent = ''
      tr.hidden = true
    }
    appendWelcomeBubble()
    $('ai-model-select').value = defaultModel
    setEffort('medium')
    setAiTab('chat')
    $('ai-capture-input').value = ''
    $('ai-capture-out').replaceChildren()
    $('ai-scan-file').value = ''
    const preview = $('ai-scan-preview')
    preview.removeAttribute('src')
    preview.hidden = true
    $('ai-scan-run').disabled = true
    $('ai-scan-out').replaceChildren()
    $('ai-brief-out').replaceChildren()
    $('ai-rebalance-out').replaceChildren()
    $('ai-key-input').value = ''
    $('ai-settings-msg').textContent = ''
    showLastPayload(null)
  }

  return { setAiTab, showAnalyst: () => setAiTab('chat'), showLastPayload, runBreakdown, syncSettingsAccess, selectedModel, reset }
}
