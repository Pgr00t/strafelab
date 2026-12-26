/** Serves the app's own pages and receives CS2's messages, on this computer only. */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain',
}
const PORT = 47815
const LARGEST = 1_000_000

/** `maps` holds the downloaded map images, which live outside the program's own folder. */
export function serve(pages: string, maps: string, token: string, onGame: (message: any) => void): Promise<number> {
  const server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/game') return receive(req, res, token, onGame)
    if (req.method !== 'GET') return void res.writeHead(405).end()
    let path: string
    let root = pages
    try {
      let name = decodeURIComponent(new URL(req.url!, 'http://x').pathname)
      if (name.startsWith('/maps/')) {
        root = maps
        name = name.slice('/maps'.length)
      }
      path = normalize(join(root, name))
    } catch {
      return void res.writeHead(400).end()
    }
    if (path.endsWith(sep)) path = join(path, 'index.html')
    if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile()) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' })
    createReadStream(path).pipe(res)
  })
  const listen = (port: number) =>
    new Promise<number>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => resolve((server.address() as { port: number }).port))
    })
  // The browser ties remembered choices to the port, so it stays the same unless something else uses it.
  return listen(PORT).catch(() => listen(0))
}

function receive(req: IncomingMessage, res: ServerResponse, token: string, onGame: (m: any) => void) {
  let body = ''
  req.setEncoding('utf8')
  req.on('data', (part) => {
    body += part
    if (body.length > LARGEST) req.destroy()
  })
  req.on('end', () => {
    // CS2 waits for the answer before it sends the next message.
    let message: any = null
    try {
      message = JSON.parse(body)
    } catch {}
    if (message?.auth?.token !== token) return void res.writeHead(403).end()
    res.writeHead(200).end()
    delete message.auth
    onGame(message)
  })
}
