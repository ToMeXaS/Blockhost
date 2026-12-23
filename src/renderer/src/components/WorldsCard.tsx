import { useEffect, useState } from 'react'
import type { ServerView, WorldDimension, WorldInfo } from '../../../shared/types'
import { api } from '../lib/api'
import { DIMENSION_LABEL, dimensionOf, formatBytes, formatCount } from '../lib/format'
import type { BlockId } from '../lib/blocks'
import { BlockTile } from './BlockTile'
import { Card } from './ui'

const SCAN_INTERVAL_MS = 60_000
const DIMENSION_BLOCK: Record<WorldDimension, BlockId> = {
  overworld: 'grass',
  nether: 'crimson',
  end: 'end'
}
/** Re-asks where players are; the main process throttles the actual commands. */
const DIMENSION_POLL_MS = 15_000

/** The server's dimensions with their size, generated chunks and who is in each. */
export function WorldsCard({ server }: { server: ServerView }) {
  const [worlds, setWorlds] = useState<WorldInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [dimensions, setDimensions] = useState<Record<string, string>>({})
  const running = server.status === 'running'

  useEffect(() => {
    let alive = true
    const scan = () =>
      api
        .worldsGet(server.id)
        .then((list) => {
          if (!alive) return
          setWorlds(list)
          setFailed(false)
        })
        .catch(() => {
          if (alive) setFailed(true)
        })
    void scan()
    const timer = running ? setInterval(() => void scan(), SCAN_INTERVAL_MS) : undefined
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [server.id, running])

  useEffect(() => {
    setDimensions({})
    if (!running) return
    let alive = true
    const load = () =>
      api
        .getPlayers(server.id)
        .then((lists) => {
          if (alive) setDimensions(lists.dimensions)
        })
        .catch(() => {})
    void load()
    const timer = setInterval(() => void load(), DIMENSION_POLL_MS)
    const off = api.on('players:changed', (event) => {
      if (event.serverId === server.id) void load()
    })
    return () => {
      alive = false
      clearInterval(timer)
      off()
    }
  }, [server.id, running])

  const onlineIn = (dimension: WorldDimension): number =>
    Object.values(dimensions).filter((id) => dimensionOf(id) === dimension).length

  return (
    <Card title="Worlds">
      {failed ? (
        <p className="text-[13px] text-muted">Couldn&apos;t read the world folders.</p>
      ) : worlds === null ? (
        <p className="text-[13px] text-muted">Loading…</p>
      ) : worlds.length === 0 ? (
        <p className="text-[13px] text-muted">Start the server once to generate the world.</p>
      ) : (
        <ul className="-my-1.5">
          {worlds.map((world) => (
            <li
              key={world.dimension}
              title={world.folder}
              className="flex items-center gap-2.5 py-1.5"
            >
              <BlockTile block={DIMENSION_BLOCK[world.dimension]} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-text">{DIMENSION_LABEL[world.dimension]}</span>
                <span className="block truncate text-xs text-muted">
                  {formatCount(world.chunks)} chunks
                  {onlineIn(world.dimension) > 0 && `, ${onlineIn(world.dimension)} online`}
                </span>
              </span>
              <span className="shrink-0 text-[13px] text-muted">{formatBytes(world.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
