import { useEffect, useState, type ReactNode } from 'react'
import type { NetInfo } from '../../../../../shared/types'
import { ErrorText } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'
import { orderLanIps } from '../../../lib/lanAddresses'
import { Address } from './parts'

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="w-4 shrink-0 text-right font-semibold text-muted">{n}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  )
}

/** Opening the port by hand, for routers that don't do it for you. */
export function PortForwarding({ port }: { port: number }) {
  const [info, setInfo] = useState<NetInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Only asked for once this is open: finding the internet address takes a request to a website.
  useEffect(() => {
    let alive = true
    api
      .netInfo(port)
      .then((net) => alive && setInfo({ ...net, lanIps: orderLanIps(net.lanIps) }))
      .catch((err) => alive && setError(errorMessage(err)))
    return () => {
      alive = false
    }
  }, [port])

  const lan = info?.lanIps[0]
  return (
    <div className="mt-3 border-t border-border pt-4">
      <h3 className="font-semibold">Port forwarding by hand</h3>
      <ol className="mt-3 max-w-[70ch] space-y-3">
        <Step n={1}>
          Open your router’s page in a browser. It is often{' '}
          <code className="font-mono">192.168.0.1</code> or{' '}
          <code className="font-mono">192.168.1.1</code>; the router itself usually has it on a
          sticker.
        </Step>
        <Step n={2}>Look for port forwarding. Some routers call it NAT or a virtual server.</Step>
        <Step n={3}>
          Send <strong className="font-semibold">TCP port {port}</strong> to this PC
          {lan && (
            <>
              , <code className="font-mono">{lan}</code>
            </>
          )}
          .
        </Step>
        <Step n={4}>
          If Windows asks whether Java may use the network, say yes. Said no before? In Windows
          Security, open Firewall &amp; network protection, then “Allow an app through firewall”,
          and tick Java.
        </Step>
        <Step n={5}>
          <p className="mb-2">Send your friends this address.</p>
          {error ? (
            <ErrorText>{error}</ErrorText>
          ) : !info ? (
            <p className="text-muted">Looking it up…</p>
          ) : info.publicIp ? (
            <div className="max-w-md">
              <Address value={`${info.publicIp}:${port}`} />
            </div>
          ) : (
            <p className="text-warn">
              Blockhost couldn’t find your internet address. Search the web for “what is my IP”.
            </p>
          )}
        </Step>
      </ol>
      <p className="mt-4 max-w-[70ch] text-[13px] text-muted">
        Still no luck? Some internet providers share one address between many homes, and then this
        can’t work. Ask them for a public IP address, or use playit.gg.
      </p>
    </div>
  )
}
