/**
 * TailnetGroupService: the single implementation used by the settings UI, the
 * tailnet peer API, and the `tailnet_group` agent tool.
 */
import crypto from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import {
  loadState,
  newId,
  newToken,
  normalizeConfig,
  nowIso,
  saveState,
  trimState,
} from './store.js'
import {
  buildGroupContext,
  buildMemberPrompt,
  extractText,
  pickFinalReply,
  truncateText,
} from './prompt.js'
import { discoverTailscale, localTailscaleIps } from './tailnet.js'

export const PROTOCOL_VERSION = 1
export const SERVICE_TAG = 'dsh-tailnet-group'
const MAX_BODY_BYTES = 1024 * 1024
const MAX_MEMBERS = 24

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

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function errorMessage(error) {
  const message = String(error?.message || error || '未知错误')
  return message.length > 500 ? `${message.slice(0, 497)}…` : message
}

function normalizePeerUrl(value) {
  let url
  try {
    url = new URL(String(value || '').trim())
  } catch {
    throw new ServiceError(400, 'bad-url', '节点地址不是合法的 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ServiceError(400, 'bad-url', '节点地址需以 http:// 或 https:// 开头')
  }
  if (url.username || url.password) {
    throw new ServiceError(400, 'bad-url', '节点地址中请勿包含用户名或口令，口令写在单独的输入框')
  }
  if (url.search || url.hash) {
    throw new ServiceError(400, 'bad-url', '节点地址请只填写协议、主机和端口')
  }
  return url.origin
}

function normalizeMode(value) {
  return value === 'parallel' ? 'parallel' : 'sequential'
}

function normalizeNodeKey(value) {
  return String(value || '').trim()
}

function validHost(value) {
  const host = String(value || '').trim()
  if (!host || host.length > 120) return false
  return /^[A-Za-z0-9._:\-\[\]]+$/.test(host)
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

export class TailnetGroupService {
  constructor(options) {
    if (!options?.sessionController) throw new Error('TailnetGroupService requires sessionController')
    this.sessionController = options.sessionController
    this.sessionQuery = options.sessionQuery ?? null
    this.dataFile = options.dataFile
    if (!this.dataFile) throw new Error('TailnetGroupService requires dataFile')
    this.version = options.version || '1.0.0'
    this.fetchImpl = options.fetchImpl || globalThis.fetch
    this.discoverImpl = options.discoverImpl || discoverTailscale
    this.logger = options.logger || console
    this.state = null
    this.listener = { server: null, running: false, error: '', host: '', port: 0 }
    this.disposed = false
    this.initError = ''
    this.lastDiscovery = null
    this.controllers = new Set()
    this.roundControllers = new Map()
    this.rounds = new Set()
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
    this.state = loaded.state
    if (loaded.fresh || loaded.repaired) this.#save()
    await this.#startListener()
  }

  #save() {
    try {
      saveState(this.dataFile, trimState(this.state))
    } catch (error) {
      this.logger?.warn?.('[dsh-tailnet-group] 保存状态失败：' + errorMessage(error))
    }
  }

  dispose() {
    this.disposed = true
    for (const controller of this.controllers) {
      try { controller.abort(new Error('plugin disposed')) } catch { /* ignore */ }
    }
    this.controllers.clear()
    this.roundControllers.clear()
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
    const server = http.createServer((req, res) => {
      void this.#handlePeerHttp(req, res)
    })
    server.requestTimeout = Math.max(300000, requestTimeoutSec * 1000 + 30000)
    server.headersTimeout = 30000
    server.keepAliveTimeout = 5000
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off('listening', onListening)
          reject(error)
        }
        const onListening = () => {
          server.off('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(listenPort, listenHost)
      })
      if (this.disposed) {
        try { server.close() } catch { /* ignore */ }
        return
      }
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
    this.listener = { server: null, running: false, error: '', host: this.state?.config?.listenHost || '', port: this.state?.config?.listenPort || 0 }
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
    const onAbort = () => {
      try { controller.abort(external?.reason ?? new Error('cancelled')) } catch { /* ignore */ }
    }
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
      cleanup: () => {
        clearTimeout(timer)
        external?.removeEventListener('abort', onAbort)
      },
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
      requestTimeoutSec: input.requestTimeoutSec !== undefined
        ? Number(input.requestTimeoutSec)
        : current.requestTimeoutSec,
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
    this.#save()
    if (restart && !this.disposed) await this.#startListener()
    else if (this.listener.server) {
      this.listener.server.requestTimeout = Math.max(300000, next.requestTimeoutSec * 1000 + 30000)
    }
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
      id: peer.id,
      name: peer.name,
      url: peer.url,
      hasCustomToken: !!peer.token,
      nodeId: peer.nodeId || '',
      lastTest: peer.lastTest || null,
    }
  }

  #groupSummary(group) {
    return {
      id: group.id,
      name: group.name,
      createdAt: group.createdAt,
      updatedAt: group.updatedAt,
      mode: group.mode,
      memberCount: group.members.length,
      members: group.members.map((m) => ({
        id: m.id,
        title: m.title,
        nodeName: m.nodeName,
        nodeKey: m.nodeKey,
        sessionId: m.sessionId,
        cwd: m.cwd,
      })),
      messageCount: group.messages.length,
      activeRound: group.activeRound
        ? {
            id: group.activeRound.id,
            status: group.activeRound.status,
            mode: group.activeRound.mode,
            startedAt: group.activeRound.startedAt,
            completedAt: group.activeRound.completedAt || '',
            cancelled: group.activeRound.cancelled === true,
            error: group.activeRound.error || '',
            responses: group.activeRound.responses.map((r) => ({
              memberId: r.memberId,
              memberName: r.memberName,
              nodeName: r.nodeName,
              status: r.status,
              error: r.error,
              messageId: r.messageId,
            })),
          }
        : null,
    }
  }

  publicState(includeSecret = true) {
    if (!this.state) {
      return {
        ready: false,
        error: this.initError || '正在初始化',
        now: nowIso(),
      }
    }
    const localIps = localTailscaleIps()
    return {
      ready: true,
      protocol: PROTOCOL_VERSION,
      version: this.version,
      now: nowIso(),
      node: {
        id: this.state.nodeId,
        name: this.state.config.name,
        hostname: os.hostname(),
        version: this.version,
      },
      listener: {
        running: this.listener.running === true,
        error: this.listener.error || '',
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
            name: this.state.config.name,
            listenHost: this.state.config.listenHost,
            listenPort: this.state.config.listenPort,
            advertiseHost: this.state.config.advertiseHost,
            requestTimeoutSec: this.state.config.requestTimeoutSec,
            tokenSet: !!this.state.config.token,
          },
      peers: this.state.peers.map((p) => this.#publicPeer(p)),
      groups: this.state.groups.map((g) => this.#groupSummary(g)),
    }
  }

  getGroupDetail(id) {
    const group = this.#group(id)
    return jsonClone(group)
  }

  // ── Peer discovery / management ───────────────────────────────────

  async discover() {
    await this.ready
    const result = await this.discoverImpl({
      port: this.state.config.listenPort,
    })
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
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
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
        if (response.status === 401 || response.status === 403) {
          throw new ServiceError(502, 'peer-auth', `节点「${peer.name}」鉴权失败：请确认两端集群口令一致`)
        }
        const detail = data?.error ? `：${truncateText(String(data.error), 200)}` : ''
        throw new ServiceError(502, 'peer-http', `节点「${peer.name}」返回 HTTP ${response.status}${detail}`)
      }
      if (!data || typeof data !== 'object') {
        throw new ServiceError(502, 'peer-protocol', `节点「${peer.name}」返回了无法识别的数据，请确认已安装本插件`)
      }
      if (data.ok !== true) {
        if (options.allowFailure) return data
        throw new ServiceError(502, 'peer-error', String(data.error || `节点「${peer.name}」返回失败`))
      }
      if (data.service && data.service !== SERVICE_TAG) {
        throw new ServiceError(502, 'peer-protocol', `节点「${peer.name}」不是跨端群聊插件服务`)
      }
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
    if (explicitToken && (explicitToken.length < 8 || explicitToken.length > 256)) {
      throw new ServiceError(400, 'bad-token', '节点口令长度需为 8–256 个字符')
    }
    const existing = this.state.peers.find((p) => p.url === url)
    const draftPeer = {
      id: existing?.id || newId('peer'),
      name: String(body.name || existing?.name || 'DSH 节点').trim().slice(0, 80) || 'DSH 节点',
      url,
      token: explicitToken,
    }
    let ping
    try {
      ping = await this.#peerFetch(draftPeer, '/v1/ping', { timeoutMs: 8000 })
    } catch (error) {
      throw new ServiceError(502, 'peer-test-failed', errorMessage(error) || '节点连通性测试失败')
    }
    const at = nowIso()
    const peer = {
      id: draftPeer.id,
      name: String(body.name || ping.name || existing?.name || 'DSH 节点').trim().slice(0, 80) || 'DSH 节点',
      url,
      token: explicitToken,
      nodeId: String(ping.nodeId || ''),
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
    if (used > 0) {
      throw new ServiceError(409, 'peer-in-use', `节点「${peer.name}」仍被 ${used} 个群聊使用，请先移除相关成员`)
    }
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
      peer.lastTest = { ok: true, at, message: '连接成功' }
      if (ping.nodeId) peer.nodeId = String(ping.nodeId)
      this.#save()
      return { online: true, message: '连接成功', peer: this.#publicPeer(peer) }
    } catch (error) {
      const message = errorMessage(error)
      peer.lastTest = { ok: false, at, message }
      this.#save()
      return { online: false, message, peer: this.#publicPeer(peer) }
    }
  }

  // ── Local DSH session bridge ──────────────────────────────────────

  async #listLocalSessions() {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    timer.unref?.()
    let result
    try {
      result = await this.sessionController.list({}, controller.signal)
    } catch (error) {
      throw new ServiceError(502, 'sessions-failed', `读取本机对话列表失败：${errorMessage(error)}`)
    } finally {
      clearTimeout(timer)
    }
    const items = Array.isArray(result?.items) ? result.items : []
    const rows = []
    for (const item of items) {
      if (!item || item.blank === true || item.origin === 'subagent') continue
      const projections = item.projections?.values || {}
      const rawTitle = typeof projections.title === 'string' ? projections.title.trim() : ''
      rows.push({
        sessionId: String(item.sessionId || ''),
        title: rawTitle || '',
        cwd: typeof item.cwd === 'string' ? item.cwd : '',
        updatedAt: Number(item.updatedAt) || 0,
        running: item.running === true,
        blank: false,
      })
    }
    const missing = rows.filter((row) => !row.title && this.sessionQuery?.readTitle).slice(0, 30)
    await Promise.all(missing.map(async (row) => {
      try {
        const snapshot = await this.sessionQuery.readTitle(row.sessionId, AbortSignal.timeout(5000))
        if (snapshot && typeof snapshot.title === 'string') row.title = snapshot.title.trim()
      } catch { /* keep fallback */ }
    }))
    return rows
      .filter((row) => row.sessionId)
      .map((row) => ({ ...row, title: row.title || '未命名对话' }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 150)
  }

  async #localHistory(sessionId, limit = 12) {
    const maxMessages = Math.max(1, Math.min(100, Math.trunc(Number(limit)) || 12))
    let result
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20000)
    timer.unref?.()
    try {
      result = await this.sessionController.events({
        address: { kind: 'session', sessionId },
        maxMessages,
      }, controller.signal)
    } catch (error) {
      throw new ServiceError(502, 'history-failed', `读取对话历史失败：${errorMessage(error)}`)
    } finally {
      clearTimeout(timer)
    }
    const records = Array.isArray(result?.records) ? result.records : []
    const out = []
    for (const record of records) {
      const event = record?.event ?? record
      if (!event || typeof event !== 'object') continue
      if (event.type === 'user/message') {
        if (event.data?.source?.kind !== 'user') continue
        const text = extractText(event.data?.content)
        if (text) out.push({ role: 'user', text, time: Number(event.time) || 0, seq: Number(event.seq) || 0 })
      } else if (event.type === 'assistant/message') {
        if (event.data?.interrupted === true) continue
        const text = extractText(event.data?.message?.content)
        if (text) out.push({ role: 'assistant', text, time: Number(event.time) || 0, seq: Number(event.seq) || 0 })
      }
    }
    return out.slice(-maxMessages)
  }

  /**
   * Prefer the assistant text committed after our exact rpcId-tagged user message.
   * Falls back to the wait() output when the recent history window cannot prove
   * which turn produced it (for example after heavy compaction).
   */
  async #replyForRequest(sessionId, requestId, waitedRecords, signal) {
    try {
      const result = await this.sessionController.events({
        address: { kind: 'session', sessionId },
        maxMessages: 100,
      }, signal)
      const events = (result?.records || []).map((record) => record?.event ?? record).filter(Boolean)
      let start = -1
      for (let i = events.length - 1; i >= 0; i--) {
        const event = events[i]
        if (event.type === 'user/message' && event.data?.source?.rpcId === requestId) {
          start = i
          break
        }
      }
      if (start < 0) return pickFinalReply(waitedRecords)
      let reply = ''
      for (let i = start + 1; i < events.length; i++) {
        const event = events[i]
        if (event.type === 'user/message' && event.data?.source?.kind === 'user') break
        if (event.type !== 'assistant/message' || event.data?.interrupted === true) continue
        const text = extractText(event.data?.message?.content)
        if (text) reply = text
      }
      return reply
    } catch {
      return pickFinalReply(waitedRecords)
    }
  }

  #remoteErrorText(error) {
    const code = typeof error?.code === 'string' ? error.code : ''
    const message = errorMessage(error)
    if (code === 'session/not-found') return '目标对话不存在，可能已被删除或移动'
    if (code === 'session/agent-busy' || code === 'session/writer-held') return '目标对话正忙或被占用，请稍后重试'
    return message
  }

  /**
   * Ask one local DSH conversation a question and wait for the assistant's
   * committed text reply. Returns a result object; does not throw for domain
   * failures (busy, timeout, no output).
   */
  async askLocalSession({ sessionId, prompt, requestId, timeoutMs, signal }) {
    if (!sessionId || typeof sessionId !== 'string') {
      return { ok: false, code: 'bad-request', error: '缺少对话 ID' }
    }
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return { ok: false, code: 'bad-request', error: '消息不能为空' }
    }
    const sc = this.sessionController
    const total = Math.max(10000, Math.min(900000, Number(timeoutMs) || 240000))
    const combined = this.#signalWithTimeout(signal, total + 5000)
    const id = String(requestId || `tn-${crypto.randomUUID()}`)
    try {
      let before
      try {
        before = await sc.state({ sessionId }, combined.signal)
      } catch (error) {
        return { ok: false, code: 'not-found', error: this.#remoteErrorText(error) }
      }
      if (!before || typeof before !== 'object') {
        return { ok: false, code: 'not-found', error: '目标对话不存在' }
      }
      if (before.running === true || (Array.isArray(before.queue) && before.queue.length > 0)) {
        return { ok: false, code: 'busy', error: '目标对话正在运行，请等它当前轮结束后再发群聊消息' }
      }
      if (Array.isArray(before.pendingInput) && before.pendingInput.length > 0) {
        return { ok: false, code: 'needs-input', error: '目标对话正在等待审批或人工回答，暂时不能自动回复' }
      }
      const cursor = Number.isInteger(before.cursor) ? before.cursor : -1
      try {
        await sc.prompt({
          requestId: id,
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: prompt }],
        }, combined.signal)
      } catch (error) {
        return { ok: false, code: 'prompt-failed', error: `发送消息到目标对话失败：${this.#remoteErrorText(error)}` }
      }

      const deadline = Date.now() + total
      let idleRounds = 0
      while (Date.now() < deadline) {
        const budget = Math.max(100, Math.min(30000, deadline - Date.now()))
        let waited
        try {
          waited = await sc.wait({
            sessionId,
            afterSeq: cursor,
            timeoutMs: budget,
            maxMessages: 100,
          }, combined.signal)
        } catch (error) {
          if (signal?.aborted) return { ok: false, code: 'cancelled', error: '请求已取消' }
          const code = typeof error?.code === 'string' ? error.code : ''
          if (code === 'session/wait-timeout') {
            if (Date.now() < deadline) continue
            return { ok: false, code: 'timeout', error: `等待目标对话回复超时（${Math.round(total / 1000)} 秒）` }
          }
          return { ok: false, code: code === 'session/not-found' ? 'not-found' : 'wait-failed', error: this.#remoteErrorText(error) }
        }
        const records = waited?.output?.records
        const reply = Array.isArray(records) && records.length
          ? await this.#replyForRequest(sessionId, id, records, combined.signal)
          : ''
        if (reply) return { ok: true, reply, requestId: id }
        if (waited?.reason === 'input-required') {
          return { ok: false, code: 'needs-input', error: '目标对话需要人工处理（审批或提问），暂时无法自动回复' }
        }
        const state = waited?.state
        if (state?.running === true) {
          idleRounds = 0
          continue
        }
        idleRounds += 1
        const progressed = state && Number.isInteger(state.cursor) && state.cursor > cursor
        if (progressed && idleRounds >= 4) {
          return { ok: false, code: 'no-output', error: '目标对话没有产生文字回复（可能被拦截、中断，或只执行了工具）' }
        }
        if (!progressed && idleRounds >= 15) {
          return { ok: false, code: 'not-started', error: '目标对话没有接收本轮消息，请确认该对话仍可用' }
        }
        await sleep(220, combined.signal)
      }
      if (combined.didTimeout()) {
        return { ok: false, code: 'timeout', error: `等待目标对话回复超时（${Math.round(total / 1000)} 秒）` }
      }
      return { ok: false, code: signal?.aborted ? 'cancelled' : 'timeout', error: signal?.aborted ? '请求已取消' : '等待目标对话回复超时' }
    } catch (error) {
      if (signal?.aborted) return { ok: false, code: 'cancelled', error: '请求已取消' }
      if (combined.didTimeout()) return { ok: false, code: 'timeout', error: `等待目标对话回复超时（${Math.round(total / 1000)} 秒）` }
      return { ok: false, code: 'internal', error: errorMessage(error) }
    } finally {
      combined.cleanup()
    }
  }

  // ── Node/session listing and history ──────────────────────────────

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

  async listSessions(nodeKey) {
    await this.ready
    const key = normalizeNodeKey(nodeKey) || 'local'
    if (key === 'local') return { items: await this.#listLocalSessions(), nodeKey: 'local' }
    const peer = this.#peer(key)
    try {
      const data = await this.#peerFetch(peer, '/v1/sessions', { timeoutMs: 20000 })
      const items = Array.isArray(data.items) ? data.items : []
      return {
        items: items.map((item) => ({
          sessionId: String(item.sessionId || ''),
          title: String(item.title || '未命名对话'),
          cwd: String(item.cwd || ''),
          updatedAt: Number(item.updatedAt) || 0,
          running: item.running === true,
        })).filter((item) => item.sessionId),
        nodeKey: peer.id,
      }
    } catch (error) {
      throw new ServiceError(error.status || 502, error.code || 'sessions-failed', errorMessage(error))
    }
  }

  async #historyForKey(nodeKey, sessionId, limit) {
    if (nodeKey === 'local') return this.#localHistory(sessionId, limit)
    const peer = this.#peer(nodeKey)
    const data = await this.#peerFetch(
      peer,
      `/v1/sessions/${encodeURIComponent(sessionId)}/history?limit=${encodeURIComponent(String(limit))}`,
      { timeoutMs: 25000 },
    )
    return Array.isArray(data.items) ? data.items : []
  }

  // ── Group management ──────────────────────────────────────────────

  #normalizeMembersInput(members) {
    if (!Array.isArray(members) || members.length === 0) {
      throw new ServiceError(400, 'no-members', '至少选择一个对话加入群聊')
    }
    if (members.length > MAX_MEMBERS) throw new ServiceError(400, 'too-many-members', `一个群聊最多 ${MAX_MEMBERS} 个成员`)
    const out = []
    const seen = new Set()
    for (const raw of members) {
      const nodeKey = normalizeNodeKey(raw?.nodeKey || raw?.node)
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
      if (!info) {
        throw new ServiceError(404, 'session-not-found', '所选对话已不存在，请刷新对话列表后重试')
      }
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

  async #importHistory(group, members, limit) {
    const warnings = []
    const outcomes = await Promise.all(members.map(async (member) => {
      try {
        const items = await this.#historyForKey(member.nodeKey, member.sessionId, limit)
        return { member, items }
      } catch (error) {
        return { member, error }
      }
    }))
    for (const outcome of outcomes) {
      const { member } = outcome
      if (outcome.error) {
        warnings.push(`未能导入「${member.title}」的历史：${errorMessage(outcome.error)}`)
        continue
      }
      for (const item of outcome.items || []) {
        if (!item || !['user', 'assistant'].includes(item.role) || !item.text) continue
        const timeNum = Number(item.time)
        const ts = Number.isFinite(timeNum) && timeNum > 0 ? new Date(timeNum).toISOString() : nowIso()
        group.messages.push({
          id: newId('msg'),
          role: item.role,
          text: truncateText(String(item.text), 2500),
          ts,
          imported: true,
          memberId: member.id,
          memberName: member.title,
          nodeName: member.nodeName,
        })
      }
    }
    if (group.messages.length > 3000) group.messages = group.messages.slice(-3000)
    return warnings
  }

  async createGroup(input) {
    await this.ready
    const body = input && typeof input === 'object' ? input : {}
    const name = String(body.name || '跨端协作群聊').trim().slice(0, 120) || '跨端协作群聊'
    const mode = normalizeMode(body.mode)
    const requested = this.#normalizeMembersInput(body.members)
    const members = await this.#resolveMembers(requested)
    const importLimit = body.importHistory === false
      ? 0
      : Math.max(0, Math.min(40, Math.trunc(Number(body.importLimit ?? 12)) || 12))
    const now = nowIso()
    const group = {
      id: newId('group'),
      name,
      createdAt: now,
      updatedAt: now,
      mode,
      members,
      messages: [],
      activeRound: null,
    }
    let warnings = []
    if (importLimit > 0) warnings = await this.#importHistory(group, members, importLimit)
    this.state.groups.push(group)
    this.#save()
    return { group: jsonClone(group), warnings }
  }

  async addMembers(groupId, input) {
    await this.ready
    const group = this.#group(groupId)
    if (group.activeRound?.status === 'running') {
      throw new ServiceError(409, 'round-running', '本轮群聊还在进行，等结束后再拉入新对话')
    }
    const body = input && typeof input === 'object' ? input : {}
    const requested = this.#normalizeMembersInput(body.members)
    const fresh = requested.filter((m) => !group.members.some((x) => x.nodeKey === m.nodeKey && x.sessionId === m.sessionId))
    if (!fresh.length) throw new ServiceError(409, 'member-exists', '所选对话已经在这个群聊里了')
    if (group.members.length + fresh.length > MAX_MEMBERS) {
      throw new ServiceError(400, 'too-many-members', `一个群聊最多 ${MAX_MEMBERS} 个成员`)
    }
    const members = await this.#resolveMembers(fresh)
    group.members.push(...members)
    const importLimit = body.importHistory === false
      ? 0
      : Math.max(0, Math.min(40, Math.trunc(Number(body.importLimit ?? 12)) || 12))
    let warnings = []
    if (importLimit > 0) warnings = await this.#importHistory(group, members, importLimit)
    group.updatedAt = nowIso()
    this.#save()
    return { group: jsonClone(group), warnings }
  }

  async removeMember(groupId, memberId) {
    await this.ready
    const group = this.#group(groupId)
    if (group.activeRound?.status === 'running') {
      throw new ServiceError(409, 'round-running', '本轮群聊还在进行，等结束后再移除成员')
    }
    const before = group.members.length
    group.members = group.members.filter((m) => m.id !== memberId)
    if (group.members.length === before) throw new ServiceError(404, 'member-not-found', '找不到该群成员')
    group.updatedAt = nowIso()
    this.#save()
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
    if (body.mode !== undefined) group.mode = normalizeMode(body.mode)
    group.updatedAt = nowIso()
    this.#save()
    return { group: jsonClone(group) }
  }

  async deleteGroup(groupId) {
    await this.ready
    const group = this.#group(groupId)
    if (group.activeRound?.status === 'running') {
      throw new ServiceError(409, 'round-running', '本轮群聊还在进行，等结束后再删除群聊')
    }
    this.state.groups = this.state.groups.filter((g) => g.id !== groupId)
    this.#save()
    return { removed: groupId }
  }

  // ── Sending a round ───────────────────────────────────────────────

  async sendGroupMessage(groupId, text) {
    await this.ready
    const group = this.#group(groupId)
    const messageText = String(text ?? '').trim()
    if (!messageText) throw new ServiceError(400, 'empty-message', '消息不能为空')
    if (messageText.length > 20000) throw new ServiceError(400, 'message-too-long', '消息不要超过 20000 个字符')
    if (group.activeRound?.status === 'running') {
      throw new ServiceError(409, 'round-running', '上一轮还在进行，等所有成员回复完再发送')
    }
    if (!group.members.length) throw new ServiceError(409, 'no-members', '群聊里还没有成员，请先拉入对话')
    const now = nowIso()
    const roundId = newId('round')
    const userMessageId = newId('msg')
    group.messages.push({
      id: userMessageId,
      role: 'user',
      text: messageText,
      ts: now,
      roundId,
    })
    group.activeRound = {
      id: roundId,
      userMessageId,
      status: 'running',
      mode: group.mode,
      cancelled: false,
      startedAt: now,
      completedAt: '',
      error: '',
      responses: group.members.map((m) => ({
        memberId: m.id,
        memberName: m.title,
        nodeName: m.nodeName,
        status: 'pending',
        error: '',
        messageId: '',
        startedAt: '',
        completedAt: '',
      })),
    }
    group.updatedAt = now
    this.#save()
    const task = this.#runRound(group, roundId, messageText)
    this.rounds.add(task)
    task.catch((error) => {
      this.logger?.warn?.('[dsh-tailnet-group] 群聊轮次异常：' + errorMessage(error))
    }).finally(() => this.rounds.delete(task))
    return { groupId, roundId }
  }

  async #runRound(group, roundId, userText) {
    const active = () => {
      const current = this.state.groups.find((g) => g.id === group.id)
      return current && current.activeRound?.id === roundId ? current : null
    }
    const askOne = async (index) => {
      const current = active()
      if (!current || current.activeRound.cancelled) return
      const round = current.activeRound
      const response = round.responses[index]
      const member = current.members.find((m) => m.id === response.memberId)
      if (!member) {
        response.status = 'error'
        response.error = '该成员已被移除'
        response.completedAt = nowIso()
        this.#save()
        return
      }
      response.status = 'running'
      response.startedAt = nowIso()
      current.updatedAt = nowIso()
      this.#save()
      const context = buildGroupContext(current.messages, { skipRoundId: roundId })
      const prompt = buildMemberPrompt({ group: current, member, userText, context })
      const requestId = `tailnet-group-${roundId}-${member.id}-${crypto.randomBytes(3).toString('hex')}`
      const timeoutMs = this.state.config.requestTimeoutSec * 1000
      const controller = new AbortController()
      this.controllers.add(controller)
      let bucket = this.roundControllers.get(roundId)
      if (!bucket) {
        bucket = new Set()
        this.roundControllers.set(roundId, bucket)
      }
      bucket.add(controller)
      let result
      try {
        result = await this.#askMember(member, prompt, requestId, timeoutMs, controller.signal)
      } catch (error) {
        result = { ok: false, code: 'internal', error: errorMessage(error) }
      } finally {
        this.controllers.delete(controller)
        bucket.delete(controller)
        if (!bucket.size && this.roundControllers.get(roundId) === bucket) this.roundControllers.delete(roundId)
      }
      const live = active()
      if (!live) return
      const liveRound = live.activeRound
      if (liveRound.cancelled) return
      const liveResponse = liveRound.responses[index]
      liveResponse.completedAt = nowIso()
      if (result.ok) {
        const messageId = newId('msg')
        live.messages.push({
          id: messageId,
          role: 'assistant',
          text: truncateText(String(result.reply), 40000),
          ts: nowIso(),
          roundId,
          memberId: member.id,
          memberName: member.title,
          nodeName: member.nodeName,
        })
        liveResponse.status = 'done'
        liveResponse.messageId = messageId
      } else {
        liveResponse.status = 'error'
        liveResponse.error = truncateText(result.error || '回复失败', 1000)
      }
      live.updatedAt = nowIso()
      this.#save()
    }

    try {
      const round = group.activeRound
      if (round.mode === 'parallel') {
        await Promise.all(round.responses.map((_, index) => askOne(index)))
      } else {
        for (let i = 0; i < round.responses.length; i++) await askOne(i)
      }
    } catch (error) {
      this.logger?.warn?.('[dsh-tailnet-group] 群聊轮次异常：' + errorMessage(error))
    }
    const live = active()
    if (!live) return
    const round = live.activeRound
    for (const response of round.responses) {
      if (response.status === 'pending' || response.status === 'running') {
        response.status = 'error'
        response.error = round.cancelled ? '本轮已停止' : (response.error || '本轮已结束，但该成员没有返回结果')
        response.completedAt = nowIso()
      }
    }
    if (round.cancelled) {
      round.status = 'error'
      round.error = round.error || '本轮已被用户停止'
      round.completedAt = round.completedAt || nowIso()
      live.updatedAt = nowIso()
      this.#save()
      return
    }
    const anyDone = round.responses.some((r) => r.status === 'done')
    round.status = anyDone ? 'done' : 'error'
    if (!anyDone) round.error = '本轮没有成员成功回复'
    round.completedAt = nowIso()
    live.updatedAt = nowIso()
    this.#save()
  }

  async cancelRound(groupId) {
    await this.ready
    const group = this.#group(groupId)
    const round = group.activeRound
    if (!round || round.status !== 'running') {
      throw new ServiceError(409, 'no-running-round', '当前没有正在进行的轮次')
    }
    const now = nowIso()
    round.cancelled = true
    round.status = 'error'
    round.error = '本轮已被用户停止'
    round.completedAt = now
    for (const response of round.responses) {
      if (response.status === 'pending' || response.status === 'running') {
        response.status = 'error'
        response.error = '本轮已停止'
        response.completedAt = now
      }
    }
    const bucket = this.roundControllers.get(round.id)
    if (bucket) {
      for (const controller of bucket) {
        try { controller.abort(new Error('round cancelled')) } catch { /* ignore */ }
      }
      this.roundControllers.delete(round.id)
    }
    group.updatedAt = now
    this.#save()
    return { group: this.#groupSummary(group) }
  }

  async #askMember(member, prompt, requestId, timeoutMs, signal) {
    if (member.nodeKey === 'local') {
      return this.askLocalSession({
        sessionId: member.sessionId,
        prompt,
        requestId,
        timeoutMs,
        signal,
      })
    }
    const peer = this.state.peers.find((p) => p.id === member.nodeKey)
    if (!peer) {
      return { ok: false, code: 'node-missing', error: '该成员所在节点已被移除，请重新添加节点或在群聊中移除该成员' }
    }
    try {
      const data = await this.#peerFetch(
        peer,
        `/v1/sessions/${encodeURIComponent(member.sessionId)}/ask`,
        {
          method: 'POST',
          body: { requestId, prompt, timeoutMs },
          timeoutMs: timeoutMs + 15000,
          signal,
          allowFailure: true,
        },
      )
      if (data.ok === true) {
        const reply = String(data.reply || '').trim()
        if (reply) return { ok: true, reply }
        return { ok: false, code: 'no-output', error: '对端对话返回了空回复' }
      }
      return { ok: false, code: String(data.code || 'peer-failed'), error: String(data.error || '对端对话没有返回结果') }
    } catch (error) {
      return { ok: false, code: error.code || 'peer-failed', error: errorMessage(error) }
    }
  }

  async waitForGroupIdle(groupId, timeoutMs = 300000) {
    await this.ready
    const deadline = Date.now() + Math.max(1000, Math.min(900000, timeoutMs))
    while (Date.now() < deadline) {
      const group = this.#group(groupId)
      if (group.activeRound?.status !== 'running') {
        return { group: this.#groupSummary(group), detail: jsonClone(group) }
      }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 500)
        timer.unref?.()
      })
    }
    const group = this.#group(groupId)
    return { group: this.#groupSummary(group), detail: jsonClone(group), timedOut: group.activeRound?.status === 'running' }
  }

  // ── Peer HTTP protocol ────────────────────────────────────────────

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
          ok: true,
          service: SERVICE_TAG,
          protocol: PROTOCOL_VERSION,
          version: this.version,
          nodeId: this.state.nodeId,
          name: this.state.config.name,
          tailnetIps: localTailscaleIps(),
        })
      }
      if (req.method === 'GET' && pathname === '/v1/sessions') {
        return sendJson(res, 200, {
          ok: true,
          service: SERVICE_TAG,
          nodeId: this.state.nodeId,
          name: this.state.config.name,
          items: await this.#listLocalSessions(),
        })
      }
      let match = /^\/v1\/sessions\/([^/]+)\/history$/.exec(pathname)
      if (req.method === 'GET' && match) {
        const sessionId = decodeURIComponent(match[1])
        const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 12))
        return sendJson(res, 200, {
          ok: true,
          items: await this.#localHistory(sessionId, limit),
        })
      }
      match = /^\/v1\/sessions\/([^/]+)\/ask$/.exec(pathname)
      if (req.method === 'POST' && match) {
        const body = await readBody(req)
        const sessionId = decodeURIComponent(match[1])
        const timeoutMs = Math.max(10000, Math.min(900000, Number(body.timeoutMs) || this.state.config.requestTimeoutSec * 1000))
        const result = await this.askLocalSession({
          sessionId,
          prompt: typeof body.prompt === 'string' ? body.prompt : '',
          requestId: typeof body.requestId === 'string' ? body.requestId : `peer-${crypto.randomUUID()}`,
          timeoutMs,
        })
        return sendJson(res, 200, result)
      }
      return sendJson(res, 404, { ok: false, error: '未找到该节点接口' })
    } catch (error) {
      const status = error instanceof ServiceError ? error.status : 500
      return sendJson(res, Number.isInteger(status) && status >= 400 && status < 600 ? status : 500, {
        ok: false,
        code: error?.code || 'internal',
        error: errorMessage(error),
      })
    }
  }

  // ── Settings UI HTTP API ──────────────────────────────────────────

  #sameOrigin(req) {
    const origin = req.headers.origin
    if (!origin) return true
    try {
      return new URL(String(origin)).host === req.headers.host
    } catch {
      return false
    }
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
      const body = method === 'POST' || method === 'PATCH' ? await readBody(req) : {}

      if (method === 'GET' && sub === '/state') return sendJson(res, 200, { ok: true, state: this.publicState() })
      if (method === 'POST' && sub === '/config') return sendJson(res, 200, { ok: true, state: await this.updateConfig(body) })
      if (method === 'POST' && sub === '/discover') return sendJson(res, 200, { ok: true, result: await this.discover() })
      if (method === 'POST' && sub === '/peers') return sendJson(res, 200, { ok: true, result: await this.addPeer(body) })
      if (method === 'GET' && sub === '/sessions') return sendJson(res, 200, { ok: true, result: await this.listSessions(url.searchParams.get('node') || 'local') })

      let match = /^\/peers\/([^/]+)\/test$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.testPeer(decodeURIComponent(match[1])) })
      match = /^\/peers\/([^/]+)$/.exec(sub)
      if (method === 'DELETE' && match) return sendJson(res, 200, { ok: true, result: await this.removePeer(decodeURIComponent(match[1])) })

      if (method === 'POST' && sub === '/groups') return sendJson(res, 200, { ok: true, result: await this.createGroup(body) })
      match = /^\/groups\/([^/]+)\/members$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.addMembers(decodeURIComponent(match[1]), body) })
      match = /^\/groups\/([^/]+)\/members\/([^/]+)$/.exec(sub)
      if (method === 'DELETE' && match) return sendJson(res, 200, { ok: true, result: await this.removeMember(decodeURIComponent(match[1]), decodeURIComponent(match[2])) })
      match = /^\/groups\/([^/]+)\/send$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.sendGroupMessage(decodeURIComponent(match[1]), body.text) })
      match = /^\/groups\/([^/]+)\/cancel$/.exec(sub)
      if (method === 'POST' && match) return sendJson(res, 200, { ok: true, result: await this.cancelRound(decodeURIComponent(match[1])) })
      match = /^\/groups\/([^/]+)$/.exec(sub)
      if (method === 'GET' && match) return sendJson(res, 200, { ok: true, group: this.getGroupDetail(decodeURIComponent(match[1])) })
      if (method === 'PATCH' && match) return sendJson(res, 200, { ok: true, result: await this.updateGroup(decodeURIComponent(match[1]), body) })
      if (method === 'DELETE' && match) return sendJson(res, 200, { ok: true, result: await this.deleteGroup(decodeURIComponent(match[1])) })

      return sendJson(res, 404, { ok: false, error: '接口不存在' })
    } catch (error) {
      const status = error instanceof ServiceError ? error.status : 500
      return sendJson(res, Number.isInteger(status) && status >= 400 && status < 600 ? status : 500, {
        ok: false,
        code: error?.code || 'internal',
        error: errorMessage(error),
      })
    }
  }

  // ── Agent tool ────────────────────────────────────────────────────

  async toolAction(args) {
    await this.ready
    const action = String(args?.action || '')
    try {
      if (action === 'status') {
        return { ok: true, summary: this.#statusSummary(), data: this.publicState(false) }
      }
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
        const summary = groups.length
          ? `共有 ${groups.length} 个群聊：\n${groups.map((g) => `- ${g.name} | groupId=${g.id} | ${g.memberCount} 个成员 | ${g.messageCount} 条消息${g.activeRound?.status === 'running' ? ' | 进行中' : ''}`).join('\n')}`
          : '还没有群聊。'
        return { ok: true, summary, data: { groups } }
      }
      if (action === 'get_group') {
        const group = this.getGroupDetail(String(args?.groupId || ''))
        const recent = group.messages.slice(-8).map((m) => {
          const who = m.role === 'user' ? '用户' : `${m.memberName || '成员'}@${m.nodeName || ''}`
          return `【${who}${m.imported ? '·历史' : ''}】${truncateText(m.text, 700)}`
        })
        const summary = [
          `群聊「${group.name}」groupId=${group.id}，${group.members.length} 个成员、${group.messages.length} 条消息。`,
          `成员：${group.members.map((m) => `${m.title}@${m.nodeName}(memberId=${m.id})`).join('；') || '无'}`,
          group.activeRound ? `最近一轮：${group.activeRound.status}` : '',
          recent.length ? `最近消息：\n${recent.join('\n')}` : '',
        ].filter(Boolean).join('\n')
        return { ok: true, summary, data: { group } }
      }
      if (action === 'create_group') {
        const result = await this.createGroup({
          name: args?.name,
          mode: args?.mode,
          members: args?.members,
          importHistory: args?.importHistory,
          importLimit: args?.importLimit,
        })
        const summary = [
          `已创建群聊「${result.group.name}」，groupId=${result.group.id}，拉入 ${result.group.members.length} 个对话。`,
          `成员：${result.group.members.map((m) => `${m.title}@${m.nodeName}(memberId=${m.id})`).join('；')}`,
          ...(result.warnings.length ? [`导入警告：${result.warnings.join('；')}`] : []),
        ].join('\n')
        return { ok: true, summary, data: result }
      }
      if (action === 'add_members') {
        const result = await this.addMembers(String(args?.groupId || ''), {
          members: args?.members,
          importHistory: args?.importHistory,
          importLimit: args?.importLimit,
        })
        const summary = [
          `已向群聊「${result.group.name}」加入新成员，groupId=${result.group.id}。`,
          `成员：${result.group.members.map((m) => `${m.title}@${m.nodeName}(memberId=${m.id})`).join('；')}`,
          ...(result.warnings.length ? [`导入警告：${result.warnings.join('；')}`] : []),
        ].join('\n')
        return { ok: true, summary, data: result }
      }
      if (action === 'send') {
        const started = await this.sendGroupMessage(String(args?.groupId || ''), args?.text)
        if (args?.wait === false) {
          return { ok: true, summary: `已发送，roundId=${started.roundId}，本轮正在等待成员回复。`, data: started }
        }
        const waited = await this.waitForGroupIdle(started.groupId, Math.max(30000, Number(args?.waitTimeoutMs) || 300000))
        const round = waited.detail.activeRound
        const done = round?.responses?.filter((r) => r.status === 'done').length || 0
        const failed = round?.responses?.filter((r) => r.status === 'error').length || 0
        const timedOut = waited.timedOut ? '（等待超时，仍在进行）' : ''
        const replies = waited.detail.messages
          .filter((m) => m.role === 'assistant' && m.roundId === started.roundId)
          .map((m) => `【${m.memberName || '成员'}@${m.nodeName || ''}】\n${truncateText(m.text, 1400)}`)
        const failures = (round?.responses || [])
          .filter((r) => r.status === 'error')
          .map((r) => `- ${r.memberName}：${r.error || '失败'}`)
        const summary = [
          `本轮结束：${done} 个成员回复成功，${failed} 个失败${timedOut}。roundId=${started.roundId}`,
          ...replies,
          ...(failures.length ? [`失败成员：\n${failures.join('\n')}`] : []),
        ].join('\n\n')
        return { ok: true, summary, data: waited }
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
    return `跨端群聊节点「${st.node.name}」：${listen}，${peers} 个对端节点，${groups} 个群聊。\n${peerLines}\n${groupLines}`
  }
}
