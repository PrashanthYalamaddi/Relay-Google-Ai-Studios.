export const states = ['Pending', 'Ongoing', 'Completed']
export const priorities = ['Low', 'Normal', 'High']

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function day(offset = 0, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
      .formatToParts(now)
      .map(x => [x.type, x.value])
  )
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day + offset)).toISOString().slice(0, 10)
}

export function isValidIsoDate(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value > '0000-12-31' &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}

export function summary(project, today = day()) {
  const tasks = Array.isArray(project?.tasks) ? project.tasks : []
  const total = tasks.length
  const open = tasks
    .filter(t => t.status !== 'Completed')
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
  const done = total - open.length
  const ongoing = open.filter(t => t.status === 'Ongoing').length
  const pending = open.length - ongoing
  return {
    total,
    done,
    ongoing,
    pending,
    percent: total ? Math.round((done * 100) / total) : 0,
    overdue: open.filter(t => t.due < today).length,
    next: open[0] ?? null
  }
}

export function memberMetrics(project, today = day()) {
  const members = Array.isArray(project?.members) ? project.members : []
  const tasks = Array.isArray(project?.tasks) ? project.tasks : []
  return members.map(m => {
    const owned = tasks.filter(t => t.owner === m.id)
    const done = owned.filter(t => t.status === 'Completed').length
    const ongoing = owned.filter(t => t.status === 'Ongoing').length
    const pending = owned.filter(t => t.status === 'Pending').length
    const overdue = owned.filter(t => t.status !== 'Completed' && t.due < today).length
    return { id: m.id, name: m.name, userId: m.userId ?? null, total: owned.length, done, ongoing, pending, open: ongoing + pending, overdue }
  })
}

const id = () => crypto.randomUUID()

export function generateInviteCode(existingCodes = new Set(), previous = null) {
  for (let attempt = 0; attempt < 64; attempt++) {
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    let code = ''
    for (let i = 0; i < 8; i++) code += INVITE_ALPHABET[bytes[i] & 31]
    if (code !== previous && !existingCodes.has(code)) return code
  }
  throw new Error('Could not generate a unique invite code.')
}

export function normalizeInviteInput(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '').replace(/^RLY/, '')
}

export function formatInviteCode(code) {
  if (!code || typeof code !== 'string') return ''
  const clean = normalizeInviteInput(code)
  if (clean.length === 8) return clean.slice(0, 4) + '-' + clean.slice(4)
  return clean
}

export function createSampleProject(name = 'Campus showcase', now = new Date(), { ownerUserId = null, ownerName = null, inviteCode = null } = {}) {
  const stamp = now.toISOString()
  const members = ['Asha', 'Prashanth', 'Dev'].map(memberName => ({ id: id(), name: memberName, userId: null }))
  const memberUserIds = []
  if (ownerUserId) {
    memberUserIds.push(ownerUserId)
    if (ownerName) {
      appendLinkedMember({ members }, ownerUserId, ownerName)
    }
  }
  const tasks = [
    ['Design the poster', 0, 2, -1, 'High', 'Finalize the seminar hall poster layout and export a print-ready PDF.'],
    ['Confirm the venue', 2, 2, -1, 'Normal', 'Verify seating count, power strip access, and arrival time with the coordinator.'],
    ['Rehearse the demo', 1, 1, 0, 'High', 'Run the one-minute walkthrough end to end and verify timing.'],
    ['Test the projector', 2, 1, 1, 'Normal', 'Check HDMI cable compatibility and confirm contrast at 1280 by 720.'],
    ['Share the recap', 0, 0, 2, 'Low', 'Post the final slides, repository link, and key takeaways for the team.']
  ].map(([title, who, state, offset, priority, description]) => ({
    id: id(),
    title,
    owner: members[who].id,
    status: states[state],
    due: day(offset, now),
    description,
    priority,
    subtasks:
      title === 'Rehearse the demo'
        ? [
            { id: id(), title: 'Verify starting 40% count', done: true },
            { id: id(), title: 'Practice handoff transition lines', done: false }
          ]
        : [],
    comments: [],
    createdAt: stamp,
    updatedAt: stamp
  }))
  return {
    id: id(),
    name,
    ownerUserId,
    memberUserIds,
    inviteCode,
    members,
    tasks,
    activity: [
      {
        id: id(),
        userId: ownerUserId,
        actorName: ownerName || 'System',
        action: 'sample',
        summary: `Initialized ${name} with five sample tasks.`,
        createdAt: stamp
      }
    ]
  }
}

export function sample(now = new Date()) {
  return { revision: 0, projects: [createSampleProject('Campus showcase', now)] }
}

export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

function label(value, max, message = 'Enter a name or title within the allowed length.') {
  check(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max, message)
  return value.trim()
}

function optionalText(value, max, fallback = '') {
  if (value === undefined) return fallback
  check(typeof value === 'string', 'Enter valid plain text.')
  const trimmed = value.trim()
  check(trimmed.length <= max, `Keep text within ${max} characters.`)
  return trimmed
}

function unique(list, name) {
  check(!list.some(v => v.name.toLowerCase() === name.toLowerCase()), 'That name is already in use.')
}

function uniqueWithSuffix(list, rawName, max = 36) {
  const base = rawName.trim().slice(0, max) || 'Member'
  const used = new Set(list.map(v => v.name.toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  let n = 2
  while (true) {
    const suffix = ` (${n})`
    const candidate = base.slice(0, Math.max(1, max - suffix.length)).trimEnd() + suffix
    if (!used.has(candidate.toLowerCase())) return candidate
    n++
  }
}

export function appendLinkedMember(project, userId, accountName) {
  if (!userId) return null
  const existing = project.members.find(m => m.userId === userId)
  if (existing) return existing
  const safeName = uniqueWithSuffix(project.members, accountName || 'Member', 36)
  const created = { id: id(), name: safeName, userId }
  project.members.push(created)
  return created
}

function nextSampleName(projects) {
  const base = 'Campus showcase'
  const used = new Set(projects.map(p => p.name.toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  let n = 2
  while (used.has(`${base} (${n})`.toLowerCase())) n++
  return `${base} (${n})`
}

export function canAccessProject(project, user) {
  if (!project || !user) return false
  if (project.ownerUserId === user.id) return true
  if (Array.isArray(project.memberUserIds) && project.memberUserIds.includes(user.id)) return true
  return false
}

export function redactProjectForUser(project, user, userDirectory = null) {
  const isOwner = Boolean(user && project.ownerUserId === user.id && !user.isGuest)
  const resolveActor = (uid, fallback) => {
    if (uid && userDirectory && userDirectory.has(uid)) return userDirectory.get(uid)
    return fallback || 'Teammate'
  }
  return {
    id: project.id,
    name: project.name,
    ownerUserId: project.ownerUserId ?? null,
    isOwner,
    memberCount: Array.isArray(project.memberUserIds) ? project.memberUserIds.length : 0,
    inviteCode: isOwner ? project.inviteCode ?? null : null,
    members: project.members.map(m => ({ id: m.id, name: m.name, userId: m.userId ?? null })),
    tasks: project.tasks.map(t => ({
      id: t.id,
      title: t.title,
      owner: t.owner,
      status: t.status,
      due: t.due,
      description: t.description || '',
      priority: priorities.includes(t.priority) ? t.priority : 'Normal',
      subtasks: Array.isArray(t.subtasks) ? t.subtasks.map(st => ({ id: st.id, title: st.title, done: Boolean(st.done) })) : [],
      comments: Array.isArray(t.comments)
        ? t.comments.map(c => ({
            id: c.id,
            userId: c.userId ?? null,
            authorName: resolveActor(c.userId, c.authorName),
            text: c.text,
            createdAt: c.createdAt
          }))
        : [],
      reopenCount: Number.isSafeInteger(t.reopenCount) && t.reopenCount > 0 ? t.reopenCount : 0,
      createdAt: t.createdAt || null,
      updatedAt: t.updatedAt || null
    })),
    activity: Array.isArray(project.activity)
      ? project.activity.slice(-100).map(a => ({
          id: a.id,
          userId: a.userId ?? null,
          actorName: resolveActor(a.userId, a.actorName),
          action: a.action,
          summary: a.summary,
          createdAt: a.createdAt
        }))
      : []
  }
}

export function migrateBoardV1(board, adminUser, now = new Date()) {
  if (!board || !Array.isArray(board.projects) || !adminUser) return { board, changed: false }
  const stamp = now.toISOString()
  const codes = new Set(board.projects.map(p => p.inviteCode).filter(Boolean))
  let changed = false
  const next = structuredClone(board)
  for (const p of next.projects) {
    if (!p.ownerUserId) {
      changed = true
      p.ownerUserId = adminUser.id
      p.memberUserIds = [adminUser.id]
      if (!p.inviteCode) {
        p.inviteCode = generateInviteCode(codes)
        codes.add(p.inviteCode)
      }
      p.members = (p.members || []).map(m => ({ id: m.id, name: m.name, userId: m.userId ?? null }))
      appendLinkedMember(p, adminUser.id, adminUser.name)
      p.tasks = (p.tasks || []).map(t => ({
        id: t.id,
        title: t.title,
        owner: t.owner,
        status: t.status,
        due: t.due,
        description: typeof t.description === 'string' ? t.description : '',
        priority: priorities.includes(t.priority) ? t.priority : 'Normal',
        subtasks: Array.isArray(t.subtasks) ? t.subtasks : [],
        comments: Array.isArray(t.comments) ? t.comments : [],
        createdAt: t.createdAt || stamp,
        updatedAt: t.updatedAt || stamp
      }))
      p.activity = Array.isArray(p.activity) ? p.activity : []
    }
  }
  if (changed) next.revision = (Number.isSafeInteger(next.revision) ? next.revision : 0) + 1
  return { board: changed ? next : board, changed }
}

export function validateVersion(board, req) {
  check(req && typeof req === 'object' && !Array.isArray(req), 'Check the request format.')
  check(
    Number.isSafeInteger(req.revision) && board.revision === req.revision,
    'This board changed in another tab. Review the latest version and try again.',
    409
  )
}

function recordActivity(project, actor, action, text, stamp) {
  if (!Array.isArray(project.activity)) project.activity = []
  project.activity.push({
    id: id(),
    userId: actor?.id ?? null,
    actorName: actor?.name || 'System',
    action,
    summary: text,
    createdAt: stamp
  })
  if (project.activity.length > 100) {
    project.activity.splice(0, project.activity.length - 100)
  }
}

function validateTaskFields(project, req, existing = null) {
  const title = label(req.title, 100, 'Enter a task title between 1 and 100 characters.')
  check(project.members.some(m => m.id === req.owner), 'Choose a member of this project.')
  check(states.includes(req.status), 'Choose a valid task status.')
  check(isValidIsoDate(req.due), 'Choose a valid deadline in YYYY-MM-DD format.')
  const description = optionalText(req.description, 2000, existing ? existing.description || '' : '')
  let priority = existing ? existing.priority || 'Normal' : 'Normal'
  if (req.priority !== undefined) {
    check(priorities.includes(req.priority), 'Choose Low, Normal, or High priority.')
    priority = req.priority
  }
  return { title, status: req.status, owner: req.owner, due: req.due, description, priority }
}

function ownerNameOf(project, ownerId) {
  return project.members.find(m => m.id === ownerId)?.name || 'Unknown'
}

export function mutate(board, req, now = new Date(), actor = null) {
  validateVersion(board, req)
  const b = structuredClone(board)
  const stamp = now.toISOString()
  const { action, projectId, taskId } = req
  const scoped = actor ? b.projects.filter(p => canAccessProject(p, actor)) : b.projects
  const allCodes = new Set(b.projects.map(p => p.inviteCode).filter(Boolean))

  if (action === 'project') {
    const name = label(req.name, 64, 'Enter a project name between 1 and 64 characters.')
    unique(scoped, name)
    const inviteCode = actor && !actor.isGuest ? generateInviteCode(allCodes) : null
    const proj = {
      id: id(),
      name,
      ownerUserId: actor?.id ?? null,
      memberUserIds: actor ? [actor.id] : [],
      inviteCode,
      members: [],
      tasks: [],
      activity: []
    }
    if (actor) appendLinkedMember(proj, actor.id, actor.name)
    recordActivity(proj, actor, 'project', `Created project ${name}.`, stamp)
    b.projects.push(proj)
  } else if (action === 'sample') {
    const name = nextSampleName(scoped)
    const inviteCode = actor && !actor.isGuest ? generateInviteCode(allCodes) : null
    const proj = createSampleProject(name, now, {
      ownerUserId: actor?.id ?? null,
      ownerName: actor?.name ?? null,
      inviteCode
    })
    b.projects.push(proj)
  } else if (action === 'join') {
    check(actor && !actor.isGuest, 'Create a full account to join shared projects.', 403)
    const code = normalizeInviteInput(req.inviteCode)
    check(code.length === 8, 'Enter an eight-character workspace invite code.')
    const target = b.projects.find(p => p.inviteCode && p.inviteCode === code && p.ownerUserId)
    check(target, 'No shared project matches that invite code.', 404)
    if (Array.isArray(target.memberUserIds) && target.memberUserIds.includes(actor.id)) {
      return board
    }
    if (!Array.isArray(target.memberUserIds)) target.memberUserIds = []
    target.memberUserIds.push(actor.id)
    appendLinkedMember(target, actor.id, actor.name)
    recordActivity(target, actor, 'join', `${actor.name} joined the project with an invite code.`, stamp)
  } else {
    const p = b.projects.find(x => x.id === projectId)
    check(p, 'Choose an existing project.', 404)
    if (actor) check(canAccessProject(p, actor), 'Choose an existing project.', 404)

    if (action === 'rotateInvite') {
      check(!actor || (p.ownerUserId === actor.id && !actor.isGuest), 'Only the project owner can rotate the invite code.', 403)
      p.inviteCode = generateInviteCode(allCodes, p.inviteCode)
      recordActivity(p, actor, 'rotateInvite', 'Generated a new project invite code.', stamp)
    } else if (action === 'deleteProject') {
      check(!actor || p.ownerUserId === actor.id, 'Only the project owner can delete this project.', 403)
      b.projects = b.projects.filter(x => x.id !== p.id)
    } else if (action === 'member') {
      const name = label(req.name, 36, 'Enter a member name between 1 and 36 characters.')
      unique(p.members, name)
      p.members.push({ id: id(), name, userId: null })
      recordActivity(p, actor, 'member', `Added ${name} to the team roster.`, stamp)
    } else if (action === 'add') {
      const fields = validateTaskFields(p, req)
      const created = { id: id(), ...fields, subtasks: [], comments: [], createdAt: stamp, updatedAt: stamp }
      p.tasks.push(created)
      recordActivity(p, actor, 'add', `Added "${created.title}" for ${ownerNameOf(p, created.owner)}.`, stamp)
    } else if (action === 'applyTasks') {
      check(Array.isArray(req.tasks) && req.tasks.length >= 1 && req.tasks.length <= 20, 'Select between 1 and 20 proposed tasks to apply.')
      const validated = req.tasks.map(item => {
        check(item && typeof item === 'object', 'Check the proposed task fields.')
        return validateTaskFields(p, item)
      })
      for (const fields of validated) {
        p.tasks.push({ id: id(), ...fields, subtasks: [], comments: [], createdAt: stamp, updatedAt: stamp })
      }
      recordActivity(p, actor, 'applyTasks', `Added ${validated.length} reviewed ${validated.length === 1 ? 'task' : 'tasks'} from AI Studio.`, stamp)
    } else {
      const t = p.tasks.find(x => x.id === taskId)
      check(t, 'Choose a task that still exists.', 404)
      if (!Array.isArray(t.subtasks)) t.subtasks = []
      if (!Array.isArray(t.comments)) t.comments = []

      if (action === 'remove') {
        p.tasks = p.tasks.filter(x => x.id !== t.id)
        recordActivity(p, actor, 'remove', `Deleted "${t.title}".`, stamp)
      } else if (action === 'status') {
        check(states.includes(req.status), 'Choose a valid task status.')
        const prev = t.status
        t.status = req.status
        t.updatedAt = stamp
        const reopened = prev === 'Completed' && req.status !== 'Completed'
        if (reopened) t.reopenCount = (Number(t.reopenCount) || 0) + 1
        recordActivity(
          p,
          actor,
          reopened ? 'reopen' : req.status === 'Completed' ? 'complete' : 'status',
          reopened
            ? `Reopened "${t.title}" for rework (${req.status}).`
            : `Moved "${t.title}" from ${prev} to ${req.status}.`,
          stamp
        )
      } else if (action === 'edit') {
        const prevOwner = ownerNameOf(p, t.owner)
        const prevStatus = t.status
        const fields = validateTaskFields(p, req, t)
        Object.assign(t, fields, { updatedAt: stamp })
        const reopened = prevStatus === 'Completed' && t.status !== 'Completed'
        if (reopened) t.reopenCount = (Number(t.reopenCount) || 0) + 1
        const nextOwner = ownerNameOf(p, t.owner)
        const parts = []
        if (prevStatus !== t.status) parts.push(`status to ${t.status}`)
        if (prevOwner !== nextOwner) parts.push(`owner to ${nextOwner}`)
        recordActivity(
          p,
          actor,
          reopened ? 'reopen' : 'edit',
          reopened
            ? `Reopened "${t.title}" for rework (${t.status}).`
            : parts.length
              ? `Updated "${t.title}" (${parts.join(', ')}).`
              : `Edited "${t.title}".`,
          stamp
        )
      } else if (action === 'subtaskAdd') {
        check(t.subtasks.length < 50, 'A task can hold up to 50 checklist items.')
        const title = label(req.title, 100, 'Enter a checklist item between 1 and 100 characters.')
        t.subtasks.push({ id: id(), title, done: false })
        t.updatedAt = stamp
        recordActivity(p, actor, 'subtaskAdd', `Added checklist item "${title}" on "${t.title}".`, stamp)
      } else if (action === 'subtaskToggle') {
        const st = t.subtasks.find(x => x.id === req.subtaskId)
        check(st, 'Choose a checklist item that still exists.', 404)
        st.done = !st.done
        t.updatedAt = stamp
        recordActivity(p, actor, 'subtaskToggle', `${st.done ? 'Checked' : 'Unchecked'} "${st.title}" on "${t.title}".`, stamp)
      } else if (action === 'subtaskRemove') {
        const st = t.subtasks.find(x => x.id === req.subtaskId)
        check(st, 'Choose a checklist item that still exists.', 404)
        t.subtasks = t.subtasks.filter(x => x.id !== st.id)
        t.updatedAt = stamp
        recordActivity(p, actor, 'subtaskRemove', `Removed checklist item "${st.title}" from "${t.title}".`, stamp)
      } else if (action === 'applySubtasks') {
        check(Array.isArray(req.subtasks) && req.subtasks.length >= 1 && req.subtasks.length <= 20, 'Select between 1 and 20 checklist items to apply.')
        check(t.subtasks.length + req.subtasks.length <= 50, 'A task can hold up to 50 checklist items.')
        const titles = req.subtasks.map(item => label(item?.title, 100, 'Enter a checklist item between 1 and 100 characters.'))
        for (const title of titles) t.subtasks.push({ id: id(), title, done: false })
        t.updatedAt = stamp
        recordActivity(p, actor, 'applySubtasks', `Added ${titles.length} checklist items on "${t.title}".`, stamp)
      } else if (action === 'commentAdd') {
        const text = label(req.text, 1000, 'Enter a comment between 1 and 1000 characters.')
        t.comments.push({
          id: id(),
          userId: actor?.id ?? null,
          authorName: actor?.name || 'Teammate',
          text,
          createdAt: stamp
        })
        if (t.comments.length > 200) t.comments.splice(0, t.comments.length - 200)
        t.updatedAt = stamp
        recordActivity(p, actor, 'commentAdd', `Commented on "${t.title}".`, stamp)
      } else {
        check(false, 'Choose a supported action.')
      }
    }
  }

  b.revision++
  return b
}
