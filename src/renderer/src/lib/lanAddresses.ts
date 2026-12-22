/** How likely friends on the same network can reach an address: lower is likelier. */
function rank(ip: string): number {
  if (ip.startsWith('192.168.56.')) return 4 // VirtualBox's default host-only network
  if (ip.startsWith('192.168.')) return 0
  if (ip.startsWith('10.')) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2 // private, but often WSL, Hyper-V or Docker
  return 3 // e.g. a VPN such as Tailscale (100.64.0.0/10)
}

/** The PC's network addresses with the likeliest home-network one first. A guess, not a check. */
export function orderLanIps(ips: string[]): string[] {
  return [...ips].sort((a, b) => rank(a) - rank(b))
}
