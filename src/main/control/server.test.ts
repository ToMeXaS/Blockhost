import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../errors'
import { tempDir } from '../test-utils'
import { ControlServer } from './server'

const open: ControlServer[] = []
afterEach(() => open.splice(0).forEach((s) => s.dispose()))

async function setup(allowed = true) {
  const file = join(await tempDir(), 'control.json')
  const state = { allowed }
  const run = vi.fn(async (request: unknown) => `did ${JSON.stringify(request)}`)
  const control = new ControlServer({ file, allowed: () => state.allowed, run })
  open.push(control)
  await control.sync()
  const address = async (): Promise<{ pipe: string; token: string }> =>
    JSON.parse(await readFile(file, 'utf8'))
  return { control, file, state, run, address }
}

function ask(pipe: string, text: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let answer = ''
    const socket = connect(pipe, () => socket.write(text))
    socket.setEncoding('utf8')
    socket.on('data', (part) => (answer += part))
    socket.on('error', reject)
    socket.on('close', () => resolve(answer ? JSON.parse(answer) : null))
  })
}

describe('ControlServer', () => {
  it('passes a request on without the token, and answers it', async () => {
    const { run, address } = await setup()
    const { pipe, token } = await address()
    const answer = await ask(
      pipe,
      `${JSON.stringify({ token, command: 'send', text: 'say hé' })}\n`
    )
    expect(run).toHaveBeenCalledWith({ command: 'send', text: 'say hé' })
    expect(answer).toEqual({ ok: true, message: 'did {"command":"send","text":"say hé"}' })
  })

  it('answers with what went wrong', async () => {
    const { run, address } = await setup()
    run.mockRejectedValueOnce(new AppError('PLAYERS_ONLINE', '1 player online'))
    const { pipe, token } = await address()
    expect(await ask(pipe, `${JSON.stringify({ token, command: 'stop' })}\n`)).toEqual({
      ok: false,
      code: 'PLAYERS_ONLINE',
      message: '1 player online'
    })
  })

  it.each(['{"command":"status"}', '{"token":"wrong","command":"status"}', '{"token":7}', 'null'])(
    'refuses %s, which does not know the token',
    async (request) => {
      const { run, address } = await setup()
      const { pipe } = await address()
      expect(await ask(pipe, `${request}\n`)).toMatchObject({ ok: false, code: 'FORBIDDEN' })
      expect(run).not.toHaveBeenCalled()
    }
  )

  it('survives nonsense and requests without an end', async () => {
    const { run, address } = await setup()
    const { pipe, token } = await address()
    expect(await ask(pipe, 'hello\n')).toMatchObject({ ok: false, code: 'INVALID_INPUT' })
    expect(await ask(pipe, 'x'.repeat(20_000))).toMatchObject({ ok: false, code: 'INVALID_INPUT' })
    expect(run).not.toHaveBeenCalled()
    expect(await ask(pipe, `${JSON.stringify({ token, command: 'status' })}\n`)).toMatchObject({
      ok: true
    })
  })

  it('listens only while a server allows it', async () => {
    const { control, file, state, address } = await setup(false)
    expect(existsSync(file)).toBe(false)
    state.allowed = true
    await control.sync()
    const first = await address()
    await control.sync()
    expect(await address()).toEqual(first)
    state.allowed = false
    await control.sync()
    expect(existsSync(file)).toBe(false)
    await expect(ask(first.pipe, '{}\n')).rejects.toThrow()
    state.allowed = true
    await control.sync()
    expect((await address()).token).not.toBe(first.token)
  })

  it('stops for good when the app quits', async () => {
    const { control, file, address } = await setup()
    const { pipe } = await address()
    control.dispose()
    expect(existsSync(file)).toBe(false)
    await expect(ask(pipe, '{}\n')).rejects.toThrow()
    await control.sync()
    expect(existsSync(file)).toBe(false)
  })
})
