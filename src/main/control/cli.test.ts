import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError } from '../errors'
import { tempDir } from '../test-utils'
import { ControlServer } from './server'

const SCRIPT = resolve('cli/blockhost.cmd')

/** The command that is shipped with the app, against a real pipe. */
describe.skipIf(process.platform !== 'win32')('blockhost.cmd', () => {
  const run = vi.fn(async (_request: unknown) => 'fine é')
  let control: ControlServer
  let dataDir: string

  beforeAll(async () => {
    dataDir = await tempDir()
    control = new ControlServer({ file: join(dataDir, 'control.json'), allowed: () => true, run })
    await control.sync()
  })
  afterAll(() => control.dispose())

  function blockhost(args: string[], input = '', data = dataDir) {
    return new Promise<{ code: number | null; out: string; err: string }>((done) => {
      const quoted = args.map((a) => `"${a}"`).join(' ')
      const child = spawn(`"${SCRIPT}" ${quoted}`, {
        shell: true,
        cwd: dirname(SCRIPT),
        env: { ...process.env, BLOCKHOST_DATA: data }
      })
      let out = ''
      let err = ''
      child.stdout.setEncoding('utf8').on('data', (d) => (out += d))
      child.stderr.setEncoding('utf8').on('data', (d) => (err += d))
      child.on('close', (code) => done({ code, out: out.trim(), err: err.trim() }))
      child.stdin.end(input, 'utf8')
    })
  }

  it('sends what was typed and prints the answer', async () => {
    expect(await blockhost(['restart', 'Paper 26.4.1', '--force'])).toEqual({
      code: 0,
      out: 'fine é',
      err: ''
    })
    expect(run).toHaveBeenLastCalledWith({
      command: 'restart',
      server: 'Paper 26.4.1',
      force: true
    })
  }, 20_000)

  it('takes a command with quotes from its input', async () => {
    const text = 'tellraw @a {"text":"Labas, ąžuole"}'
    await blockhost(['send', 'Paper 26.4.1'], `${text}\n`)
    expect(run).toHaveBeenLastCalledWith({ command: 'send', server: 'Paper 26.4.1', text })
  }, 20_000)

  it('fails with the reason', async () => {
    run.mockRejectedValueOnce(new AppError('PLAYERS_ONLINE', '1 player online: Alex.'))
    expect(await blockhost(['stop', 'Paper 26.4.1'])).toEqual({
      code: 1,
      out: '',
      err: '1 player online: Alex.'
    })
  }, 20_000)

  it('explains itself, and says when nothing is listening', async () => {
    const [help, noServer, noText, nothing] = await Promise.all([
      blockhost([]),
      blockhost(['restart']),
      blockhost(['send', 'Paper 26.4.1']),
      blockhost(['status'], '', await tempDir())
    ])
    expect(help).toMatchObject({ code: 1, out: expect.stringContaining('blockhost restart') })
    expect(noServer).toEqual(help)
    expect(noText).toEqual(help)
    expect(nothing).toMatchObject({ code: 1, err: expect.stringContaining('Let programs control') })
  }, 20_000)
})
