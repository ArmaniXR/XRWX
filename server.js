import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {handleFronts} from './fronts.js'
import {handleWeather} from './weather.js'
import {handleGoes} from './goes.js'

const types = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', svg: 'image/svg+xml', jpg: 'image/jpeg',
  webmanifest: 'application/manifest+json'
}
function fail(res, code, error) {
  if (res.headersSent) return res.end()
  res.writeHead(code, {'Content-Type':'application/json'})
  res.end(JSON.stringify({error}))
}
export function server() {
  return createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://aframe.io/releases/1.7.1/aframe.min.js https://cdn.jsdelivr.net/npm/aframe@1.7.1/dist/aframe-master.min.js; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    res.setHeader('Cache-Control', 'no-store')
    if (!['GET','HEAD'].includes(req.method)) return fail(res,405,'GET or HEAD only')
    try {
      const url = new URL(req.url, 'http://localhost')
      const path = url.pathname
      if (path === '/api/health') {
        res.writeHead(200, {'Content-Type':'application/json'})
        return res.end('{"ok":true,"version":"2.2.0"}')
      }
      if (path === '/api/fronts') return await handleFronts(req,res,url)
      if (path.startsWith('/api/goes')) return await handleGoes(req,res,url)
      if (path.startsWith('/api/')) return await handleWeather(req,res,url)

      const file = path === '/' ? 'index.html' : path.slice(1)
      const ext = file.split('.').pop()
      if (!/^[\w-]+\.[a-z]+$/i.test(file) || !Object.hasOwn(types,ext)) return fail(res,404,'Not found')
      const bytes = await readFile(new URL('./public/'+file,import.meta.url))
      res.writeHead(200, {'Content-Type': types[ext], 'Content-Length': bytes.length,
        'Cache-Control': ext==='jpg' ? 'public, max-age=86400' : 'no-cache'})
      res.end(bytes)
    } catch (err) {
      if (err.code === 'ENOENT') return fail(res,404,'Not found')
      fail(res,502,'This feed is temporarily unavailable')
    }
  })
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000)
  server().listen(port,process.env.HOST || '0.0.0.0',()=>console.log('XRWX 2.2 on port '+port))
}
