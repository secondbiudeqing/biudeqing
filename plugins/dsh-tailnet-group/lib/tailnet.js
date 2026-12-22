/** Tailscale discovery helpers. All failures are reported as data, never thrown to callers. */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'

export function isTailscaleIpv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || ''))
  if (!m) return false
  return Number(m[1]) === 100 && Number(m[2]) >= 64 && Number(m[2]) <= 127
}

export function localTailscaleIps() {
  const out = []
  try {
    for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
      for (const address of addresses || []) {
        if (address?.family !== 'IPv4' || address.internal) continue
        if (isTailscaleIpv4(address.address) && !out.includes(address.address)) out.push(address.address)
      }
    }
  } catch { /* no interfaces */ }
  return out
}

function candidateBinary() {
  if (process.env.TAILSCALE_BIN) return process.env.TAILSCALE_BIN
  if (process.platform === 'win32') {
    const standard = 'C:\\Program Files\\Tailscale\\tailscale.exe'
    if (fs.existsSync(standard)) return standard
  }
  return 'tailscale'
}

function tailscaleStatus(binary, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false
    const done = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    let child
    try {
      child = execFile(
        binary,
        ['status', '--json'],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
        (error, stdout, stderr) => {
          if (error) {
            done({ ok: false, error: String(stderr || error.message || error).trim().slice(0, 300) })
            return
          }
          try { done({ ok: true, json: JSON.parse(stdout) }) } catch {
            done({ ok: false, error: 'Tailscale status 输出不是 JSON' })
          }
        },
      )
      child.on('error', (error) => done({ ok: false, error: String(error?.message || error).slice(0, 300) }))
    } catch (error) {
      done({ ok: false, error: String(error?.message || error).slice(0, 300) })
    }
  })
}

function trimDns(value) {
  return String(value || '').replace(/\.$/, '').trim()
}

function ipv4s(value) {
  return Array.isArray(value) ? value.filter((ip) => /^\d{1,3}(\.\d{1,3}){3}$/.test(String(ip))) : []
}

function urlFor(host, port) {
  return `http://${host}:${port}`
}

/**
 * Discover this machine's tailnet address and online tailnet peers.
 * Uses the local `tailscale status --json` CLI when accessible; the interface
 * address scan still works when the CLI is unavailable or denied.
 */
export async function discoverTailscale({ port = 8791, timeoutMs = 5000, binary = candidateBinary() } = {}) {
  const interfaceIps = localTailscaleIps()
  const result = {
    cliOk: false,
    error: '',
    port,
    self: {
      hostName: os.hostname(),
      dnsName: '',
      ips: interfaceIps.slice(),
    },
    candidates: [],
  }
  const status = await tailscaleStatus(binary, timeoutMs)
  if (!status.ok) {
    result.error = status.error || 'Tailscale CLI 不可用'
    return result
  }
  result.cliOk = true
  const json = status.json || {}
  const self = json.Self || {}
  const selfIps = ipv4s(self.TailscaleIPs)
  result.self = {
    hostName: String(self.HostName || os.hostname()),
    dnsName: trimDns(self.DNSName),
    ips: [...new Set([...selfIps, ...interfaceIps])],
  }
  const byUrl = new Map()
  const add = (peer, isOnline) => {
    const ips = ipv4s(peer?.TailscaleIPs)
    const tsIp = ips.find(isTailscaleIpv4) || ips[0]
    const dns = trimDns(peer?.DNSName)
    const host = tsIp || dns
    if (!host) return
    const url = urlFor(host, port)
    if (byUrl.has(url)) return
    if (tsIp && result.self.ips.includes(tsIp)) return
    byUrl.set(url, {
      hostName: String(peer?.HostName || peer?.DNSName || host).replace(/\.$/, ''),
      dnsName: dns,
      ips,
      os: String(peer?.OS || ''),
      online: isOnline,
      url,
    })
  }
  for (const peer of Object.values(json.Peer || {})) add(peer, peer?.Online === true)
  result.candidates = [...byUrl.values()].sort((a, b) => Number(b.online) - Number(a.online) || a.hostName.localeCompare(b.hostName))
  return result
}
