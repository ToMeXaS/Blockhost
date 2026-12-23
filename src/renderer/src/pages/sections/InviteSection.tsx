import { useEffect, useRef, useState } from 'react'
import type { ServerView } from '../../../../shared/types'
import { ErrorText, readableClass, TextLink } from '../../components/ui'
import { useUpnpStatus } from '../../hooks/useUpnpStatus'
import { api, errorMessage } from '../../lib/api'
import { orderLanIps } from '../../lib/lanAddresses'
import { Address } from './invite/parts'
import { PlayitWay } from './invite/PlayitWay'
import { PortForwarding } from './invite/PortForwarding'
import { RouterWay } from './invite/RouterWay'

/** How to join, by who is joining: friends elsewhere, friends at home, and you. */
export function InviteSection({
  server,
  onChanged
}: {
  server: ServerView
  onChanged: () => void
}) {
  const [lanIps, setLanIps] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [byHand, setByHand] = useState(false)
  const [allLan, setAllLan] = useState(false)
  const byHandRef = useRef<HTMLDivElement>(null)
  const [upnp, setUpnp] = useUpnpStatus(server.id, `${server.upnp === true}:${server.status}`)

  useEffect(() => {
    api
      .lanIps()
      .then((ips) => setLanIps(orderLanIps(ips)))
      .catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => {
    if (byHand) byHandRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [byHand])

  const routerFailed =
    server.upnp === true && ['no-router', 'cgnat', 'error'].includes(upnp?.state ?? '')
  const lan = lanIps?.slice(0, allLan ? undefined : 1) ?? []
  const more = (lanIps?.length ?? 0) - 1

  return (
    <div className={`${readableClass} space-y-3 pb-2`}>
      <section className="rounded-card bg-panel px-[18px] py-4">
        <h2 className="text-lg font-semibold leading-6">Friends over the internet</h2>
        <p className="mb-3.5 mt-0.5 text-muted">Pick one. You get an address to send them.</p>
        <div className="grid grid-cols-2 gap-3">
          <RouterWay
            server={server}
            status={upnp}
            setStatus={setUpnp}
            onChanged={onChanged}
            onHelp={() => setByHand(true)}
          />
          <PlayitWay server={server} recommended={routerFailed} onChanged={onChanged} />
        </div>
        <div ref={byHandRef} className="pt-3.5">
          <TextLink onClick={() => setByHand(!byHand)}>
            {byHand ? 'Hide port forwarding' : 'Set up port forwarding by hand'}
          </TextLink>
          {byHand && <PortForwarding port={server.port} />}
        </div>
      </section>

      <div className="grid grid-cols-2 items-start gap-3">
        <section className="rounded-card bg-panel px-[18px] py-4">
          <h2 className="text-[15px] font-semibold">Friends on your Wi-Fi</h2>
          <p className="mb-3 mt-0.5 text-[13px] text-muted">Anyone in the same house or network.</p>
          {error && <ErrorText>{error}</ErrorText>}
          {lanIps?.length === 0 && (
            <p className="text-muted">This PC isn’t connected to a network.</p>
          )}
          <div className="space-y-2">
            {lan.map((ip) => (
              <Address key={ip} value={`${ip}:${server.port}`} />
            ))}
          </div>
          {more > 0 && !allLan && (
            <div className="mt-2.5">
              <TextLink onClick={() => setAllLan(true)}>
                Doesn’t work? Show {more} other {more === 1 ? 'address' : 'addresses'}
              </TextLink>
            </div>
          )}
        </section>
        <section className="rounded-card bg-panel px-[18px] py-4">
          <h2 className="text-[15px] font-semibold">You, on this PC</h2>
          <p className="mb-3 mt-0.5 text-[13px] text-muted">
            In Minecraft: Multiplayer, then Add Server.
          </p>
          <Address value={`localhost:${server.port}`} />
        </section>
      </div>
    </div>
  )
}
