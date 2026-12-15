import { beforeEach, describe, expect, it, vi } from 'vitest'

const getIcon = vi.fn<(id: string) => Promise<string | null>>()
vi.mock('../lib/api', () => ({ api: { getIcon: (id: string) => getIcon(id) } }))

const { refreshServerIcon } = await import('./useServerIcon')

function deferred() {
  let resolve!: (v: string | null) => void
  const promise = new Promise<string | null>((r) => (resolve = r))
  return { promise, resolve }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('refreshServerIcon', () => {
  beforeEach(() => getIcon.mockReset())

  it('refetches once after an in-flight fetch when refreshed meanwhile', async () => {
    const first = deferred()
    const second = deferred()
    getIcon.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    refreshServerIcon('a')
    refreshServerIcon('a')
    refreshServerIcon('a')
    expect(getIcon).toHaveBeenCalledTimes(1)

    first.resolve('old')
    await flush()
    expect(getIcon).toHaveBeenCalledTimes(2)

    second.resolve('new')
    await flush()
    expect(getIcon).toHaveBeenCalledTimes(2)
  })

  it('fetches only once when nothing asks again while in flight', async () => {
    getIcon.mockResolvedValueOnce('x')
    refreshServerIcon('b')
    await flush()
    expect(getIcon).toHaveBeenCalledTimes(1)
  })
})
