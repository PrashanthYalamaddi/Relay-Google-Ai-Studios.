import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { start } from '../server.mjs'

let app

export default async function relay(request, response) {
  const url = new URL(request.url, 'https://relay.invalid')
  const path = url.searchParams.get('__relay_path')
  if (path && /^(?:domain\.mjs|api\/[a-z0-9/-]+)$/.test(path)) {
    url.searchParams.delete('__relay_path')
    request.url = '/' + path + url.search
  }
  app ??= start({ folder: join(tmpdir(), 'relay-vercel-demo'), hostedDemo: true })
  const { handler } = await app
  return handler(request, response)
}
