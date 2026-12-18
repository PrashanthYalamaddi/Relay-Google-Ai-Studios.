export async function api(path, data) {
  const response = await fetch(
    '/api/' + path,
    data !== undefined
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : {}
  )
  let value = {}
  try {
    value = await response.json()
  } catch {
    value = {}
  }
  if (!response.ok) {
    throw Object.assign(Error(value.error || 'The request could not be completed.'), {
      status: response.status,
      board: value.board
    })
  }
  return value
}

export function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function csvCell(value) {
  let s = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function exportProjectCsv(project) {
  const ownerOf = id => project.members.find(m => m.id === id)?.name || ''
  const header = ['Title', 'Owner', 'Status', 'Priority', 'Due Date', 'Checklist Done', 'Checklist Total', 'Notes']
  const rows = project.tasks.map(t => [
    t.title,
    ownerOf(t.owner),
    t.status,
    t.priority || 'Normal',
    t.due,
    (t.subtasks || []).filter(s => s.done).length,
    (t.subtasks || []).length,
    t.description || ''
  ])
  const csv = [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'
  downloadFile(`${slug}-tasks.csv`, csv, 'text/csv; charset=utf-8')
}

export function exportProjectJson(project) {
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'
  const safe = { ...project }
  delete safe.inviteCode
  downloadFile(`${slug}-tasks.json`, JSON.stringify(safe, null, 2) + '\n', 'application/json; charset=utf-8')
}
