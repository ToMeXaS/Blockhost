import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'

interface State {
  restartAt: number | null
  attempt: number
}

/** Pending auto-restart after a crash: when it fires and a live countdown. */
export function useAutoRestart(serverId: string): {
  restartAt: number | null
  attempt: number
  secondsLeft: number | null
  cancel: () => Promise<void>
} {
  const [state, setState] = useState<State>({ restartAt: null, attempt: 0 })
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setState({ restartAt: null, attempt: 0 })
    let alive = true
    api
      .autoRestartState(serverId)
      .then((e) => {
        if (alive) setState({ restartAt: e.restartAt, attempt: e.attempt })
      })
      .catch(() => {})
    const off = api.on('server:autoRestart', (e) => {
      if (e.serverId === serverId) setState({ restartAt: e.restartAt, attempt: e.attempt })
    })
    return () => {
      alive = false
      off()
    }
  }, [serverId])

  const { restartAt } = state
  useEffect(() => {
    if (restartAt === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [restartAt])

  const secondsLeft = restartAt === null ? null : Math.max(0, Math.ceil((restartAt - now) / 1000))

  const cancel = useCallback(() => api.cancelAutoRestart(serverId), [serverId])

  return { restartAt, attempt: state.attempt, secondsLeft, cancel }
}
