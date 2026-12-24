// Cloudflare Pages root gnosis/frontend, Node 22.14+, output dist.
// Build command: npm ci && node ../../deploy/micro/pages.mjs
import { build } from '../../gnosis/frontend/node_modules/vite/dist/node/index.js'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('../../gnosis/frontend/', import.meta.url)))
const check = process.argv.includes('--check')
const origin = check ? 'https://api.example.invalid' : process.env.GNOSIS_API_ORIGIN
if (!/^https:\/\/[a-z0-9.-]+$/.test(origin) || new URL(origin).origin !== origin)
  throw Error('Set GNOSIS_API_ORIGIN to the HTTPS gateway origin without a trailing slash')
process.env.VITE_API_URL = origin + '/api'
process.env.VITE_SOCKET_URL = origin
let rewritten = false
const result = await build({build:{write: !check}, plugins: [{
  name: 'pages-review-origin', enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/LandingPage.jsx')) return
    rewritten = code.includes('fetch("/api/content/reviews/approved")')
    return code.replace('fetch("/api/content/reviews/approved")',
      'fetch("' + origin + '/api/content/reviews/approved")')
  }
}]})
if (!rewritten) throw Error('Check landing page API routing before publishing')
const headers = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${origin} ${origin.replace('https:', 'wss:')}; object-src 'none'; frame-ancestors 'none'; base-uri 'self'
`
if (check) {
  const js = result.output.map(o => o.code || '').join('\n')
  if (!js.includes(origin + '/api/content/reviews/approved') ||
      !result.output.some(o => o.fileName === 'index.html') ||
      !headers.includes('wss://api.example.invalid')) throw Error('Pages output mismatch')
  console.log('Pages bundle, landing API URL and WSS policy verified in memory')
} else await writeFile('dist/_headers', headers)
