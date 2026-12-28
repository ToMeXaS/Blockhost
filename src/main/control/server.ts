import { randomBytes, timingSafeEqual } from 'node:crypto'
import { rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AppError, toApiError } from '../errors'

const MAX_REQUEST_CHARS = 8192
const REQUEST_TIMEOUT_MS = 5000

export interface ControlServerDeps {
  /** Tells the `blockhost` command where to connect; only the user's own account can read it. */
  file: string
  /** Whether any server allows it. Nothing listens while none does. */
  allowed: () => boolean
  run: (request: unknown) => Promise<string>
}

/**
 * Lets the `blockhost` command reach the running app over a named pipe, so no network port is
 * opened. A request is one line of JSON with the token from `file`, and its answer is one too.
 * The token matters: Windows file sharing can pass a pipe on to someone signed in from another PC.
 */
export class ControlServer {
  private server: Server | null = null
  private readonly sockets = new Set<Socket>()
  private syncing: Promise<void> = Promise.resolve()
  private disposed = false

  constructor(private readonly deps: ControlServerDeps) {}

  /** Starts or stops listening; call it after anything that may change `allowed`. */
  sync(): Promise<void> {
    this.syncing = this.syncing.then(async () => {
      const wanted = !this.disposed && this.deps.allowed()
      if (wanted && !this.server) await this.listen()
      if (!wanted && this.server) this.close()
    })
    return this.syncing
  }

  /** Synchronous, so it still works while the app is quitting. */
  dispose(): void {
    this.disposed = true
    this.close()
  }

  private async listen(): Promise<void> {
    const name = `blockhost-${randomBytes(16).toString('hex')}`
    const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), name)
    const token = randomBytes(32).toString('hex')
    const server = createServer((socket) => this.serve(socket, token))
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(pipe, resolve)
      })
      server.on('error', (err) => console.warn('Blockhost: control pipe failed', err))
      this.server = server
      await writeFile(this.deps.file, JSON.stringify({ pipe, token }), { mode: 0o600 })
      if (this.disposed) this.close()
    } catch (err) {
      server.close()
      this.server = null
      console.warn('Blockhost: programs can’t control servers', err)
    }
  }

  private close(): void {
    if (!this.server) return
    this.server.close()
    this.server = null
    for (const socket of this.sockets) socket.destroy()
    rmSync(this.deps.file, { force: true })
  }

  private serve(socket: Socket, token: string): void {
    let text = ''
    let answered = false
    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    // A program that went away early doesn't need its answer.
    socket.on('error', () => socket.destroy())
    socket.setTimeout(REQUEST_TIMEOUT_MS, () => socket.destroy())
    socket.setEncoding('utf8')
    socket.on('data', (part: string) => {
      if (answered) return
      text += part
      const end = text.indexOf('\n')
      if (end < 0 && text.length <= MAX_REQUEST_CHARS) return
      answered = true
      socket.setTimeout(0)
      void this.answer(end < 0 ? '' : text.slice(0, end), token).then((answer) => {
        if (!socket.destroyed) socket.end(`${JSON.stringify(answer)}\n`)
      })
    })
  }

  private async answer(line: string, token: string): Promise<object> {
    try {
      return { ok: true, message: await this.deps.run(checked(line, token)) }
    } catch (err) {
      const { code, message } = toApiError(err)
      return { ok: false, code, message }
    }
  }
}

/** The request without its token, once that has proved right. */
function checked(line: string, token: string): unknown {
  let input: unknown
  try {
    input = JSON.parse(line)
  } catch {
    throw new AppError('INVALID_INPUT', 'This is not a request that Blockhost knows')
  }
  const { token: given, ...request } = (input ?? {}) as Record<string, unknown>
  const [a, b] = [Buffer.from(String(given)), Buffer.from(token)]
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError('FORBIDDEN', 'This request did not come with the right token')
  }
  return request
}
