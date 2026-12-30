/**
 * TailnetGroupService v2 — live room bridge.
 *
 * Each DSH conversation stays in its own device/workspace/runtime. A room is a
 * shared, ordered message log hosted by one coordinator node. Every member node
 * keeps a local binding for its own session, forwards that session's human
 * messages and final assistant replies to the room, polls for new room messages,
 * and injects remote messages into the local session (human messages may wake
 * the local agent; assistant messages are context only).
 */
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {
  MAX_CACHE_MESSAGES,
  MAX_GROUP_MEMBERS,
  MAX_ROOM_MESSAGES,
  loadState,
  newId,
  newToken,
  normalizeConfig,
  normalizeMemberSummary,
  normalizeMessage,
  nowIso,
  saveState,
  trimState,
} from './store.js'
import { extractText, truncateText } from './prompt.js'
import { discoverTailscale, localTailscaleIps } from './tailnet.js'

export const PROTOCOL_VERSION = 5
export const SERVICE_TAG = 'dsh-tailnet-group'
const MAX_BODY_BYTES = 1024 * 1024
const RELAY_PREFIX = 'tn-room-'
const SEED_PREFIX = 'tn-seed-'
const MIN_PEER_VERSION = '2.2.1'
const MAX_HISTORY_MESSAGES = 8
const MAX_HISTORY_CHARS = 9000
const MAX_WORK_CONTEXT_CHARS = 8000
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_FILE_BODY_BYTES = 40 * 1024 * 1024
const MAX_AUTO_FILES_PER_EVENT = 20
const DEFAULT_FILE_DIR_NAME = 'tailnet-group-files'
const SYNCED_FILE_SKIP = ['node_modules', '.git', '.venv', '__pycache__', DEFAULT_FILE_DIR_NAME]

export class ServiceError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'ServiceError'
    this.status = status
    this.code = code
  }
}

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value))
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function errorMessage(error) {
  const message = String(error?.message || error || '未知错误')
  return message.length > 600 ? `${message.slice(0, 597)}…` : message
}

function normalizePeerUrl(value) {
  let url
  try { url = new URL(String(value || '').trim()) } catch {
    throw new ServiceError(400, 'bad-url', '节点地址不是合法的 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ServiceError(400, 'bad-url', '节点地址需以 http:// 或 https:// 开头')
  }
  if (url.username || url.password) throw new ServiceError(400, 'bad-url', '节点地址中请勿包含用户名或口令，口令写在单独的输入框')
  if (url.search || url.hash) throw new ServiceError(400, 'bad-url', '节点地址请只填写协议、主机和端口')
  return url.origin
}

function validHost(value) {
  const host = String(value || '').trim()
  return !!host && host.length <= 120 && /^[A-Za-z0-9._:\-\[\]]+$/.test(host)
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new ServiceError(413, 'body-too-large', '请求内容过大'))
        try { req.destroy() } catch { /* ignore */ }
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed && typeof parsed === 'object' ? parsed : {})
      } catch {
        reject(new ServiceError(400, 'bad-json', '请求内容不是合法 JSON'))
      }
    })
    req.on('error', (error) => reject(error))
  })
}

function sendJson(res, status, value) {
  if (res.writableEnded) return
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function tokenMatches(provided, expected) {
  if (typeof provided !== 'string' || !expected) return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  try { return crypto.timingSafeEqual(a, b) } catch { return false }
}

function messageFromRaw(raw, seq) {
  const m = normalizeMessage(raw, seq)
  return m
}

function isInternalRequestId(rpcId) {
  const id = String(rpcId || '')
  return id.startsWith(RELAY_PREFIX) || id.startsWith(SEED_PREFIX)
}

function freezeMessage(text, sourceKind = 'tailnet-group') {
  return Object.freeze({
    id: crypto.randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ kind: sourceKind }),
  })
}

export class TailnetGroupService {
  constructor(options) {
    if (!options?.sessionController) throw new Error('TailnetGroupService requires sessionController')
    this.sessionController = options.sessionController
    this.agents = options.agents ?? null
    this.sessions = options.sessions ?? null
    this.workspaceRegistry = options.workspaceRegistry ?? null
    this.workspaceController = options.workspaceController ?? null
    this.workspaceChanges = options.workspaceChanges ?? null
    this.attachments = options.attachments ?? null
    this.sessionQuery = options.sessionQuery ?? null
    this.dataFile = options.dataFile
    if (!this.dataFile) throw new Error('TailnetGroupService requires dataFile')
    this.version = options.version || '2.2.2'
    this.fetchImpl = options.fetchImpl || globalThis.fetch
    this.discoverImpl = options.discoverImpl || discoverTailscale
    this.logger = options.logger || console
    this.state = null
    this.listener = { server: null, running: false, error: '', host: '', port: 0 }
    this.disposed = false
    this.initError = ''
    this.lastDiscovery = null
    this.controllers = new Set()
    this.pollTimer = null
    this.polling = new Set()
    this.outboxChains = new Map()
    this.outboxRunning = new Set()
    this.toolCalls = new Map()
    this.syncedFiles = new Map()
    this.receivedFiles = new Map()
    this.appendQueues = new Map()
    this.fileQueue = Promise.resolve()
    this.deliveryBackoff = new Map()
    this.pendingFileSync = new Set()
    this.ready = Promise.resolve()
  }

  start() {
    this.ready = this.#init().catch((error) => {
      this.initError = errorMessage(error)
      this.logger?.warn?.('[dsh-tailnet-group] 初始化失败：' + this.initError)
    })
    return this.ready
  }

  async #init() {
    const loaded = loadState(this.dataFile)
    if (loaded.error) {
      this.initError = loaded.error
      this.state = null
      return
    }
    this.state = loaded.state
    if (loaded.fresh || loaded.migrated) this.#save()
    await this.#startListener()
    this.#startPolling()
  }

  #save() {
    try { saveState(this.dataFile, trimState(this.state)) } catch (error) {
      this.logger?.warn?.('[dsh-tailnet-group] 保存状态失败：' + errorMessage(error))
    }
  }

  dispose() {
    this.disposed = true
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null }
    for (const controller of this.controllers) {
      try { controller.abort(new Error('plugin disposed')) } catch { /* ignore */ }
    }
    this.controllers.clear()
    const server = this.listener.server
    this.listener = { ...this.listener, server: null, running: false }
    if (server) {
      try { server.close() } catch { /* ignore */ }
      try { server.closeAllConnections?.() } catch { /* ignore */ }
    }
  }

  async #startListener() {
    await this.#stopListener()
    if (this.disposed) return
    const { listenHost, listenPort, requestTimeoutSec } = this.state.config
    const server = http.createServer((req, res) => { void this.#handlePeerHttp(req, res) })
    server.requestTimeout = Math.max(300000, requestTimeoutSec * 1000 + 30000)
    server.headersTimeout = 30000
    server.keepAliveTimeout = 5000
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => { server.off('listening', onListening); reject(error) }
        const onListening = () => { server.off('error', onError); resolve() }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(listenPort, listenHost)
      })
      if (this.disposed) { try { server.close() } catch { /* ignore */ } ; return }
      this.listener = { server, running: true, error: '', host: listenHost, port: listenPort }
    } catch (error) {
      try { server.close() } catch { /* ignore */ }
      const hint = error?.code === 'EADDRINUSE'
        ? `端口 ${listenPort} 已被占用，请在设置里更换端口`
        : errorMessage(error)
      this.listener = { server: null, running: false, error: hint, host: listenHost, port: listenPort }
    }
  }

  async #stopListener() {
    const server = this.listener.server
    this.listener = {
      server: null, running: false, error: '',
      host: this.state?.config?.listenHost || '', port: this.state?.config?.listenPort || 0,
    }
    if (!server) return
    await new Promise((resolve) => {
      let done = false
      const finish = () => { if (!done) { done = true; resolve() } }
      try { server.close(finish) } catch { finish() }
      try { server.closeAllConnections?.() } catch { /* ignore */ }
      const timer = setTimeout(finish, 800)
      timer.unref?.()
    })
  }

  #signalWithTimeout(external, timeoutMs) {
    const controller = new AbortController()
    let timedOut = false
    const onAbort = () => { try { controller.abort(external?.reason ?? new Error('cancelled')) } catch { /* ignore */ } }
    if (external) {
      if (external.aborted) onAbort()
      else external.addEventListener('abort', onAbort, { once: true })
    }
    const timer = setTimeout(() => {
      timedOut = true
      try { controller.abort(new Error('timeout')) } catch { /* ignore */ }
    }, Math.max(1, timeoutMs))
    timer.unref?.()
    return {
      signal: controller.signal,
      didTimeout: () => timedOut,
      cleanup: () => { clearTimeout(timer); external?.removeEventListener('abort', onAbort) },
    }
  }

  // ── Node configuration ─────────────────────────────────────────────

  async updateConfig(patch) {
    await this.ready
    const current = this.state.config
    const input = patch && typeof patch === 'object' ? patch : {}
    const candidate = {
      name: input.name !== undefined ? String(input.name).trim() : current.name,
      listenHost: input.listenHost !== undefined ? String(input.listenHost).trim() : current.listenHost,
      listenPort: input.listenPort !== undefined ? Number(input.listenPort) : current.listenPort,
      advertiseHost: input.advertiseHost !== undefined ? String(input.advertiseHost).trim() : current.advertiseHost,
      token: input.token !== undefined ? String(input.token).trim() : current.token,
      requestTimeoutSec: input.requestTimeoutSec !== undefined ? Number(input.requestTimeoutSec) : current.requestTimeoutSec,
    }
    if (!candidate.name) throw new ServiceError(400, 'bad-config', '节点名称不能为空')
    if (candidate.name.length > 80) throw new ServiceError(400, 'bad-config', '节点名称不要超过 80 个字符')
    if (!validHost(candidate.listenHost)) throw new ServiceError(400, 'bad-config', '监听地址格式不正确')
    if (!Number.isInteger(candidate.listenPort) || candidate.listenPort < 1024 || candidate.listenPort > 65535) {
      throw new ServiceError(400, 'bad-config', '监听端口需为 1024–65535 的整数')
    }
    if (candidate.advertiseHost && !validHost(candidate.advertiseHost)) {
      throw new ServiceError(400, 'bad-config', '对外通告地址只填写 IP 或 MagicDNS 主机名，不要带 http://')
    }
    if (!candidate.token) candidate.token = newToken()
    if (candidate.token.length < 8 || candidate.token.length > 256) {
      throw new ServiceError(400, 'bad-config', '集群口令长度需为 8–256 个字符')
    }
    if (!Number.isFinite(candidate.requestTimeoutSec)) throw new ServiceError(400, 'bad-config', '等待超时需为数字')
    const next = normalizeConfig(candidate)
    const restart = next.listenHost !== current.listenHost || next.listenPort !== current.listenPort
    this.state.config = next
    const url = this.#nodeUrls()[0]
    for (const binding of this.state.bindings) {
      if (binding.local) binding.coordinatorUrl = url
    }
    this.#save()
    if (restart && !this.disposed) await this.#startListener()
    else if (this.listener.server) this.listener.server.requestTimeout = Math.max(300000, next.requestTimeoutSec * 1000 + 30000)
    return this.publicState()
  }

  // ── Public state ───────────────────────────────────────────────────

  #nodeUrls() {
    const port = this.state.config.listenPort
    const hosts = []
    if (this.state.config.advertiseHost) hosts.push(this.state.config.advertiseHost)
    for (const ip of localTailscaleIps()) if (!hosts.includes(ip)) hosts.push(ip)
    if (!hosts.length) hosts.push(os.hostname())
    return hosts.map((host) => `http://${host}:${port}`)
  }

  #publicPeer(peer) {
    return {
      id: peer.id, name: peer.name, url: peer.url, hasCustomToken: !!peer.token,
      nodeId: peer.nodeId || '', lastTest: peer.lastTest || null,
    }
  }

  #groupSummary(group) {
    const last = group.messages[group.messages.length - 1]
    return {
      id: group.id, name: group.name, createdAt: group.createdAt, updatedAt: group.updatedAt,
      autoReply: group.autoReply !== false, fileTargetDir: group.fileTargetDir || '', seq: group.seq, memberCount: group.members.length,
      members: group.members.map((m) => ({
        id: m.id, title: m.title, nodeName: m.nodeName, nodeKey: m.nodeKey, sessionId: m.sessionId, cwd: m.cwd,
        createdForGroup: m.createdForGroup === true,
      })),
      messageCount: group.messages.length,
      lastMessageAt: last ? last.ts : '',
      lastMessagePreview: last ? truncateText(last.text.replace(/\s+/g, ' ').trim(), 140) : '',
    }
  }

  publicState(includeSecret = true) {
    if (!this.state || !this.state.config) {
      return { ready: false, error: this.initError || '正在初始化', now: nowIso() }
    }
    const localIps = localTailscaleIps()
    return {
      ready: true,
      protocol: PROTOCOL_VERSION,
      version: this.version,
      now: nowIso(),
      node: {
        id: this.state.nodeId, name: this.state.config.name,
        hostname: os.hostname(), version: this.version,
      },
      listener: {
        running: this.listener.running === true, error: this.listener.error || '',
        host: this.listener.host || this.state.config.listenHost,
        port: this.listener.port || this.state.config.listenPort,
      },
      urls: this.#nodeUrls(),
      tailscale: {
        localIps,
        cliOk: this.lastDiscovery ? this.lastDiscovery.cliOk === true : null,
        error: this.lastDiscovery?.error || '',
      },
      config: includeSecret
        ? { ...this.state.config }
        : {
            name: this.state.config.name, listenHost: this.state.config.listenHost,
            listenPort: this.state.config.listenPort, advertiseHost: this.state.config.advertiseHost,
            requestTimeoutSec: this.state.config.requestTimeoutSec, tokenSet: !!this.state.config.token,
          },
      peers: this.state.peers.map((p) => this.#publicPeer(p)),
      groups: this.state.groups.map((g) => this.#groupSummary(g)),
      joinedRooms: this.#joinedRoomSummaries(),
      bindingCount: this.state.bindings.length,
    }
  }

  #joinedRoomSummaries() {
    const map = new Map()
    for (const binding of this.state.bindings) {
      if (binding.local) continue
      if (map.has(binding.roomId)) continue
      const last = binding.messages && binding.messages.length ? binding.messages[binding.messages.length - 1] : null
      map.set(binding.roomId, {
        id: binding.roomId, name: binding.roomName || '跨端群聊',
        remote: true, connected: binding.connected !== false,
        autoReply: binding.autoReply !== false,
        memberCount: Array.isArray(binding.members) ? binding.members.length : 0,
        messageCount: Number(binding.totalMessages) || 0,
        sessionId: binding.sessionId, memberId: binding.memberId,
        coordinators: binding.coordinatorName || '', coordinatorUrl: binding.coordinatorUrl || '',
        lastMessagePreview: last ? truncateText(String(last.text || '').replace(/\s+/g, ' ').trim(), 120) : '',
        lastMessageAt: last ? last.ts : '', lastError: binding.lastError || '',
      })
    }
    return [...map.values()]
  }

  getGroupDetail(id) {
    return jsonClone(this.#group(id))
  }

  // ── Peer discovery / management ───────────────────────────────────

  async discover() {
    await this.ready
    const result = await this.discoverImpl({ port: this.state.config.listenPort })
    this.lastDiscovery = result
    return result
  }

  async #peerFetch(peer, endpoint, options = {}) {
    const method = options.method || 'GET'
    const timeoutMs = Math.max(1000, Math.trunc(options.timeoutMs || 15000))
    const combined = this.#signalWithTimeout(options.signal, timeoutMs)
    const token = peer.token || this.state.config.token
    try {
      let response
      try {
        response = await this.fetchImpl(`${peer.url}${endpoint}`, {
          method,
          headers: {
            Authorization: `Bearer ${token}`, Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
          signal: combined.signal,
        })
      } catch (error) {
        if (combined.didTimeout()) throw new ServiceError(504, 'peer-timeout', `连接节点「${peer.name}」超时`)
        if (options.signal?.aborted) throw new ServiceError(499, 'cancelled', '请求已取消')
        throw new ServiceError(502, 'peer-unreachable', `连不上节点「${peer.name}」（${peer.url}）：${errorMessage(error)}`)
      }
      let text = ''
      try { text = await response.text() } catch { /* ignore */ }
      let data = null
      try { data = text ? JSON.parse(text) : null } catch { data = null }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) throw new ServiceError(502, 'peer-auth', `节点「${peer.name}」鉴权失败：请确认两端集群口令一致`)
        const detail = data?.error ? `：${truncateText(String(data.error), 200)}` : ''
        const err = new ServiceError(502, 'peer-http', `节点「${peer.name}」返回 HTTP ${response.status}${detail}`)
        err.peerStatus = response.status
        throw err
      }
      if (!data || typeof data !== 'object') throw new ServiceError(502, 'peer-protocol', `节点「${peer.name}」返回了无法识别的数据，请确认已安装本插件`)
      if (data.ok !== true) throw new ServiceError(502, 'peer-error', String(data.error || `节点「${peer.name}」返回失败`))
      if (data.service && data.service !== SERVICE_TAG) throw new ServiceError(502, 'peer-protocol', `节点「${peer.name}」不是跨端群聊插件服务`)
      return data
    } finally {
      combined.cleanup()
    }
  }

  async addPeer(input) {
    await this.ready
    const body = input && typeof input === 'object' ? input : {}
    const url = normalizePeerUrl(body.url)
    const explicitToken = body.token !== undefined ? String(body.token).trim() : ''
    if (explicitToken && (explicitToken.length < 8 || explicitToken.length > 256)) throw new ServiceError(400, 'bad-token', '节点口令长度需为 8–256 个字符')
    const existing = this.state.peers.find((p) => p.url === url)
    const draftPeer = {
      id: existing?.id || newId('peer'),
      name: String(body.name || existing?.name || 'DSH 节点').trim().slice(0, 80) || 'DSH 节点',
      url, token: explicitToken,
    }
    let ping
    try { ping = await this.#peerFetch(draftPeer, '/v1/ping', { timeoutMs: 8000 }) } catch (error) {
      throw new ServiceError(502, 'peer-test-failed', errorMessage(error) || '节点连通性测试失败')
    }
    if (Number(ping.protocol) < PROTOCOL_VERSION) {
      throw new ServiceError(502, 'peer-version', `节点「${ping.name || draftPeer.name}」的插件版本较旧，请先升级到 ${MIN_PEER_VERSION} 再添加`)
    }
    const at = nowIso()
    const peer = {
      id: draftPeer.id,
      name: String(body.name || ping.name || existing?.name || 'DSH 节点').trim().slice(0, 80) || 'DSH 节点',
      url, token: explicitToken, nodeId: String(ping.nodeId || ''),
      lastTest: { ok: true, at, message: '连接成功' },
    }
    if (existing) Object.assign(existing, peer)
    else this.state.peers.push(peer)
    this.#save()
    return { peer: this.#publicPeer(existing || peer) }
  }

  async removePeer(id) {
    await this.ready
    const peer = this.#peer(id)
    const used = this.state.groups.filter((g) => g.members.some((m) => m.nodeKey === peer.id)).length
    if (used > 0) throw new ServiceError(409, 'peer-in-use', `节点「${peer.name}」仍被 ${used} 个群聊使用，请先移除相关成员`)
    this.state.peers = this.state.peers.filter((p) => p.id !== peer.id)
    this.#save()
    return { removed: peer.id }
  }

  async testPeer(id) {
    await this.ready
    const peer = this.#peer(id)
    const at = nowIso()
    try {
      const ping = await this.#peerFetch(peer, '/v1/ping', { timeoutMs: 7000 })
      const old = Number(ping.protocol) < PROTOCOL_VERSION
      const message = old ? `对端插件版本较旧，请升级到 ${MIN_PEER_VERSION}` : '连接成功'
      peer.lastTest = { ok: !old, at, message }
      if (ping.nodeId) peer.nodeId = String(ping.nodeId)
      this.#save()
      return { online: !old, message, peer: this.#publicPeer(peer) }
    } catch (error) {
      const message = errorMessage(error)
      peer.lastTest = { ok: false, at, message }
      this.#save()
      return { online: false, message, peer: this.#publicPeer(peer) }
    }
  }

  // ── Local DSH session listing ─────────────────────────────────────

  async #listLocalSessions() {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    timer.unref?.()
    let result
    try { result = await this.sessionController.list({}, controller.signal) } catch (error) {
      throw new ServiceError(502, 'sessions-failed', `读取本机对话列表失败：${errorMessage(error)}`)
    } finally { clearTimeout(timer) }
    const items = Array.isArray(result?.items) ? result.items : []
    const rows = []
    for (const item of items) {
      if (!item || item.blank === true || item.origin === 'subagent') continue
      const projections = item.projections?.values || {}
      const rawTitle = typeof projections.title === 'string' ? projections.title.trim() : ''
      rows.push({
        sessionId: String(item.sessionId || ''), title: rawTitle,
        cwd: typeof item.cwd === 'string' ? item.cwd : '',
        updatedAt: Number(item.updatedAt) || 0, running: item.running === true, blank: false,
      })
    }
    const missing = rows.filter((row) => !row.title && this.sessionQuery?.readTitle).slice(0, 30)
    await Promise.all(missing.map(async (row) => {
      try {
        const snapshot = await this.sessionQuery.readTitle(row.sessionId, AbortSignal.timeout(5000))
        if (snapshot && typeof snapshot.title === 'string') row.title = snapshot.title.trim()
      } catch { /* keep fallback */ }
    }))
    return rows.filter((row) => row.sessionId)
      .map((row) => ({ ...row, title: row.title || '未命名对话' }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 150)
  }

  async listSessions(nodeKey) {
    await this.ready
    const key = String(nodeKey || '').trim() || 'local'
    if (key === 'local') return { items: await this.#listLocalSessions(), nodeKey: 'local' }
    const peer = this.#peer(key)
    try {
      const data = await this.#peerFetch(peer, '/v1/sessions', { timeoutMs: 20000 })
      const items = Array.isArray(data.items) ? data.items : []
      return {
        items: items.map((item) => ({
          sessionId: String(item.sessionId || ''), title: String(item.title || '未命名对话'),
          cwd: String(item.cwd || ''), updatedAt: Number(item.updatedAt) || 0, running: item.running === true,
        })).filter((item) => item.sessionId),
        nodeKey: peer.id,
      }
    } catch (error) {
      throw new ServiceError(error.status || 502, error.code || 'sessions-failed', errorMessage(error))
    }
  }

  // ── Group / binding storage helpers ───────────────────────────────

  #peer(id) {
    const peer = this.state.peers.find((p) => p.id === id)
    if (!peer) throw new ServiceError(404, 'peer-not-found', '找不到该节点，可能已被删除')
    return peer
  }

  #group(id) {
    const group = this.state.groups.find((g) => g.id === id)
    if (!group) throw new ServiceError(404, 'group-not-found', '找不到该群聊，可能已被删除')
    return group
  }

  #memberSummary(member) {
    return {
      id: member.id, sessionId: member.sessionId, title: member.title,
      nodeName: member.nodeName, nodeId: member.nodeId || '', nodeKey: member.nodeKey || '',
      createdForGroup: member.createdForGroup === true,
    }
  }

  #bindingKey(roomId, sessionId) {
    return `${roomId}::${sessionId}`
  }

  #getBinding(roomId, sessionId) {
    return this.state.bindings.find((b) => b.roomId === roomId && b.sessionId === sessionId)
  }

  #getBindingByKey(key) {
    return this.state.bindings.find((b) => this.#bindingKey(b.roomId, b.sessionId) === key)
  }

  #localBindingsForSession(sessionId) {
    return this.state.bindings.filter((b) => b.sessionId === sessionId)
  }

  #removeBinding(roomId, sessionId) {
    const before = this.state.bindings.length
    this.state.bindings = this.state.bindings.filter((b) => !(b.roomId === roomId && b.sessionId === sessionId))
    return this.state.bindings.length !== before
  }

  #removeBindingAndArchive(binding) {
    if (!binding) return false
    const created = binding.createdForGroup === true
    const removed = this.#removeBinding(binding.roomId, binding.sessionId)
    if (created) {
      void this.#archiveLocalSession(binding.sessionId).catch(() => {})
    }
    return removed
  }

  #removeLocalBindingsForRoom(roomId) {
    this.state.bindings = this.state.bindings.filter((b) => !(b.roomId === roomId && b.local === true))
  }

  #addLocalBinding(group, member) {
    const existing = this.#getBinding(group.id, member.sessionId)
    const binding = {
      roomId: group.id,
      roomName: group.name,
      coordinatorUrl: this.#nodeUrls()[0],
      coordinatorToken: '',
      coordinatorNodeId: this.state.nodeId,
      coordinatorName: this.state.config.name,
      local: true,
      createdForGroup: member.createdForGroup === true,
      memberId: member.id,
      nodeId: member.nodeId || this.state.nodeId,
      sessionId: member.sessionId,
      autoReply: group.autoReply !== false,
      lastSeq: group.seq,
      totalMessages: group.messages.length,
      joinedAt: nowIso(),
      lastPollAt: '',
      lastError: '',
      connected: true,
      members: group.members.map((m) => this.#memberSummary(m)),
      messages: jsonClone(group.messages.slice(-MAX_CACHE_MESSAGES)),
      pending: [],
      outbox: [],
    }
    if (existing) Object.assign(existing, binding)
    else this.state.bindings.push(binding)
    return binding
  }

  #normalizeMembersInput(members) {
    if (!Array.isArray(members) || members.length === 0) throw new ServiceError(400, 'no-members', '至少选择一个对话加入群聊')
    if (members.length > MAX_GROUP_MEMBERS) throw new ServiceError(400, 'too-many-members', `一个群聊最多 ${MAX_GROUP_MEMBERS} 个成员`)
    const out = []
    const seen = new Set()
    for (const raw of members) {
      const nodeKey = String(raw?.nodeKey || raw?.node || '').trim()
      const sessionId = String(raw?.sessionId || '').trim()
      if (!nodeKey || !sessionId) throw new ServiceError(400, 'bad-member', '成员需包含节点和对话 ID')
      if (nodeKey !== 'local' && !this.state.peers.some((p) => p.id === nodeKey)) {
        throw new ServiceError(404, 'peer-not-found', '所选成员所在节点不存在')
      }
      const key = `${nodeKey}::${sessionId}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ nodeKey, sessionId })
    }
    if (!out.length) throw new ServiceError(400, 'no-members', '至少选择一个对话加入群聊')
    return out
  }

  async #resolveMembers(inputs) {
    const nodeKeys = [...new Set(inputs.map((m) => m.nodeKey))]
    const sessionMaps = new Map()
    const listings = await Promise.all(nodeKeys.map(async (nodeKey) => [nodeKey, await this.listSessions(nodeKey)]))
    for (const [nodeKey, result] of listings) {
      sessionMaps.set(nodeKey, new Map(result.items.map((item) => [item.sessionId, item])))
    }
    const localName = this.state.config.name
    return inputs.map((input) => {
      const info = sessionMaps.get(input.nodeKey)?.get(input.sessionId)
      if (!info) throw new ServiceError(404, 'session-not-found', '所选对话已不存在，请刷新对话列表后重试')
      const peer = input.nodeKey === 'local' ? null : this.#peer(input.nodeKey)
      return {
        id: newId('member'),
        nodeKey: input.nodeKey,
        nodeId: peer?.nodeId || (input.nodeKey === 'local' ? this.state.nodeId : ''),
        nodeName: peer?.name || localName || '本机',
        sessionId: input.sessionId,
        title: info.title || '未命名对话',
        cwd: info.cwd || '',
        joinedAt: nowIso(),
      }
    })
  }

  #joinBody(group, member) {
    return {
      roomId: group.id,
      roomName: group.name,
      coordinatorUrl: this.#nodeUrls()[0],
      coordinatorToken: this.state.config.token,
      coordinatorNodeId: this.state.nodeId,
      coordinatorName: this.state.config.name,
      memberId: member.id,
      sessionId: member.sessionId,
      nodeId: member.nodeId || '',
      createdForGroup: member.createdForGroup === true,
      autoReply: group.autoReply !== false,
      lastSeq: group.seq,
      totalMessages: group.messages.length,
      joinedAt: nowIso(),
      members: group.members.map((m) => this.#memberSummary(m)),
      recentMessages: jsonClone(group.messages.slice(-Math.min(30, MAX_CACHE_MESSAGES))),
    }
  }

  async #joinRemoteMember(group, member) {
    const peer = this.#peer(member.nodeKey)
    await this.#peerFetch(peer, '/v1/rooms/join', { method: 'POST', body: this.#joinBody(group, member), timeoutMs: 15000 })
  }

  async #leaveRemoteMember(group, member, archive = false) {
    try {
      const peer = this.#peer(member.nodeKey)
      await this.#peerFetch(peer, '/v1/rooms/leave', {
        method: 'POST', timeoutMs: 8000,
        body: { roomId: group.id, sessionId: member.sessionId, archive: archive === true },
      })
    } catch { /* offline peers clean up through their own poll 404 */ }
  }

  // ── Local workspace/session helpers (sidebar group conversations) ─

  async #pickLocalWorkspace(sourceSessionIds, preferredCwd) {
    const registry = this.workspaceRegistry
    if (!registry || typeof registry.list !== 'function') return null
    let workspaces = []
    try { workspaces = registry.list() || [] } catch { workspaces = [] }
    for (const id of sourceSessionIds || []) {
      const found = workspaces.find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(id))
      if (found) return found
    }
    const normalize = (value) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    if (preferredCwd) {
      const wanted = normalize(preferredCwd)
      const byPath = workspaces.find((w) => normalize(w.path) === wanted)
      if (byPath) return byPath
      if (typeof registry.create === 'function') {
        try { return await registry.create(preferredCwd) } catch { /* fall through */ }
      }
    }
    return workspaces[0] || null
  }

  async #createLocalGroupSession(roomName, sourceSessionIds, preferredCwd) {
    if (typeof this.sessionController.create !== 'function') throw new ServiceError(501, 'no-session-create', '当前 DSH 不支持新建对话')
    const workspace = await this.#pickLocalWorkspace(sourceSessionIds, preferredCwd)
    let created
    if (workspace) created = await this.sessionController.create({ workspaceId: workspace.id })
    else if (preferredCwd) created = await this.sessionController.create({ cwd: preferredCwd })
    else created = await this.sessionController.create({})
    const sessionId = created?.sessionId
    if (!sessionId) throw new ServiceError(502, 'session-create-failed', 'DSH 没有返回新对话 ID')
    const title = `跨端群聊 · ${roomName}`.slice(0, 120)
    try {
      if (typeof this.sessionController.rename === 'function') {
        await this.sessionController.rename({ sessionId, title })
      }
    } catch { /* title may be auto-generated later; the session still exists */ }
    return {
      sessionId,
      title,
      cwd: workspace?.path || preferredCwd || '',
      workspaceId: workspace?.id || '',
      nodeId: this.state.nodeId,
      nodeName: this.state.config.name,
    }
  }

  async #archiveLocalSession(sessionId) {
    try {
      if (this.workspaceRegistry && typeof this.workspaceRegistry.archiveSession === 'function') {
        await this.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
        return true
      }
    } catch (error) {
      this.logger?.warn?.(`[dsh-tailnet-group] 归档群聊对话 ${sessionId} 失败：` + errorMessage(error))
    }
    try {
      if (this.workspaceController && typeof this.workspaceController.archiveSession === 'function') {
        await this.workspaceController.archiveSession({ sessionId, stopActivity: true })
        return true
      }
    } catch (error) {
      this.logger?.warn?.(`[dsh-tailnet-group] 归档群聊对话 ${sessionId} 失败：` + errorMessage(error))
    }
    return false
  }

  async #promptLocalSeed(sessionId, seedText, requestId) {
    const raw = String(requestId || `${SEED_PREFIX}${crypto.randomUUID()}`)
    const id = raw.startsWith(SEED_PREFIX) ? raw : `${SEED_PREFIX}${raw}`
    await this.sessionController.prompt({
      requestId: id, sessionId, mode: 'queue',
      content: [{ type: 'text', text: seedText }],
    }, AbortSignal.timeout(20000))
  }

  async #withSessionAppendLock(sessionId, fn) {
    const previous = this.appendQueues.get(sessionId) || Promise.resolve()
    let release
    const done = new Promise((resolve) => { release = resolve })
    const chain = previous.catch(() => {}).then(() => done)
    this.appendQueues.set(sessionId, chain)
    await previous.catch(() => {})
    try {
      return await fn()
    } finally {
      release()
      if (this.appendQueues.get(sessionId) === chain) this.appendQueues.delete(sessionId)
    }
  }

  async #appendVisibleText(sessionId, text) {
    return this.#withSessionAppendLock(sessionId, async () => {
      let agent = this.agents && typeof this.agents.get === 'function' ? this.agents.get(sessionId) : undefined
      if (!agent && this.sessions && typeof this.sessions.get === 'function') {
        const attached = this.sessions.get(sessionId)
        if (attached && typeof attached.append === 'function') {
          attached.append('user/message', freezeMessage(text), { surfaceOp: 'append' })
          return true
        }
      }
      if (!agent) {
        try {
          const resolved = await this.sessionController.resolveAgent(sessionId)
          if (resolved && resolved.error) {
            const error = new Error(String(resolved.error.message || resolved.error.code || '无法打开对话'))
            error.code = resolved.error.code
            throw error
          }
          agent = resolved?.agent
        } catch (error) {
          const wrapped = new Error(`打开目标对话失败：${errorMessage(error)}`)
          wrapped.code = error?.code
          throw wrapped
        }
      }
      const session = (agent && agent.session) || (this.sessions && typeof this.sessions.get === 'function' ? this.sessions.get(sessionId) : undefined)
      if (session && typeof session.append === 'function') {
        session.append('user/message', freezeMessage(text), { surfaceOp: 'append' })
        return true
      }
      if (agent && typeof agent.inject === 'function') {
        agent.inject(freezeMessage(text))
        return true
      }
      throw new Error('目标对话当前不可写入')
    })
  }

  async #localHistory(sessionId, limit = MAX_HISTORY_MESSAGES) {
    const maxMessages = Math.max(1, Math.min(100, Math.trunc(Number(limit)) * 2 || MAX_HISTORY_MESSAGES * 2))
    let result
    try {
      result = await this.sessionController.events({
        address: { kind: 'session', sessionId },
        maxMessages,
      }, AbortSignal.timeout(20000))
    } catch (error) {
      const wrapped = new Error(`读取对话历史失败：${errorMessage(error)}`)
      wrapped.code = error?.code
      throw wrapped
    }
    const records = Array.isArray(result?.records) ? result.records : []
    const out = []
    for (const record of records) {
      const event = record?.event ?? record
      if (!event || typeof event !== 'object') continue
      if (event.type === 'user/message') {
        const source = event.data?.source
        if (source?.kind !== 'user') continue
        if (isInternalRequestId(source?.rpcId)) continue
        const text = extractText(event.data?.content)
        if (text) out.push({ role: 'user', text, time: Number(event.time) || 0, seq: Number(event.seq) || 0 })
      } else if (event.type === 'assistant/message') {
        if (event.data?.interrupted === true) continue
        const text = extractText(event.data?.message?.content)
        if (text) out.push({ role: 'assistant', text, time: Number(event.time) || 0, seq: Number(event.seq) || 0 })
      }
    }
    return out.slice(-Math.max(1, Math.trunc(Number(limit)) || MAX_HISTORY_MESSAGES))
  }

  async #historyForKey(nodeKey, sessionId, limit = MAX_HISTORY_MESSAGES) {
    if (nodeKey === 'local') return this.#localHistory(sessionId, limit)
    const peer = this.#peer(nodeKey)
    const data = await this.#peerFetch(peer, `/v1/sessions/${encodeURIComponent(sessionId)}/history?limit=${Math.max(1, Math.min(30, Number(limit) || MAX_HISTORY_MESSAGES))}`, { timeoutMs: 20000 })
    return Array.isArray(data.items) ? data.items : []
  }

  async #collectSourceHistories(sources) {
    const map = new Map()
    const warnings = []
    const queue = sources.slice()
    const worker = async () => {
      while (queue.length) {
        const source = queue.shift()
        const key = `${source.nodeKey}::${source.sessionId}`
        try {
          map.set(key, await this.#historyForKey(source.nodeKey, source.sessionId, MAX_HISTORY_MESSAGES))
        } catch (error) {
          map.set(key, [])
          warnings.push(`未能读取「${source.title}」的历史：${errorMessage(error)}`)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, queue.length) }, () => worker()))
    return { map, warnings }
  }

  #buildHistoryDigest(sources, histories, excludeKey = '') {
    const sections = []
    for (const source of sources) {
      const key = `${source.nodeKey}::${source.sessionId}`
      if (excludeKey && key === excludeKey) continue
      const items = histories.get(key) || []
      if (!items.length) continue
      const lines = [`### ${source.title}（${source.nodeName}）`]
      for (const item of items) {
        const text = truncateText(String(item.text || '').trim(), 1000)
        if (!text) continue
        lines.push(`[${item.role === 'assistant' ? '助手' : '用户'}] ${text}`)
      }
      if (lines.length > 1) sections.push(lines.join('\n'))
    }
    let digest = sections.join('\n\n')
    if (digest.length > MAX_HISTORY_CHARS) digest = `…（较早历史已省略）\n${digest.slice(digest.length - MAX_HISTORY_CHARS + 12)}`
    return digest
  }

  #buildSeedPrompt(roomName, workContext, historyDigest) {
    const work = truncateText(String(workContext || '').trim(), MAX_WORK_CONTEXT_CHARS)
    return [
      `【跨端群聊 · ${roomName}】`,
      '你现在位于这个跨设备实时群聊的「本端群聊对话」。你的工作区、权限和工具仍然在这台设备原来的环境里；群聊里的其他成员是其他设备上的对话，也各自在自己的原环境里工作。',
      '【群聊协作方式】\n- 群里的人类消息会实时同步到各个成员对话；你和其他成员的助手回复也会以“跨端群聊”消息同步到彼此的对话中。\n- 你的回复会自动同步到群聊；请基于当前设备的原工作区与工具实际处理问题，需要其他设备配合时在回复中明确说明。\n- 这是新群聊的初始化上下文；先阅读下面的工作上下文和历史背景，再决定下一步。',
      work ? `【工作上下文】\n${work}` : '',
      historyDigest ? `【自动导入的历史背景（来自用户选中的对话）】\n${historyDigest}` : '',
      '请先用简短的一段话概括你理解的工程对接环境、当前进展与下一步建议（使用用户使用的语言），然后继续参与群聊。',
    ].filter(Boolean).join('\n\n')
  }

  // ── File sync helpers ────────────────────────────────────────────

  #dshHome() {
    return path.dirname(this.dataFile || path.join(os.homedir(), '.dsh', 'state.json'))
  }

  async #sessionCwd(sessionId) {
    try {
      const agent = this.agents && typeof this.agents.get === 'function' ? this.agents.get(sessionId) : undefined
      const cwd = agent?.session?.header?.cwd
      if (cwd) return String(cwd)
    } catch { /* ignore */ }
    try {
      const workspaces = this.workspaceRegistry && typeof this.workspaceRegistry.list === 'function' ? this.workspaceRegistry.list() : []
      const workspace = workspaces.find((w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId))
      if (workspace?.path) return String(workspace.path)
    } catch { /* ignore */ }
    return ''
  }

  #sanitizeSegment(value, fallback = 'remote') {
    const cleaned = String(value ?? '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim()
      .replace(/[. ]+$/g, '')
    return (cleaned || fallback).slice(0, 120)
  }

  #sanitizeFileName(value) {
    const base = path.basename(String(value || 'file.bin').replace(/\\/g, '/'))
    const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/g, '')
    if (!cleaned || cleaned === '.' || cleaned === '..') return 'file.bin'
    return cleaned.slice(0, 200)
  }

  #sanitizeRelativePath(value) {
    const parts = String(value || '').replace(/\\/g, '/').split('/').filter(Boolean)
    const safe = []
    for (const part of parts) {
      if (part === '.' || part === '..') continue
      safe.push(this.#sanitizeSegment(part, 'file'))
    }
    return safe.join('/')
  }

  #formatBytes(bytes) {
    const n = Number(bytes) || 0
    if (n < 1024) return `${n} B`
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
    return `${(n / 1024 / 1024).toFixed(1)} MB`
  }

  async #resolveFileBaseDir(sessionId, targetDir) {
    const cwd = await this.#sessionCwd(sessionId)
    const fallbackRoot = cwd || this.#dshHome()
    const raw = String(targetDir || '').trim()
    if (raw) return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(fallbackRoot, raw)
    return path.join(fallbackRoot, DEFAULT_FILE_DIR_NAME)
  }

  async #saveIncomingFile(payload) {
    const sessionId = String(payload.sessionId || '')
    const fileName = this.#sanitizeFileName(payload.fileName || path.posix.basename(String(payload.relativePath || '').replace(/\\/g, '/')))
    if (!sessionId) throw new ServiceError(400, 'bad-file-target', '缺少目标对话 ID')
    const data = Buffer.from(String(payload.dataBase64 || ''), 'base64')
    if (!data.length) throw new ServiceError(400, 'empty-file', '文件内容为空')
    if (data.length > MAX_FILE_BYTES) throw new ServiceError(413, 'file-too-large', `单个文件最大支持 ${this.#formatBytes(MAX_FILE_BYTES)}`)
    const kind = String(payload.kind || 'manual')
    const base = await this.#resolveFileBaseDir(sessionId, payload.targetDir)
    let destDir = base
    if (kind === 'produced' || kind === 'attachment') {
      const senderFolder = this.#sanitizeSegment(payload.senderFolder || payload.senderNodeName || payload.senderName || 'remote', 'remote')
      const rel = this.#sanitizeRelativePath(payload.relativePath || '')
      const relDir = rel ? path.posix.dirname(rel) : ''
      destDir = path.join(base, senderFolder, relDir === '.' ? '' : relDir)
    }
    const destPath = path.join(destDir, fileName)
    await fs.mkdir(destDir, { recursive: true })
    const temp = path.join(destDir, `.${fileName}.${crypto.randomBytes(4).toString('hex')}.tmp`)
    await fs.writeFile(temp, data)
    try {
      await fs.rename(temp, destPath)
    } catch (error) {
      try { await fs.rm(destPath, { force: true }); await fs.rename(temp, destPath) } catch (second) {
        try { await fs.rm(temp, { force: true }) } catch { /* ignore */ }
        throw second || error
      }
    }
    try {
      const written = await fs.stat(destPath)
      this.receivedFiles.set(destPath.toLowerCase(), `${written.size}:${written.mtimeMs}`)
      if (this.receivedFiles.size > 2000) {
        const first = this.receivedFiles.keys().next().value
        this.receivedFiles.delete(first)
      }
    } catch { /* ignore */ }
    const senderLabel = String(payload.senderLabel || payload.senderName || '另一端的成员')
    const roomName = String(payload.roomName || payload.groupName || '跨端群聊')
    const verb = kind === 'produced' ? '产出的文件' : '发送的文件'
    let warning = ''
    try {
      await this.#appendVisibleText(sessionId,
        `【跨端文件同步 · ${roomName}】\n${senderLabel} ${verb}「${fileName}」已同步到本端。\n本地路径：${destPath}\n大小：${this.#formatBytes(data.length)}${payload.relativePath ? `\n来源路径：${payload.relativePath}` : ''}\n文件已落在当前设备，可以直接用文件工具读取。`)
    } catch (error) {
      warning = `文件已保存到 ${destPath}，但写入对话上下文失败：${errorMessage(error)}`
    }
    return { ok: true, path: destPath, bytes: data.length, fileName, memberId: String(payload.memberId || ''), warning }
  }

  async #deliverFileToMember(group, member, payload) {
    if (member.nodeKey === 'local') {
      return this.#saveIncomingFile({
        ...payload, sessionId: member.sessionId, memberId: member.id,
        roomId: group.id, roomName: group.name,
      })
    }
    const peer = this.#peer(member.nodeKey)
    const data = await this.#peerFetch(peer, '/v1/files/receive', {
      method: 'POST', timeoutMs: 120000,
      body: {
        ...payload, roomId: group.id, roomName: group.name,
        sessionId: member.sessionId, memberId: member.id,
      },
    })
    return { ...(data.result || {}), memberId: member.id, memberName: member.title, nodeName: member.nodeName }
  }

  async #handleRoomFile(group, input) {
    const body = input && typeof input === 'object' ? input : {}
    const data = Buffer.from(String(body.dataBase64 || ''), 'base64')
    if (!data.length) throw new ServiceError(400, 'empty-file', '文件内容为空')
    if (data.length > MAX_FILE_BYTES) throw new ServiceError(413, 'file-too-large', `单个文件最大支持 ${this.#formatBytes(MAX_FILE_BYTES)}`)
    const fromMemberId = String(body.fromMemberId || '')
    const fromMember = fromMemberId ? group.members.find((m) => m.id === fromMemberId) : null
    if (fromMemberId && !fromMember) throw new ServiceError(404, 'member-not-found', '发送方成员不在该群聊中')
    const spec = String(body.targetMemberId || 'others')
    let targets
    if (spec === 'all') targets = group.members.slice()
    else if (spec === 'others' || !spec) targets = group.members.filter((m) => m.id !== fromMemberId)
    else {
      const target = group.members.find((m) => m.id === spec)
      if (!target) throw new ServiceError(404, 'member-not-found', '文件接收成员不在该群聊中')
      targets = [target]
    }
    if (!targets.length) throw new ServiceError(400, 'no-file-target', '没有可用的文件接收成员')
    const kind = ['produced', 'attachment', 'public', 'manual'].includes(body.kind) ? body.kind : 'manual'
    const fileName = this.#sanitizeFileName(body.fileName)
    const relativePath = String(body.relativePath || '')
    const targetDir = body.targetDir !== undefined && body.targetDir !== null && String(body.targetDir).trim() !== ''
      ? String(body.targetDir).trim()
      : (group.fileTargetDir || '')
    const senderLabel = fromMember ? `${fromMember.title} @ ${fromMember.nodeName}` : '群聊公共输入框（人类）'
    const senderFolder = fromMember ? (fromMember.nodeName || fromMember.title) : 'public'
    const payload = {
      fileName, dataBase64: String(body.dataBase64 || ''), targetDir, relativePath, kind,
      senderLabel, senderFolder, senderNodeName: fromMember?.nodeName || '', senderTitle: fromMember?.title || '',
      roomName: group.name,
    }
    const results = []
    for (const target of targets) {
      try {
        const saved = await this.#deliverFileToMember(group, target, payload)
        results.push({ ...saved, memberId: target.id, memberName: target.title, nodeName: target.nodeName, ok: saved.ok !== false })
      } catch (error) {
        results.push({ memberId: target.id, memberName: target.title, nodeName: target.nodeName, ok: false, error: errorMessage(error) })
      }
    }
    this.logger?.info?.(`[dsh-tailnet-group] 文件「${fileName}」已投递：${results.map((r) => `${r.nodeName}:${r.ok ? 'ok' : 'fail'}`).join(', ')}`)
    return { ok: results.some((r) => r.ok), fileName, results }
  }

  async #sendFileForBinding(binding, input) {
    const body = input && typeof input === 'object' ? input : {}
    const requestBody = {
      fromMemberId: body.fromMemberId !== undefined ? body.fromMemberId : (binding.memberId || ''),
      targetMemberId: body.targetMemberId || 'others',
      fileName: body.fileName,
      dataBase64: body.dataBase64,
      kind: body.kind || 'produced',
      relativePath: body.relativePath || '',
      targetDir: body.targetDir || '',
    }
    if (binding.local) {
      const group = this.#group(binding.roomId)
      if (!group) throw new ServiceError(404, 'group-not-found', '群聊不存在')
      return this.#handleRoomFile(group, requestBody)
    }
    const data = await this.#coordinatorFetch(binding, `/v1/rooms/${encodeURIComponent(binding.roomId)}/files`, {
      method: 'POST', timeoutMs: 180000, body: requestBody,
    })
    return data.result
  }

  #extractAttachments(content) {
    const blocks = Array.isArray(content) ? content : []
    const attachments = []
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue
      if (block.type === 'file' && block.attachment) {
        attachments.push({ type: 'file', ref: block.attachment, name: block.attachment.name || `file-${block.attachment.attachmentId || crypto.randomUUID()}` })
      } else if (block.type === 'image' && block.attachment) {
        const mediaType = block.attachment.mediaType || 'image/png'
        const ext = mediaType.split('/')[1] || 'png'
        attachments.push({ type: 'image', ref: block.attachment, name: block.attachment.name || `image-${block.attachment.attachmentId || crypto.randomUUID()}.${ext}` })
      }
    }
    return attachments
  }

  async #readAttachmentBytes(attachment) {
    const ref = attachment?.ref
    if (!ref) throw new Error('附件引用缺失')
    const readHostFile = async (hostPath) => {
      const stat = await fs.stat(hostPath)
      if (!stat.isFile()) throw new Error('附件宿主路径不是普通文件')
      if (stat.size > MAX_FILE_BYTES) throw new Error(`文件超过 ${this.#formatBytes(MAX_FILE_BYTES)}，未同步`)
      return await fs.readFile(hostPath)
    }
    if (attachment.type === 'file') {
      if (this.attachments && typeof this.attachments.fileHostPath === 'function') {
        const hostPath = this.attachments.fileHostPath(ref)
        if (hostPath) {
          try { return await readHostFile(hostPath) } catch (error) {
            if (errorMessage(error).includes('超过')) throw error
          }
        }
      }
      if (this.attachments && typeof this.attachments.readFileStream === 'function') {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 30000)
        timer.unref?.()
        const stream = this.attachments.readFileStream(ref, controller.signal)
        const iterator = stream[Symbol.asyncIterator]()
        try {
          const chunks = []
          let total = 0
          while (true) {
            const next = await iterator.next()
            if (next.done) break
            const buf = Buffer.from(next.value)
            total += buf.length
            if (total > MAX_FILE_BYTES) throw new Error(`文件超过 ${this.#formatBytes(MAX_FILE_BYTES)}，未同步`)
            chunks.push(buf)
          }
          return Buffer.concat(chunks)
        } finally {
          clearTimeout(timer)
          if (typeof iterator.return === 'function') {
            try { await iterator.return() } catch { /* ignore */ }
          }
        }
      }
    } else if (attachment.type === 'image') {
      if (this.attachments && typeof this.attachments.imageHostPath === 'function') {
        const hostPath = this.attachments.imageHostPath(ref)
        if (hostPath) {
          try { return await readHostFile(hostPath) } catch (error) {
            if (errorMessage(error).includes('超过')) throw error
          }
        }
      }
      if (this.attachments && typeof this.attachments.readImage === 'function') {
        const stored = await this.attachments.readImage(ref, AbortSignal.timeout(30000))
        if (stored?.data) return Buffer.from(stored.data)
        if (stored?.bytes) return Buffer.from(stored.bytes)
        if (stored?.path) return await readHostFile(stored.path)
      }
    }
    throw new Error('当前 DSH 版本没有提供可读取的附件宿主路径')
  }

  // ── Group management ──────────────────────────────────────────────

  async #archiveRemoteSession(nodeKey, sessionId) {
    try {
      const peer = this.#peer(nodeKey)
      await this.#peerFetch(peer, '/v1/group-session/archive', {
        method: 'POST', timeoutMs: 10000, body: { sessionId },
      })
    } catch (error) {
      this.logger?.warn?.('[dsh-tailnet-group] 归档远端群聊对话失败：' + errorMessage(error))
    }
  }

  async #removeCreatedSession(nodeKey, sessionId) {
    if (nodeKey === 'local') await this.#archiveLocalSession(sessionId)
    else await this.#archiveRemoteSession(nodeKey, sessionId)
  }

  async createGroup(input) {
    await this.ready
    const body = input && typeof input === 'object' ? input : {}
    const name = String(body.name || '跨端群聊').trim().slice(0, 120) || '跨端群聊'
    const requested = this.#normalizeMembersInput(body.members)
    const sources = await this.#resolveMembers(requested)
    const createNew = body.createNew === true
    const workContext = String(body.workContext || '').trim()
    const { map: histories, warnings } = await this.#collectSourceHistories(sources)
    const createdMembers = []
    let members = sources
    if (createNew) {
      members = []
      try {
        const byNode = new Map()
        for (const source of sources) {
          if (!byNode.has(source.nodeKey)) byNode.set(source.nodeKey, [])
          byNode.get(source.nodeKey).push(source)
        }
        for (const [nodeKey, nodeSources] of byNode) {
          const first = nodeSources[0]
          let created
          if (nodeKey === 'local') {
            created = await this.#createLocalGroupSession(name, nodeSources.map((s) => s.sessionId), first.cwd || '')
          } else {
            const peer = this.#peer(nodeKey)
            const data = await this.#peerFetch(peer, '/v1/group-session/create', {
              method: 'POST', timeoutMs: 30000,
              body: { roomName: name, sourceSessionIds: nodeSources.map((s) => s.sessionId), preferredCwd: first.cwd || '' },
            })
            created = data.session
            if (!created || !created.sessionId) throw new ServiceError(502, 'session-create-failed', `节点「${peer.name}」没有返回新对话 ID`)
          }
          const member = {
            id: newId('member'),
            nodeKey,
            nodeId: nodeKey === 'local' ? this.state.nodeId : (this.#peer(nodeKey).nodeId || ''),
            nodeName: nodeKey === 'local' ? this.state.config.name : this.#peer(nodeKey).name,
            sessionId: created.sessionId,
            title: created.title || `跨端群聊 · ${name}`,
            cwd: created.cwd || first.cwd || '',
            joinedAt: nowIso(),
            createdForGroup: true,
          }
          createdMembers.push(member)
          members.push(member)
        }
      } catch (error) {
        for (const member of createdMembers) await this.#removeCreatedSession(member.nodeKey, member.sessionId)
        throw new ServiceError(error.status || 502, 'session-create-failed', `新建群聊对话失败：${errorMessage(error)}`)
      }
    }
    const now = nowIso()
    const group = {
      id: newId('group'), name, createdAt: now, updatedAt: now,
      autoReply: body.autoReply !== false, fileTargetDir: String(body.fileTargetDir || '').trim().slice(0, 1000),
      seq: 0, members, messages: [],
    }
    this.state.groups.push(group)
    for (const member of members) if (member.nodeKey === 'local') this.#addLocalBinding(group, member)
    this.#save()
    const remoteJoined = []
    let joining = null
    try {
      for (const member of members) {
        if (member.nodeKey === 'local') continue
        joining = member
        await this.#joinRemoteMember(group, member)
        remoteJoined.push(member)
      }
    } catch (error) {
      for (const member of remoteJoined) await this.#leaveRemoteMember(group, member, member.createdForGroup === true)
      for (const member of members) {
        if (member.nodeKey === 'local') this.#removeBinding(group.id, member.sessionId)
        if (member.createdForGroup && member.nodeKey !== 'local') await this.#archiveRemoteSession(member.nodeKey, member.sessionId)
      }
      for (const member of createdMembers) {
        if (member.nodeKey === 'local') await this.#archiveLocalSession(member.sessionId)
      }
      this.state.groups = this.state.groups.filter((g) => g.id !== group.id)
      this.#save()
      throw new ServiceError(error.status || 502, 'join-failed', `对话「${joining?.title || ''}」所在节点加入实时群聊失败：${errorMessage(error)}`)
    }

    if (createNew) {
      const historyDigest = this.#buildHistoryDigest(sources, histories)
      const seedText = this.#buildSeedPrompt(name, workContext, historyDigest)
      for (const member of members) {
        const requestId = `${SEED_PREFIX}${crypto.randomUUID()}`
        try {
          if (member.nodeKey === 'local') {
            await this.#promptLocalSeed(member.sessionId, seedText, requestId)
          } else {
            const peer = this.#peer(member.nodeKey)
            await this.#peerFetch(peer, '/v1/group-session/seed', {
              method: 'POST', timeoutMs: 25000,
              body: { sessionId: member.sessionId, seedText, requestId },
            })
          }
        } catch (error) {
          warnings.push(`未能把工作上下文发送给「${member.title}@${member.nodeName}」：${errorMessage(error)}`)
        }
      }
      this.#save()
    } else {
      for (const member of members) {
        const ownKey = `${member.nodeKey}::${member.sessionId}`
        const digest = this.#buildHistoryDigest(sources, histories, ownKey)
        if (!digest) continue
        const contextText = `【跨端群聊 · ${name} · 工程背景导入】\n下面是同群其他成员对话最近的历史记录，供你快速熟悉群聊工程对接环境（这是背景上下文，不需要单独回复）：\n\n${digest}`
        try {
          if (member.nodeKey === 'local') {
            await this.#appendVisibleText(member.sessionId, contextText)
          } else {
            const peer = this.#peer(member.nodeKey)
            await this.#peerFetch(peer, '/v1/sessions/context', {
              method: 'POST', timeoutMs: 20000,
              body: { sessionId: member.sessionId, text: contextText },
            })
          }
        } catch (error) {
          warnings.push(`未能把群聊工程背景写入「${member.title}@${member.nodeName}」：${errorMessage(error)}`)
        }
      }
    }
    return { group: jsonClone(group), warnings }
  }

  async addMembers(groupId, input) {
    await this.ready
    const group = this.#group(groupId)
    const body = input && typeof input === 'object' ? input : {}
    const requested = this.#normalizeMembersInput(body.members)
    const fresh = requested.filter((m) => !group.members.some((x) => x.nodeKey === m.nodeKey && x.sessionId === m.sessionId))
    if (!fresh.length) throw new ServiceError(409, 'member-exists', '所选对话已经在这个群聊里了')
    if (group.members.length + fresh.length > MAX_GROUP_MEMBERS) {
      throw new ServiceError(400, 'too-many-members', `一个群聊最多 ${MAX_GROUP_MEMBERS} 个成员`)
    }
    const members = await this.#resolveMembers(fresh)
    group.members.push(...members)
    for (const member of members) if (member.nodeKey === 'local') this.#addLocalBinding(group, member)
    group.updatedAt = nowIso()
    this.#save()
    const remoteJoined = []
    let joining = null
    try {
      for (const member of members) {
        if (member.nodeKey === 'local') continue
        joining = member
        await this.#joinRemoteMember(group, member)
        remoteJoined.push(member)
      }
    } catch (error) {
      for (const member of remoteJoined) await this.#leaveRemoteMember(group, member)
      const ids = new Set(members.map((m) => m.id))
      group.members = group.members.filter((m) => !ids.has(m.id))
      for (const member of members) {
        if (member.nodeKey === 'local') this.#removeBinding(group.id, member.sessionId)
      }
      this.#save()
      throw new ServiceError(error.status || 502, 'join-failed', `对话「${joining?.title || ''}」加入实时群聊失败：${errorMessage(error)}`)
    }
    return { group: jsonClone(group) }
  }

  async removeMember(groupId, memberId) {
    await this.ready
    const group = this.#group(groupId)
    const member = group.members.find((m) => m.id === memberId)
    if (!member) throw new ServiceError(404, 'member-not-found', '找不到该群成员')
    if (member.nodeKey !== 'local') await this.#leaveRemoteMember(group, member, member.createdForGroup === true)
    this.#removeBinding(group.id, member.sessionId)
    group.members = group.members.filter((m) => m.id !== memberId)
    group.updatedAt = nowIso()
    this.#save()
    if (member.createdForGroup) await this.#removeCreatedSession(member.nodeKey, member.sessionId)
    return { group: jsonClone(group) }
  }

  async updateGroup(groupId, patch) {
    await this.ready
    const group = this.#group(groupId)
    const body = patch && typeof patch === 'object' ? patch : {}
    if (body.name !== undefined) {
      const name = String(body.name).trim().slice(0, 120)
      if (!name) throw new ServiceError(400, 'bad-name', '群聊名称不能为空')
      group.name = name
    }
    if (body.autoReply !== undefined) group.autoReply = body.autoReply !== false
    if (body.fileTargetDir !== undefined) group.fileTargetDir = String(body.fileTargetDir || '').trim().slice(0, 1000)
    group.updatedAt = nowIso()
    for (const binding of this.state.bindings) {
      if (binding.local && binding.roomId === group.id) {
        binding.roomName = group.name
        binding.autoReply = group.autoReply
      }
    }
    this.#save()
    return { group: jsonClone(group) }
  }

  async deleteGroup(groupId) {
    await this.ready
    const group = this.#group(groupId)
    const createdMembers = group.members.filter((m) => m.createdForGroup === true)
    for (const member of group.members) {
      if (member.nodeKey !== 'local') await this.#leaveRemoteMember(group, member, member.createdForGroup === true)
    }
    this.#removeLocalBindingsForRoom(group.id)
    this.state.groups = this.state.groups.filter((g) => g.id !== group.id)
    this.#save()
    const archivedSessions = []
    for (const member of createdMembers) {
      await this.#removeCreatedSession(member.nodeKey, member.sessionId)
      archivedSessions.push(member.sessionId)
    }
    return { removed: groupId, archivedSessions }
  }

  async dissolveRoom(target) {
    await this.ready
    const needle = String(target || '').trim()
    if (!needle) throw new ServiceError(400, 'bad-group', '缺少要解散的群聊 ID 或名称')
    let group = this.state.groups.find((g) => g.id === needle)
    if (!group) group = this.state.groups.find((g) => g.name === needle)
    if (group) return this.deleteGroup(group.id)
    let binding = this.state.bindings.find((b) => b.roomId === needle)
    if (!binding) binding = this.state.bindings.find((b) => b.roomName === needle)
    if (!binding) throw new ServiceError(404, 'group-not-found', '找不到这个群聊，可能已经解散')
    if (binding.local) {
      const localGroup = this.state.groups.find((g) => g.id === binding.roomId)
      if (localGroup) return this.deleteGroup(localGroup.id)
      this.#removeBindingAndArchive(binding)
      this.#save()
      return { removed: binding.roomId, localOnly: true, archivedSessions: binding.createdForGroup ? [binding.sessionId] : [] }
    }
    let result
    try {
      const data = await this.#coordinatorFetch(binding, `/v1/rooms/${encodeURIComponent(binding.roomId)}/dissolve`, {
        method: 'POST', timeoutMs: 30000, body: {},
      })
      result = data.result || { removed: binding.roomId }
    } catch (error) {
      if ([403, 404, 405, 410].includes(error.status)) {
        throw new ServiceError(502, 'coordinator-too-old', '群聊协调节点还不是 2.2.1+，需要先更新协调节点后再解散！')
      }
      throw new ServiceError(error.status || 502, 'dissolve-failed', `解散群聊失败：${errorMessage(error)}`)
    }
    const current = this.#getBinding(binding.roomId, binding.sessionId)
    if (current) {
      const created = current.createdForGroup === true
      this.#removeBinding(current.roomId, current.sessionId)
      this.#save()
      if (created) await this.#archiveLocalSession(current.sessionId)
    }
    return result
  }

  // ── Room messages ────────────────────────────────────────────────

  #appendRoomMessage(group, input) {
    const role = ['user', 'assistant', 'system'].includes(input.role) ? input.role : null
    if (!role) throw new ServiceError(400, 'bad-message', '消息角色无效')
    const text = String(input.text ?? '').trim()
    if (!text) throw new ServiceError(400, 'empty-message', '消息不能为空')
    if (text.length > 40000) throw new ServiceError(400, 'message-too-long', '消息不要超过 40000 个字符')
    const clientMessageId = input.clientMessageId ? String(input.clientMessageId).slice(0, 160) : ''
    if (clientMessageId) {
      const dup = group.messages.find((m) => m.clientMessageId === clientMessageId)
      if (dup) return dup
    }
    let member = null
    if (input.memberId) {
      member = group.members.find((m) => m.id === input.memberId)
      if (!member) throw new ServiceError(404, 'member-not-found', '消息成员不在该群聊中')
      if (input.sessionId && input.sessionId !== member.sessionId) throw new ServiceError(400, 'member-mismatch', '消息会话与成员不匹配')
    }
    const now = nowIso()
    const seq = (Number.isInteger(group.seq) ? group.seq : 0) + 1
    const message = {
      id: newId('msg'), seq, role, text: text.slice(0, 40000), ts: now,
      memberId: member?.id || '', memberName: member?.title || '群聊',
      nodeName: member?.nodeName || '', origin: member ? (input.origin === 'composer' ? 'composer' : 'session') : 'composer',
      ...(clientMessageId ? { clientMessageId } : {}),
    }
    group.seq = seq
    group.messages.push(message)
    if (group.messages.length > MAX_ROOM_MESSAGES) group.messages = group.messages.slice(-MAX_ROOM_MESSAGES)
    group.updatedAt = now
    this.#save()
    return message
  }

  async postComposerMessage(groupId, text) {
    await this.ready
    const group = this.#group(groupId)
    return { message: this.#appendRoomMessage(group, { role: 'user', text, origin: 'composer', memberId: '' }) }
  }

  // ── Binding polling / delivery ───────────────────────────────────

  #startPolling() {
    if (this.pollTimer || this.disposed) return
    this.pollTimer = setInterval(() => { void this.#pollBindings() }, 1000)
    this.pollTimer.unref?.()
  }

  async #pollBindings() {
    if (this.disposed || !this.state) return
    for (const binding of [...this.state.bindings]) {
      const key = this.#bindingKey(binding.roomId, binding.sessionId)
      if (this.polling.has(key)) continue
      this.polling.add(key)
      void this.#flushOutbox(key).catch(() => {})
      void this.#pollBinding(key).catch((error) => {
        this.logger?.warn?.('[dsh-tailnet-group] 轮询群聊消息失败：' + errorMessage(error))
      }).finally(() => { this.polling.delete(key) })
    }
  }

  async #pollBinding(key) {
    const binding = this.#getBindingByKey(key)
    if (!binding || this.disposed) return
    const now = nowIso()
    let items = []
    let meta = null
    if (binding.local) {
      const group = this.state.groups.find((g) => g.id === binding.roomId)
      if (!group) {
        this.#removeBindingAndArchive(binding)
        this.#save()
        return
      }
      meta = {
        id: group.id, name: group.name, autoReply: group.autoReply !== false, seq: group.seq,
        members: group.members.map((m) => this.#memberSummary(m)),
      }
      items = group.messages.filter((m) => m.seq > binding.lastSeq).slice(0, 200)
    } else {
      try {
        const query = `after=${binding.lastSeq}&memberId=${encodeURIComponent(binding.memberId)}&sessionId=${encodeURIComponent(binding.sessionId)}`
        const data = await this.#coordinatorFetch(binding, `/v1/rooms/${encodeURIComponent(binding.roomId)}/events?${query}`, { timeoutMs: 8000 })
        meta = data.room || null
        items = Array.isArray(data.items) ? data.items : []
      } catch (error) {
        if ([403, 404, 410].includes(error.status)) {
          this.#removeBindingAndArchive(binding)
          this.#save()
          return
        }
        const message = errorMessage(error)
        if (binding.connected !== false || binding.lastError !== message) {
          binding.connected = false
          binding.lastError = message
          binding.lastPollAt = now
          this.#save()
        }
        return
      }
    }
    await this.#processRoomItems(binding, items, meta, now)
  }

  async #processRoomItems(binding, items, meta, now) {
    let changed = false
    let toDeliver = []
    const metaName = typeof meta?.name === 'string' && meta.name ? meta.name : binding.roomName
    const metaAuto = meta?.autoReply !== undefined ? meta.autoReply !== false : binding.autoReply
    const metaMembers = Array.isArray(meta?.members)
      ? meta.members.map(normalizeMemberSummary).filter(Boolean)
      : binding.members
    if (binding.roomName !== metaName) { binding.roomName = metaName; changed = true }
    if (binding.autoReply !== metaAuto) { binding.autoReply = metaAuto; changed = true }
    if (JSON.stringify(binding.members) !== JSON.stringify(metaMembers)) { binding.members = metaMembers; changed = true }
    if (Number.isInteger(meta?.seq) && binding.totalMessages !== meta.seq) { binding.totalMessages = meta.seq; changed = true }
    if (binding.connected !== true || (binding.lastError && !(binding.outbox && binding.outbox.length))) {
      binding.connected = true
      if (!(binding.outbox && binding.outbox.length)) binding.lastError = ''
      changed = true
    }
    binding.lastPollAt = now

    const sorted = [...items].sort((a, b) => (Number(a?.seq) || 0) - (Number(b?.seq) || 0))
    const queuedIds = new Set((binding.pending || []).map((m) => m.id))
    for (const item of sorted) {
      if (!item || typeof item !== 'object') continue
      const seq = Number(item.seq)
      if (!Number.isInteger(seq) || seq <= binding.lastSeq) continue
      if (!['user', 'assistant', 'system'].includes(item.role) || typeof item.text !== 'string' || !item.text.trim()) continue
      const message = messageFromRaw(item, seq)
      if (!message) continue
      binding.lastSeq = seq
      changed = true
      if (!binding.messages.some((m) => m.id === message.id)) {
        binding.messages.push(jsonClone(message))
        binding.messages.sort((a, b) => a.seq - b.seq)
        if (binding.messages.length > MAX_CACHE_MESSAGES) binding.messages = binding.messages.slice(-MAX_CACHE_MESSAGES)
      }
      if (message.memberId && message.memberId === binding.memberId) continue
      if (queuedIds.has(message.id)) continue
      if (!Array.isArray(binding.pending)) binding.pending = []
      binding.pending.push(jsonClone(message))
      queuedIds.add(message.id)
    }
    if (changed) this.#save()
    await this.#flushPending(binding)
  }

  #isWakeMessage(binding, message) {
    return message?.role === 'user' && binding.autoReply !== false
  }

  async #flushPending(binding) {
    let changed = false
    if (!Array.isArray(binding.pending)) binding.pending = []
    const key = this.#bindingKey(binding.roomId, binding.sessionId)
    const retryAt = this.deliveryBackoff.get(key) || 0
    if (Date.now() < retryAt) return
    if (retryAt) this.deliveryBackoff.delete(key)
    while (binding.pending.length > 0) {
      const first = binding.pending[0]
      try {
        if (this.#isWakeMessage(binding, first)) {
          const delivered = await this.#deliverInbound(binding, first)
          if (!delivered) break
          binding.pending.shift()
          changed = true
          continue
        }
        // Batch consecutive context-only messages into one visible append. This
        // cuts down session-log opens and agent resumes when a turn produces many
        // assistant steps or several files arrive together.
        let count = 0
        while (count < binding.pending.length && count < 20 && !this.#isWakeMessage(binding, binding.pending[count])) count++
        const batch = binding.pending.slice(0, Math.max(1, count))
        const text = batch.map((message) => this.#formatRoomMessage(binding, message)).join('\n\n---\n\n')
        await this.#appendVisibleText(binding.sessionId, text)
        binding.pending.splice(0, batch.length)
        changed = true
      } catch (error) {
        const text = errorMessage(error)
        if (/too many open files|EMFILE|ENFILE/i.test(text) || error?.code === 'EMFILE' || error?.code === 'ENFILE') {
          // Avoid hammering session/log opens while the process is out of file descriptors.
          this.deliveryBackoff.set(key, Date.now() + 5000)
        }
        if (binding.lastError !== text) { binding.lastError = text; changed = true }
        break
      }
    }
    if (binding.lastError && binding.pending.length === 0) { binding.lastError = ''; changed = true }
    if (changed) this.#save()
  }

  #formatRoomMessage(binding, message) {
    const fromComposer = !message.memberId
    const who = fromComposer
      ? '群聊公共输入框（人类）'
      : `${message.memberName || '成员'}${message.nodeName ? ` @ ${message.nodeName}` : ''}`
    if (message.role === 'assistant') {
      return `【跨端群聊 · ${binding.roomName}】\n成员「${who}」的最新进展（仅作上下文同步，不必单独回复）：\n${message.text}`
    }
    if (message.role === 'system') {
      return `【跨端群聊 · ${binding.roomName}】\n系统消息：\n${message.text}`
    }
    return `【跨端群聊 · ${binding.roomName}】\n来自「${who}」的消息：\n${message.text}\n\n（这条消息来自同一群聊中的另一个 DSH 对话。请留在你当前设备的原工作区、权限和工具环境中处理；你的最终回复会自动同步回群聊，其他对话的进展也会实时同步到这里。）`
  }

  #injectContext(binding, text) {
    const agent = this.agents && typeof this.agents.get === 'function' ? this.agents.get(binding.sessionId) : undefined
    if (!agent || typeof agent.inject !== 'function') return false
    const block = Object.freeze({ type: 'text', text })
    const message = Object.freeze({
      id: crypto.randomUUID(),
      role: 'user',
      content: Object.freeze([block]),
      source: Object.freeze({ kind: 'tailnet-group' }),
    })
    try {
      agent.inject(message)
      return true
    } catch (error) {
      throw new Error(`写入本对话上下文失败：${errorMessage(error)}`)
    }
  }

  async #deliverInbound(binding, message) {
    const text = this.#formatRoomMessage(binding, message)
    if (message.role === 'user' && binding.autoReply !== false) {
      try {
        await this.sessionController.prompt({
          requestId: `${RELAY_PREFIX}${message.id}`,
          sessionId: binding.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text }],
        }, AbortSignal.timeout(15000))
      } catch (error) {
        const wrapped = new Error(`把群聊消息送入本对话失败：${errorMessage(error)}`)
        wrapped.code = error?.code
        throw wrapped
      }
      return true
    }
    return this.#appendVisibleText(binding.sessionId, text)
  }

  // ── Outbound from the local conversation ─────────────────────────

  onSessionEvent(session, event) {
    try {
      if (!this.state || this.disposed || !session?.id || !event) return
      const sessionId = session.id
      const bindings = this.#localBindingsForSession(sessionId).filter((b) => this.#getBinding(b.roomId, b.sessionId) === b)
      if (!bindings.length) return
      if (event.type === 'user/message') {
        const data = event.data
        if (data?.source?.kind !== 'user') return
        const rpcId = String(data.source?.rpcId || '')
        if (isInternalRequestId(rpcId)) return
        const text = extractText(data.content)
        const attachments = this.#extractAttachments(data.content)
        if (!text && !attachments.length) return
        const clientMessageId = `${sessionId}:${event.seq}:user`
        if (!attachments.length) {
          for (const binding of bindings) this.#enqueueOutbound(binding, 'user', text, clientMessageId)
          return
        }
        void this.#mirrorHumanAttachments(sessionId, bindings, event, text, attachments, clientMessageId)
          .catch((error) => this.logger?.warn?.('[dsh-tailnet-group] 同步对话附件失败：' + errorMessage(error)))
        return
      }
      if (event.type === 'assistant/message') {
        if (event.data?.interrupted === true) return
        // Share every committed assistant text step immediately. Earlier versions
        // waited for turn/end and lost progress text when a turn was aborted or
        // produced several assistant steps before finishing.
        const text = extractText(event.data?.message?.content)
        if (!text) return
        for (const binding of bindings) {
          this.#enqueueOutbound(binding, 'assistant', text, `${sessionId}:${event.seq}:assistant`)
        }
        return
      }
      if (event.type === 'tool/call') {
        this.#onToolCallForFileSync(sessionId, event)
        return
      }
      if (event.type === 'tool/result') {
        this.#onToolResultForFileSync(sessionId, event)
        return
      }
      if (event.type === 'workspace/changes') {
        void this.#onWorkspaceChangesForFileSync(sessionId, event.seq).catch((error) => {
          this.logger?.warn?.('[dsh-tailnet-group] 处理产出文件同步失败：' + errorMessage(error))
        })
      }
    } catch (error) {
      this.logger?.warn?.('[dsh-tailnet-group] 捕获本对话消息失败：' + errorMessage(error))
    }
  }

  async #mirrorHumanAttachments(sessionId, bindings, event, text, attachments, clientMessageId) {
    const loaded = []
    for (const attachment of attachments) {
      try {
        const data = await this.#readAttachmentBytes(attachment)
        loaded.push({ ...attachment, data })
      } catch (error) {
        this.logger?.warn?.(`[dsh-tailnet-group] 读取附件「${attachment.name}」失败：` + errorMessage(error))
      }
    }
    for (const binding of bindings) {
      for (const file of loaded) {
        try {
          await this.#sendFileForBinding(binding, {
            fromMemberId: binding.memberId, targetMemberId: 'others', kind: 'attachment',
            fileName: this.#sanitizeFileName(file.name), dataBase64: file.data.toString('base64'), relativePath: this.#sanitizeFileName(file.name), targetDir: '',
          })
        } catch (error) {
          this.logger?.warn?.(`[dsh-tailnet-group] 附件「${file.name}」同步失败：` + errorMessage(error))
        }
      }
      const roomText = text || `【文件】${attachments.map((a) => a.name).join('、')}`
      this.#enqueueOutbound(binding, 'user', roomText, clientMessageId)
    }
  }

  #extractWritePaths(toolName, args, rawArgs) {
    const name = String(toolName || '').toLowerCase()
    const known = ['write', 'edit', 'apply_patch', 'multi_edit', 'write_file', 'edit_file', 'create_file', 'str_replace_editor', 'replace_file_content']
    if (!known.includes(name) && !name.includes('write') && !name.includes('edit') && !name.includes('patch')) return []
    const paths = new Set()
    const add = (value) => {
      if (typeof value !== 'string') return
      const clean = value.trim()
      if (clean) paths.add(clean)
    }
    const collect = (value) => {
      if (!value) return
      if (typeof value === 'string') { add(value); return }
      if (Array.isArray(value)) { for (const item of value) collect(item); return }
      if (typeof value === 'object') {
        for (const key of ['file_path', 'filePath', 'path', 'target_file', 'notebook_path', 'filename']) add(value[key])
        for (const key of ['paths', 'files']) collect(value[key])
      }
    }
    let parsed = args
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed) } catch { parsed = null }
    }
    if (parsed && typeof parsed === 'object') collect(parsed)
    const patchTexts = []
    if (parsed && typeof parsed === 'object') {
      for (const key of ['patch', 'input', 'diff']) if (typeof parsed[key] === 'string') patchTexts.push(parsed[key])
    }
    if (typeof rawArgs === 'string') {
      let rawIsJson = false
      try { JSON.parse(rawArgs); rawIsJson = true } catch { rawIsJson = false }
      if (!rawIsJson) patchTexts.push(rawArgs)
    }
    for (const patch of patchTexts) {
      for (const line of patch.split(/\r?\n/)) {
        const m = /^\*\*\* (?:Add File|Update File|Move to):\s*(.+?)\s*$/.exec(line)
        if (m) add(m[1])
        const plus = /^\+\+\+ b\/(.+?)\s*$/.exec(line)
        if (plus) add(plus[1])
      }
    }
    return [...paths]
  }

  #onToolCallForFileSync(sessionId, event) {
    const data = event.data || {}
    const callId = String(data.callId || '')
    if (!callId) return
    const now = Date.now()
    for (const [id, call] of this.toolCalls) if (now - call.at > 300000) this.toolCalls.delete(id)
    const paths = this.#extractWritePaths(data.name, data.arguments, data.arguments)
    if (paths.length) this.toolCalls.set(callId, { sessionId, paths, at: now })
  }

  #enqueueFileTask(task) {
    const run = this.fileQueue.catch(() => {}).then(task)
    this.fileQueue = run.catch(() => {})
    return run
  }

  #onToolResultForFileSync(sessionId, event) {
    const data = event.data || {}
    const callId = String(data.callId || data.toolCallId || data.message?.toolCallId || '')
    if (!callId) return
    const call = this.toolCalls.get(callId)
    if (!call) return
    this.toolCalls.delete(callId)
    if (data.isError === true || data.error || data.ok === false) return
    const timer = setTimeout(() => {
      void this.#enqueueFileTask(() => this.#syncProducedFiles(sessionId, call.paths, '')).catch((error) => {
        this.logger?.warn?.('[dsh-tailnet-group] 同步产出文件失败：' + errorMessage(error))
      })
    }, 180)
    timer.unref?.()
  }

  async #onWorkspaceChangesForFileSync(sessionId, seq) {
    if (!this.workspaceChanges || typeof this.workspaceChanges.summary !== 'function') return
    const summary = this.workspaceChanges.summary(sessionId, seq)
    if (!summary || !Array.isArray(summary.files) || !summary.files.length) return
    await this.#enqueueFileTask(() => this.#syncProducedFiles(sessionId, summary.files.map((f) => f.path).filter(Boolean), summary.cwd || ''))
  }

  #isSkippedSyncPath(absPath) {
    const parts = String(absPath || '').split(/[\\/]+/).filter(Boolean)
    return parts.some((part) => SYNCED_FILE_SKIP.includes(part))
  }

  async #syncProducedFiles(sessionId, rawPaths, baseCwd = '') {
    const bindings = this.#localBindingsForSession(sessionId).filter((b) => this.#getBinding(b.roomId, b.sessionId) === b)
    if (!bindings.length || !Array.isArray(rawPaths)) return
    const cwd = baseCwd || await this.#sessionCwd(sessionId)
    const fallbackRoot = cwd || this.#dshHome()
    let sent = 0
    for (const rawPath of rawPaths) {
      if (sent >= MAX_AUTO_FILES_PER_EVENT) break
      const text = String(rawPath || '').trim()
      if (!text) continue
      const absPath = path.isAbsolute(text) ? path.normalize(text) : path.resolve(fallbackRoot, text)
      if (this.#isSkippedSyncPath(absPath)) continue
      let stat
      try { stat = await fs.stat(absPath) } catch { continue }
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_FILE_BYTES) continue
      const key = `${sessionId}::${absPath.toLowerCase()}`
      const signature = `${stat.size}:${stat.mtimeMs}`
      if (this.syncedFiles.get(key) === signature) continue
      const received = this.receivedFiles.get(absPath.toLowerCase())
      if (received === signature) continue
      if (received) this.receivedFiles.delete(absPath.toLowerCase())
      this.syncedFiles.set(key, signature)
      let buf
      try { buf = await fs.readFile(absPath) } catch { this.syncedFiles.delete(key); continue }
      let relPath = cwd ? path.relative(cwd, absPath) : path.basename(absPath)
      if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) relPath = path.basename(absPath)
      relPath = relPath.replace(/\\/g, '/')
      let anyOk = false
      for (const binding of bindings) {
        try {
          const result = await this.#sendFileForBinding(binding, {
            fromMemberId: binding.memberId, targetMemberId: 'others', kind: 'produced',
            fileName: path.basename(absPath), dataBase64: buf.toString('base64'), relativePath: relPath, targetDir: '',
          })
          if (result && (result.ok || (Array.isArray(result.results) && result.results.some((r) => r.ok)))) anyOk = true
        } catch (error) {
          this.logger?.warn?.(`[dsh-tailnet-group] 产出文件「${path.basename(absPath)}」同步失败：` + errorMessage(error))
        }
      }
      if (anyOk) sent++
      else this.syncedFiles.delete(key)
    }
  }

  #cacheMessage(binding, message) {
    if (!message || !message.id) return
    if (!binding.messages.some((m) => m.id === message.id)) {
      binding.messages.push(jsonClone(message))
      binding.messages.sort((a, b) => a.seq - b.seq)
      if (binding.messages.length > MAX_CACHE_MESSAGES) binding.messages = binding.messages.slice(-MAX_CACHE_MESSAGES)
    }
    if (Number.isInteger(message.seq) && message.seq > (binding.totalMessages || 0)) binding.totalMessages = message.seq
  }

  #enqueueOutbound(binding, role, text, clientMessageId) {
    if (!Array.isArray(binding.outbox)) binding.outbox = []
    if (!binding.outbox.some((x) => x.clientMessageId === clientMessageId)) {
      binding.outbox.push({
        id: newId('out'), role, text, clientMessageId,
        createdAt: nowIso(), attempts: 0, nextAttemptAt: 0,
      })
      this.#save()
    }
    void this.#flushOutbox(this.#bindingKey(binding.roomId, binding.sessionId))
  }

  async #flushOutbox(key) {
    if (this.outboxRunning.has(key)) return
    this.outboxRunning.add(key)
    try {
      for (;;) {
        const binding = this.#getBindingByKey(key)
        if (!binding) break
        if (!Array.isArray(binding.outbox)) binding.outbox = []
        const item = binding.outbox[0]
        if (!item) break
        if (Number(item.nextAttemptAt) > Date.now()) break
        try {
          await this.#sendOutboxItem(binding, item)
          const current = this.#getBindingByKey(key)
          if (current) {
            current.outbox = current.outbox.filter((x) => x.id !== item.id)
            current.connected = true
            if (current.lastError.startsWith('同步到群聊失败')) current.lastError = ''
            this.#save()
          }
        } catch (error) {
          const current = this.#getBindingByKey(key)
          if (current) {
            item.attempts = (item.attempts || 0) + 1
            item.nextAttemptAt = Date.now() + Math.min(30000, 1000 * Math.pow(2, Math.min(item.attempts, 5)))
            current.lastError = `同步到群聊失败：${errorMessage(error)}`
            if ([403, 404, 410].includes(error.status)) {
              this.#removeBindingAndArchive(current)
            }
            this.#save()
          }
          break
        }
      }
    } finally {
      this.outboxRunning.delete(key)
    }
  }

  async #sendOutboxItem(binding, item) {
    const payload = {
      memberId: binding.memberId, sessionId: binding.sessionId,
      role: item.role, text: item.text, clientMessageId: item.clientMessageId, origin: 'session',
    }
    if (binding.local) {
      const group = this.state.groups.find((g) => g.id === binding.roomId)
      if (!group) throw new ServiceError(404, 'group-not-found', '群聊不存在')
      const message = this.#appendRoomMessage(group, payload)
      this.#cacheMessage(binding, message)
      this.#save()
      return
    }
    const data = await this.#coordinatorFetch(binding, `/v1/rooms/${encodeURIComponent(binding.roomId)}/messages`, {
      method: 'POST', timeoutMs: 10000, body: payload,
    })
    const message = data.message
    if (!message) throw new ServiceError(502, 'coordinator-error', '协调节点没有返回已保存的消息')
    this.#cacheMessage(binding, message)
  }

  async #coordinatorFetch(binding, endpoint, options = {}) {
    const method = options.method || 'GET'
    const combined = this.#signalWithTimeout(options.signal, Math.max(1000, options.timeoutMs || 8000))
    try {
      let response
      try {
        response = await this.fetchImpl(`${binding.coordinatorUrl}${endpoint}`, {
          method,
          headers: {
            Authorization: `Bearer ${binding.coordinatorToken || this.state.config.token}`, Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
          signal: combined.signal,
        })
      } catch (error) {
        if (combined.didTimeout()) throw new ServiceError(504, 'coordinator-timeout', '连接群聊协调节点超时')
        throw new ServiceError(502, 'coordinator-unreachable', `连不上群聊协调节点（${binding.coordinatorUrl}）：${errorMessage(error)}`)
      }
      const raw = await response.text()
      let data = null
      try { data = raw ? JSON.parse(raw) : null } catch { data = null }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) throw new ServiceError(401, 'coordinator-auth', '群聊协调节点鉴权失败：请确认两端集群口令一致')
        throw new ServiceError(response.status, data?.code || 'coordinator-http', String(data?.error || `协调节点返回 HTTP ${response.status}`))
      }
      if (!data || data.ok !== true) throw new ServiceError(502, 'coordinator-error', String(data?.error || '群聊协调节点返回失败'))
      return data
    } finally {
      combined.cleanup()
    }
  }

  // ── UI read/send helpers ─────────────────────────────────────────

  async sessionRooms(sessionId) {
    await this.ready
    const sid = String(sessionId || '').trim()
    if (!sid) return { rooms: [] }
    const rooms = []
    for (const binding of this.state.bindings.filter((b) => b.sessionId === sid)) {
      if (binding.local) {
        const group = this.state.groups.find((g) => g.id === binding.roomId)
        if (!group) continue
        rooms.push({
          roomId: group.id, name: group.name, autoReply: group.autoReply !== false,
          local: true, groupSession: binding.createdForGroup === true,
          connected: true, lastError: binding.lastError || '', memberId: binding.memberId,
          coordinatorUrl: binding.coordinatorUrl,
          members: group.members.map((m) => this.#memberSummary(m)),
          messages: jsonClone(group.messages.slice(-60)), seq: group.seq,
          totalMessages: group.messages.length, lastMessageAt: group.messages.length ? group.messages[group.messages.length - 1].ts : '',
        })
      } else {
        rooms.push({
          roomId: binding.roomId, name: binding.roomName, autoReply: binding.autoReply !== false,
          local: false, groupSession: binding.createdForGroup === true,
          connected: binding.connected !== false, lastError: binding.lastError || '', memberId: binding.memberId,
          coordinatorUrl: binding.coordinatorUrl,
          members: jsonClone(binding.members),
          messages: jsonClone(binding.messages.slice(-60)), seq: binding.lastSeq,
          totalMessages: binding.totalMessages,
          lastMessageAt: binding.messages.length ? binding.messages[binding.messages.length - 1].ts : '',
        })
      }
    }
    return { rooms }
  }

  #findRoomTarget(groupId) {
    const id = String(groupId || '')
    const group = this.state.groups.find((g) => g.id === id)
    if (group) return { group, binding: null }
    const binding = this.state.bindings.find((b) => b.roomId === id)
    if (binding) return { group: null, binding }
    return null
  }

  async sendPublicFile(input) {
    await this.ready
    const body = input && typeof input === 'object' ? input : {}
    const found = this.#findRoomTarget(body.groupId)
    if (!found) throw new ServiceError(404, 'group-not-found', '群聊不存在')
    const data = String(body.dataBase64 || '')
    const fileName = this.#sanitizeFileName(body.fileName)
    if (!data) throw new ServiceError(400, 'empty-file', '文件内容为空')
    if (found.group) {
      return this.#handleRoomFile(found.group, {
        fromMemberId: '', targetMemberId: 'all', kind: 'public', fileName,
        dataBase64: data, targetDir: String(body.targetDir || '').trim(),
      })
    }
    return this.#sendFileForBinding(found.binding, {
      fromMemberId: '', targetMemberId: 'all', kind: 'public', fileName,
      dataBase64: data, targetDir: String(body.targetDir || '').trim(),
    })
  }

  async sendCustomFile(input) {
    await this.ready
    const body = input && typeof input === 'object' ? input : {}
    const found = this.#findRoomTarget(body.groupId)
    if (!found) throw new ServiceError(404, 'group-not-found', '群聊不存在')
    const data = String(body.dataBase64 || '')
    const fileName = this.#sanitizeFileName(body.fileName)
    if (!data) throw new ServiceError(400, 'empty-file', '文件内容为空')
    const targetMemberId = String(body.targetMemberId || 'all')
    const targetDir = String(body.targetDir || '').trim()
    if (found.group) {
      return this.#handleRoomFile(found.group, {
        fromMemberId: String(body.fromMemberId || ''), targetMemberId, kind: 'manual', fileName,
        dataBase64: data, targetDir,
      })
    }
    return this.#sendFileForBinding(found.binding, {
      fromMemberId: body.fromMemberId !== undefined ? String(body.fromMemberId) : found.binding.memberId,
      targetMemberId, kind: 'manual', fileName, dataBase64: data, targetDir,
    })
  }

  async sessionRoomSend(sessionId, roomId, text) {
    await this.ready
    const messageText = String(text ?? '').trim()
    if (!messageText) throw new ServiceError(400, 'empty-message', '消息不能为空')
    if (messageText.length > 40000) throw new ServiceError(400, 'message-too-long', '消息不要超过 40000 个字符')
    const binding = this.#getBinding(String(roomId || ''), String(sessionId || ''))
    if (!binding) throw new ServiceError(404, 'binding-not-found', '当前对话没有加入这个群聊')
    let message
    if (binding.local) {
      const group = this.state.groups.find((g) => g.id === binding.roomId)
      if (!group) throw new ServiceError(404, 'group-not-found', '群聊不存在')
      message = this.#appendRoomMessage(group, { role: 'user', text: messageText, origin: 'composer', memberId: '' })
    } else {
      const data = await this.#coordinatorFetch(binding, `/v1/rooms/${encodeURIComponent(binding.roomId)}/messages`, {
        method: 'POST', timeoutMs: 10000,
        body: { role: 'user', text: messageText, origin: 'composer', memberId: '' },
      })
      message = data.message
    }
    if (message) {
      // Cache for the dock UI, but keep lastSeq so the normal poll still delivers
      // this composer message to the local session and advances the cursor.
      this.#cacheMessage(binding, message)
      this.#save()
    }
    return { message: jsonClone(message) }
  }

  // ── Peer HTTP protocol ───────────────────────────────────────────

  #authorized(req) {
    const header = String(req.headers.authorization || '')
    const match = /^Bearer\s+(.+)$/i.exec(header)
    return tokenMatches(match?.[1] || '', this.state.config.token)
  }

  async #handlePeerHttp(req, res) {
    try {
      await this.ready
      if (!this.state) return sendJson(res, 503, { ok: false, error: this.initError || '服务未就绪' })
      if (!this.#authorized(req)) return sendJson(res, 401, { ok: false, error: '未授权：集群口令不匹配' })
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = url.pathname.replace(/\/+$/, '') || '/'
      if (req.method === 'GET' && pathname === '/v1/ping') {
        return sendJson(res, 200, {
          ok: true, service: SERVICE_TAG, protocol: PROTOCOL_VERSION, version: this.version,
          nodeId: this.state.nodeId, name: this.state.config.name, tailnetIps: localTailscaleIps(),
        })
      }
      if (req.method === 'GET' && pathname === '/v1/sessions') {
        return sendJson(res, 200, {
          ok: true, service: SERVICE_TAG, nodeId: this.state.nodeId, name: this.state.config.name,
          items: await this.#listLocalSessions(),
        })
      }
      if (req.method === 'POST' && pathname === '/v1/rooms/join') {
        const body = await readBody(req)
        const roomId = String(body.roomId || '').trim()
        const sessionId = String(body.sessionId || '').trim()
        const memberId = String(body.memberId || '').trim()
        if (!roomId || !sessionId || !memberId) throw new ServiceError(400, 'bad-join', '加入群聊的参数不完整')
        const coordinatorUrl = normalizePeerUrl(body.coordinatorUrl)
        const recentMessages = []
        if (Array.isArray(body.recentMessages)) {
          for (let i = 0; i < body.recentMessages.length && i < MAX_CACHE_MESSAGES; i++) {
            const m = messageFromRaw(body.recentMessages[i], i + 1)
            if (m) recentMessages.push(m)
          }
        }
        const binding = {
          roomId,
          roomName: String(body.roomName || '跨端群聊').trim().slice(0, 120) || '跨端群聊',
          coordinatorUrl,
          coordinatorToken: String(body.coordinatorToken || '').slice(0, 256),
          coordinatorNodeId: String(body.coordinatorNodeId || ''),
          coordinatorName: String(body.coordinatorName || '节点').slice(0, 80),
          local: false,
          createdForGroup: body.createdForGroup === true,
          memberId,
          nodeId: String(body.nodeId || ''),
          sessionId,
          autoReply: body.autoReply !== false,
          lastSeq: Number.isInteger(body.lastSeq) && body.lastSeq >= 0 ? body.lastSeq : 0,
          totalMessages: Number.isInteger(body.totalMessages) && body.totalMessages >= 0 ? body.totalMessages : recentMessages.length,
          joinedAt: nowIso(),
          lastPollAt: '',
          lastError: '',
          connected: true,
          members: Array.isArray(body.members) ? body.members.map(normalizeMemberSummary).filter(Boolean) : [],
          messages: recentMessages,
          pending: [],
          outbox: [],
        }
        const index = this.state.bindings.findIndex((b) => b.roomId === roomId && b.sessionId === sessionId)
        if (index >= 0) this.state.bindings[index] = binding
        else this.state.bindings.push(binding)
        this.#save()
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG })
      }
      if (req.method === 'POST' && pathname === '/v1/rooms/leave') {
        const body = await readBody(req)
        const roomId = String(body.roomId || '')
        const sessionId = String(body.sessionId || '')
        const binding = this.#getBinding(roomId, sessionId)
        const removed = this.#removeBinding(roomId, sessionId)
        if (removed) this.#save()
        if (binding && (body.archive === true || binding.createdForGroup === true)) {
          await this.#archiveLocalSession(sessionId)
        }
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, removed })
      }
      if (req.method === 'POST' && pathname === '/v1/group-session/create') {
        const body = await readBody(req)
        const roomName = String(body.roomName || '跨端群聊').trim().slice(0, 120) || '跨端群聊'
        const sourceSessionIds = Array.isArray(body.sourceSessionIds)
          ? body.sourceSessionIds.map((s) => String(s)).filter(Boolean).slice(0, 40)
          : []
        const preferredCwd = typeof body.preferredCwd === 'string' ? body.preferredCwd : ''
        const session = await this.#createLocalGroupSession(roomName, sourceSessionIds, preferredCwd)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, session })
      }
      if (req.method === 'POST' && pathname === '/v1/group-session/seed') {
        const body = await readBody(req)
        const sessionId = String(body.sessionId || '')
        const seedText = String(body.seedText || '')
        if (!sessionId || !seedText.trim()) throw new ServiceError(400, 'bad-seed', '缺少新群聊对话的初始化参数')
        await this.#promptLocalSeed(sessionId, seedText, body.requestId ? String(body.requestId) : undefined)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG })
      }
      if (req.method === 'POST' && pathname === '/v1/group-session/archive') {
        const body = await readBody(req)
        const sessionId = String(body.sessionId || '')
        if (!sessionId) throw new ServiceError(400, 'bad-session', '缺少对话 ID')
        const archived = await this.#archiveLocalSession(sessionId)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, archived })
      }
      if (req.method === 'POST' && pathname === '/v1/sessions/context') {
        const body = await readBody(req)
        const sessionId = String(body.sessionId || '')
        const text = String(body.text || '')
        if (!sessionId || !text.trim()) throw new ServiceError(400, 'bad-context', '缺少上下文内容')
        await this.#appendVisibleText(sessionId, text)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG })
      }
      if (req.method === 'POST' && pathname === '/v1/files/receive') {
        const body = await readBody(req, MAX_FILE_BODY_BYTES)
        const roomId = String(body.roomId || '')
        const sessionId = String(body.sessionId || '')
        const binding = this.#getBinding(roomId, sessionId)
        if (!binding) throw new ServiceError(404, 'binding-not-found', '目标对话不在该群聊中，无法接收文件')
        const result = await this.#saveIncomingFile(body)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, result })
      }
      const roomFilesMatch = /^\/v1\/rooms\/([^/]+)\/files$/.exec(pathname)
      if (req.method === 'POST' && roomFilesMatch) {
        const body = await readBody(req, MAX_FILE_BODY_BYTES)
        const group = this.#group(decodeURIComponent(roomFilesMatch[1]))
        const result = await this.#handleRoomFile(group, body)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, result })
      }
      const dissolveMatch = /^\/v1\/rooms\/([^/]+)\/dissolve$/.exec(pathname)
      if (req.method === 'POST' && dissolveMatch) {
        const groupId = decodeURIComponent(dissolveMatch[1])
        this.#group(groupId)
        const result = await this.deleteGroup(groupId)
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, result })
      }
      let match = /^\/v1\/sessions\/([^/]+)\/history$/.exec(pathname)
      if (req.method === 'GET' && match) {
        const sessionId = decodeURIComponent(match[1])
        const limit = Math.max(1, Math.min(30, Number(url.searchParams.get('limit')) || MAX_HISTORY_MESSAGES))
        return sendJson(res, 200, { ok: true, items: await this.#localHistory(sessionId, limit) })
      }
      match = /^\/v1\/rooms\/([^/]+)\/events$/.exec(pathname)
      if (req.method === 'GET' && match) {
        const group = this.#group(decodeURIComponent(match[1]))
        const memberId = url.searchParams.get('memberId') || ''
        const sessionId = url.searchParams.get('sessionId') || ''
        if (!memberId || !sessionId) throw new ServiceError(403, 'member-required', '缺少群聊成员身份')
        if (!group.members.some((m) => m.id === memberId && m.sessionId === sessionId)) {
          throw new ServiceError(410, 'member-removed', '该对话已被移出群聊')
        }
        const after = Math.max(0, Math.trunc(Number(url.searchParams.get('after')) || 0))
        const items = group.messages.filter((m) => m.seq > after).slice(0, 200)
        return sendJson(res, 200, {
          ok: true,
          room: {
            id: group.id, name: group.name, autoReply: group.autoReply !== false, seq: group.seq,
            updatedAt: group.updatedAt, members: group.members.map((m) => this.#memberSummary(m)),
          },
          items,
        })
      }
      match = /^\/v1\/rooms\/([^/]+)\/messages$/.exec(pathname)
      if (req.method === 'POST' && match) {
        const group = this.#group(decodeURIComponent(match[1]))
        const body = await readBody(req)
        const message = this.#appendRoomMessage(group, {
          memberId: body.memberId ? String(body.memberId) : '',
          sessionId: body.sessionId ? String(body.sessionId) : '',
          role: body.role,
          text: body.text,
          origin: body.origin === 'composer' ? 'composer' : 'session',
          clientMessageId: body.clientMessageId ? String(body.clientMessageId) : '',
        })
        return sendJson(res, 200, { ok: true, service: SERVICE_TAG, message })
      }
      return sendJson(res, 404, { ok: false, code: 'not-found', error: '未找到该节点接口' })
    } catch (error) {
      const status = error instanceof ServiceError ? error.status : 500
      return sendJson(res, Number.isInteger(status) && status >= 400 && status < 600 ? status : 500, {
        ok: false, code: error?.code || 'internal', error: errorMessage(error),
      })
    }
  }

  // ── Settings UI HTTP API ──────────────────────────────────────────

  #sameOrigin(req) {
    const origin = req.headers.origin
    if (!origin) return true
    try { return new URL(String(origin)).host === req.headers.host } catch { return false }
  }

  async handleUiRequest(req, res, prefix = '/api/dsh-tailnet-group') {
    try {
      if (!this.#sameOrigin(req)) return sendJson(res, 403, { ok: false, error: '跨源请求已拒绝' })
      await this.ready
      if (this.initError || !this.state) return sendJson(res, 503, { ok: false, error: this.initError || '服务尚未就绪' })
      const url = new URL(req.url || '/', 'http://localhost')
      let sub = url.pathname
      if (sub === prefix) sub = '/'
      else if (sub.startsWith(prefix + '/')) sub = sub.slice(prefix.length)
      else return sendJson(res, 404, { ok: false, error: '接口不存在' })
      const method = req.method || 'GET'
      const fileUpload = method === 'POST' && (sub === '/files/public' || sub === '/files/send')
      const body = method === 'POST' || method === 'PATCH' ? await readBody(req, fileUpload ? MAX_FILE_BODY_BYTES : undefined) : {}

      if (method === 'GET' && sub === '/state') return sendJson(res, 200, { ok: true, state: this.publicState(true) })
      if (method === 'POST' && sub === '/config') return sendJson(res, 200, { ok: true, state: await this.updateConfig(body) })
      if (method === 'POST' && sub === '/discover') return sendJson(res, 200, { ok: true, result: await this.discover() })
      if (method === 'POST' && sub === '/peers') return sendJson(res, 200, { ok: true, result: await this.addPeer(body) })
      if (method === 'GET' && sub === '/sessions') return sendJson(res, 200, { ok: true, result: await this.listSessions(url.searchParams.get('node') || 'local') })

      let match = /^\/peers\/([^/]+)\/test$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.testPeer(decodeURIComponent(match[1])) })
      match = /^\/peers\/([^/]+)$/.exec(sub)
      if (method === 'DELETE' && match) return sendJson(res, 200, { ok: true, result: await this.removePeer(decodeURIComponent(match[1])) })

      if (method === 'POST' && sub === '/files/public') return sendJson(res, 200, { ok: true, result: await this.sendPublicFile(body) })
      if (method === 'POST' && sub === '/files/send') return sendJson(res, 200, { ok: true, result: await this.sendCustomFile(body) })
      if (method === 'POST' && sub === '/groups') return sendJson(res, 200, { ok: true, result: await this.createGroup(body) })
      match = /^\/groups\/([^/]+)\/members$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.addMembers(decodeURIComponent(match[1]), body) })
      match = /^\/groups\/([^/]+)\/members\/([^/]+)$/.exec(sub)
      if (method === 'DELETE' && match) return sendJson(res, 200, { ok: true, result: await this.removeMember(decodeURIComponent(match[1]), decodeURIComponent(match[2])) })
      match = /^\/groups\/([^/]+)\/composer$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.postComposerMessage(decodeURIComponent(match[1]), body.text) })
      match = /^\/groups\/([^/]+)\/dissolve$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.dissolveRoom(decodeURIComponent(match[1])) })
      match = /^\/groups\/([^/]+)$/.exec(sub)
      if (method === 'GET' && match) return sendJson(res, 200, { ok: true, group: this.getGroupDetail(decodeURIComponent(match[1])) })
      if (method === 'PATCH' && match) return sendJson(res, 200, { ok: true, result: await this.updateGroup(decodeURIComponent(match[1]), body) })
      if (method === 'DELETE' && match) return sendJson(res, 200, { ok: true, result: await this.dissolveRoom(decodeURIComponent(match[1])) })

      if (method === 'GET' && sub === '/session-room') {
        return sendJson(res, 200, { ok: true, result: await this.sessionRooms(url.searchParams.get('sessionId') || '') })
      }
      if (method === 'POST' && sub === '/session-room/send') {
        return sendJson(res, 200, { ok: true, result: await this.sessionRoomSend(body.sessionId, body.roomId, body.text) })
      }
      return sendJson(res, 404, { ok: false, error: '接口不存在' })
    } catch (error) {
      const status = error instanceof ServiceError ? error.status : 500
      return sendJson(res, Number.isInteger(status) && status >= 400 && status < 600 ? status : 500, {
        ok: false, code: error?.code || 'internal', error: errorMessage(error),
      })
    }
  }

  // ── Agent tool ────────────────────────────────────────────────────

  async toolAction(args) {
    await this.ready
    const action = String(args?.action || '')
    try {
      if (action === 'status') return { ok: true, summary: this.#statusSummary(), data: this.publicState(false) }
      if (action === 'list_sessions') {
        const result = await this.listSessions(String(args?.nodeKey || args?.node || 'local'))
        const lines = result.items.map((s, i) => {
          const flags = [s.running ? '运行中' : '', s.cwd || ''].filter(Boolean).join(' | ')
          return `${i + 1}. ${s.title} | sessionId=${s.sessionId}${flags ? ` | ${flags}` : ''}`
        })
        const shown = lines.slice(0, 80)
        const summary = shown.length
          ? `节点 ${result.nodeKey} 上找到 ${result.items.length} 个对话：\n${shown.join('\n')}${lines.length > shown.length ? `\n…其余 ${lines.length - shown.length} 个未列出` : ''}`
          : `节点 ${result.nodeKey} 上没有可拉入的对话。`
        return { ok: true, summary, data: result }
      }
      if (action === 'list_groups') {
        const groups = this.state.groups.map((g) => this.#groupSummary(g))
        const joinedRooms = this.#joinedRoomSummaries()
        const lines = groups.map((g) => `- ${g.name} | groupId=${g.id} | ${g.memberCount} 个成员 | ${g.messageCount} 条消息`)
        const joinedLines = joinedRooms.map((r) => `- ${r.name} | roomId=${r.id} | 已加入的远端群聊 | ${r.memberCount} 个成员`)
        const summary = groups.length || joinedRooms.length
          ? `本地创建的群聊 ${groups.length} 个，加入的远端群聊 ${joinedRooms.length} 个：\n${[...lines, ...joinedLines].join('\n')}`
          : '还没有群聊。'
        return { ok: true, summary, data: { groups, joinedRooms } }
      }
      if (action === 'get_group') {
        const target = String(args?.groupId || args?.roomId || args?.groupName || '')
        let group = null
        try { group = this.getGroupDetail(target) } catch { group = null }
        if (group) {
          const recent = group.messages.slice(-12).map((m) => {
            const who = m.memberId ? `${m.memberName || '成员'}@${m.nodeName || ''}` : '群聊'
            return `【${who}·${m.role}】${truncateText(m.text, 500)}`
          })
          const summary = [
            `实时群聊「${group.name}」groupId=${group.id}，${group.members.length} 个成员、${group.messages.length} 条消息；对话留在各自设备原环境中，消息实时同步。`,
            `成员：${group.members.map((m) => `${m.title}@${m.nodeName}(memberId=${m.id})`).join('；') || '无'}`,
            recent.length ? `最近消息：\n${recent.join('\n')}` : '群里还没有消息。',
          ].join('\n')
          return { ok: true, summary, data: { group } }
        }
        const binding = this.state.bindings.find((b) => b.roomId === target || b.roomName === target)
        if (!binding) throw new ServiceError(404, 'group-not-found', '找不到这个群聊')
        const summary = `远端群聊「${binding.roomName}」roomId=${binding.roomId}，本机成员 memberId=${binding.memberId}，协调节点=${binding.coordinatorName || binding.coordinatorUrl}；${binding.connected === false ? '当前离线' : '连接正常'}。`
        return { ok: true, summary, data: { group: { id: binding.roomId, name: binding.roomName, remote: true, members: binding.members, messages: binding.messages.slice(-12) } } }
      }
      if (action === 'create_group') {
        const result = await this.createGroup({
          name: args?.name, members: args?.members, autoReply: args?.autoReply,
          createNew: args?.createNew === true, workContext: args?.workContext,
        })
        const created = result.group.members.filter((m) => m.createdForGroup).length
        const summary = [
          `已创建实时群聊「${result.group.name}」，groupId=${result.group.id}，成员对话会在各自设备原环境中运行并实时同步消息。`,
          created ? `已在 ${created} 台设备新建群聊对话并放入侧边栏，已导入所选对话历史。` : '',
          `成员：${result.group.members.map((m) => `${m.title}@${m.nodeName}(memberId=${m.id})`).join('；')}`,
          ...(result.warnings && result.warnings.length ? [`初始化警告：${result.warnings.join('；')}`] : []),
        ].filter(Boolean).join('\n')
        return { ok: true, summary, data: result }
      }
      if (action === 'add_members') {
        const result = await this.addMembers(String(args?.groupId || ''), { members: args?.members })
        const summary = [
          `已向实时群聊「${result.group.name}」加入新成员，groupId=${result.group.id}。`,
          `成员：${result.group.members.map((m) => `${m.title}@${m.nodeName}(memberId=${m.id})`).join('；')}`,
        ].join('\n')
        return { ok: true, summary, data: result }
      }
      if (action === 'send') {
        const result = await this.postComposerMessage(String(args?.groupId || ''), args?.text)
        return {
          ok: true,
          summary: '消息已发到群聊公共输入框；所有成员对话会在各自原环境中收到并回复，回复会自动汇总到群聊。',
          data: { message: result.message },
        }
      }
      if (action === 'delete_group' || action === 'dissolve_group') {
        const target = String(args?.groupId || args?.roomId || args?.groupName || args?.name || '')
        const result = await this.dissolveRoom(target)
        return {
          ok: true,
          summary: `已解散群聊 ${target}，所有成员设备已解除绑定，为群创建的对话如有则已归档到侧边栏之外。`,
          data: result,
        }
      }
      if (action === 'send_file') {
        const filePath = String(args?.filePath || '')
        if (!filePath) return { ok: false, summary: 'send_file 需要提供 filePath' }
        const stat = await fs.stat(filePath)
        if (!stat.isFile()) return { ok: false, summary: `不是普通文件：${filePath}` }
        if (stat.size > MAX_FILE_BYTES) return { ok: false, summary: `文件超过 ${this.#formatBytes(MAX_FILE_BYTES)}，请改用更小的文件` }
        const dataBase64 = (await fs.readFile(filePath)).toString('base64')
        const result = await this.sendCustomFile({
          groupId: String(args?.groupId || args?.roomId || ''),
          targetMemberId: String(args?.targetMemberId || 'others'),
          targetDir: String(args?.targetDir || ''),
          fileName: String(args?.fileName || path.basename(filePath)),
          dataBase64,
        })
        const lines = (result.results || []).map((r) => `${r.memberName || r.memberId}@${r.nodeName || ''}: ${r.ok ? r.path || '已接收' : r.error || '失败'}`)
        const anyOk = result.ok || (result.results || []).some((r) => r.ok)
        return {
          ok: anyOk,
          summary: `文件「${path.basename(filePath)}」发送${anyOk ? '完成' : '失败'}：\n${lines.join('\n') || '没有目标'}`,
          data: result,
        }
      }
      return { ok: false, summary: `未知 action：${action}` }
    } catch (error) {
      return { ok: false, summary: errorMessage(error), data: { code: error?.code || 'internal' } }
    }
  }

  #statusSummary() {
    const st = this.publicState(false)
    const groups = st.groups?.length || 0
    const peers = st.peers?.length || 0
    const listen = st.listener?.running ? `监听 ${st.listener.host}:${st.listener.port}` : `监听未启动（${st.listener?.error || '未知原因'}）`
    const peerLines = st.peers?.length
      ? `对端：\n${st.peers.map((p) => `- ${p.name} | nodeKey=${p.id} | ${p.url}`).join('\n')}`
      : '对端：无'
    const groupLines = st.groups?.length
      ? `群聊：\n${st.groups.map((g) => `- ${g.name} | groupId=${g.id} | ${g.memberCount} 个成员`).join('\n')}`
      : '群聊：无'
    return `跨端群聊节点「${st.node.name}」：${listen}，${peers} 个对端节点，${groups} 个实时群聊，${st.bindingCount} 个本机对话绑定。\n${peerLines}\n${groupLines}`
  }
}
