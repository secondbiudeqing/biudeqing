/** Persistent state for the Tailnet group-chat bundle (v2 live-room model). */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const STATE_VERSION = 2
export const MAX_ROOM_MESSAGES = 5000
export const MAX_CACHE_MESSAGES = 120
export const MAX_GROUP_MEMBERS = 24

export function nowIso() {
  return new Date().toISOString()
}

export function newId(prefix = 'id') {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
}

export function newToken() {
  return crypto.randomBytes(24).toString('hex')
}

export function defaultConfig() {
  return {
    name: (os.hostname() || 'DSH 节点').slice(0, 80),
    listenHost: '0.0.0.0',
    listenPort: 8791,
    advertiseHost: '',
    token: newToken(),
    requestTimeoutSec: 240,
  }
}

function str(value, fallback = '', max = 500) {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : fallback
}

export function normalizeConfig(raw) {
  const base = defaultConfig()
  const c = raw && typeof raw === 'object' ? raw : {}
  const port = Number(c.listenPort)
  return {
    name: str(c.name, base.name, 80),
    listenHost: str(c.listenHost, '0.0.0.0', 120),
    listenPort: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 8791,
    advertiseHost: str(c.advertiseHost, '', 200),
    token: str(c.token, base.token, 256),
    requestTimeoutSec: Number.isFinite(Number(c.requestTimeoutSec))
      ? Math.max(30, Math.min(900, Math.trunc(Number(c.requestTimeoutSec))))
      : 240,
  }
}

function normalizePeer(raw) {
  if (!raw || typeof raw !== 'object') return null
  const url = str(raw.url, '', 400)
  if (!url) return null
  return {
    id: str(raw.id, newId('peer'), 80),
    name: str(raw.name, 'DSH 节点', 80),
    url: url.replace(/\/+$/, ''),
    token: str(raw.token, '', 256),
    nodeId: str(raw.nodeId, '', 100),
    lastTest: raw.lastTest && typeof raw.lastTest === 'object'
      ? { ok: raw.lastTest.ok === true, at: str(raw.lastTest.at, '', 60), message: str(raw.lastTest.message, '', 400) }
      : null,
  }
}

function normalizeMember(raw) {
  if (!raw || typeof raw !== 'object') return null
  const sessionId = str(raw.sessionId, '', 200)
  const nodeKey = str(raw.nodeKey, '', 100)
  if (!sessionId || !nodeKey) return null
  return {
    id: str(raw.id, newId('member'), 80),
    nodeKey,
    nodeId: str(raw.nodeId, '', 100),
    nodeName: str(raw.nodeName, nodeKey === 'local' ? '本机' : '远端节点', 80),
    sessionId,
    title: str(raw.title, '未命名对话', 200),
    cwd: str(raw.cwd, '', 500),
    joinedAt: str(raw.joinedAt, nowIso(), 60),
    createdForGroup: raw.createdForGroup === true,
  }
}

export function normalizeMessage(raw, fallbackSeq = 0) {
  if (!raw || typeof raw !== 'object') return null
  const role = ['user', 'assistant', 'system'].includes(raw.role) ? raw.role : null
  const text = typeof raw.text === 'string' ? raw.text : ''
  if (!role || !text) return null
  const seq = Number.isInteger(raw.seq) && raw.seq >= 0 ? raw.seq : fallbackSeq
  return {
    id: str(raw.id, newId('msg'), 80),
    seq,
    role,
    text: text.slice(0, 40000),
    ts: str(raw.ts, nowIso(), 60),
    memberId: str(raw.memberId, '', 80),
    memberName: str(raw.memberName, '', 200),
    nodeName: str(raw.nodeName, '', 80),
    origin: str(raw.origin, 'session', 40),
    ...(raw.clientMessageId ? { clientMessageId: str(raw.clientMessageId, '', 150) } : {}),
  }
}

export function normalizeMemberSummary(raw) {
  if (!raw || typeof raw !== 'object') return null
  const sessionId = str(raw.sessionId, '', 200)
  const memberId = str(raw.id || raw.memberId, '', 80)
  if (!sessionId || !memberId) return null
  return {
    id: memberId,
    sessionId,
    title: str(raw.title, '未命名对话', 200),
    nodeName: str(raw.nodeName, '', 80),
    nodeId: str(raw.nodeId, '', 100),
    nodeKey: str(raw.nodeKey, '', 100),
    createdForGroup: raw.createdForGroup === true,
  }
}

function normalizeGroup(raw) {
  if (!raw || typeof raw !== 'object') return null
  const messages = []
  const rawMessages = Array.isArray(raw.messages) ? raw.messages : []
  for (let i = 0; i < rawMessages.length; i++) {
    const message = normalizeMessage(rawMessages[i], i + 1)
    if (message) messages.push(message)
  }
  for (let i = 0; i < messages.length; i++) if (!Number.isInteger(messages[i].seq) || messages[i].seq <= 0) messages[i].seq = i + 1
  messages.sort((a, b) => a.seq - b.seq)
  const maxSeq = messages.reduce((m, x) => Math.max(m, x.seq), 0)
  const seq = Number.isInteger(raw.seq) && raw.seq >= maxSeq ? raw.seq : maxSeq
  return {
    id: str(raw.id, newId('group'), 80),
    name: str(raw.name, '跨端群聊', 120),
    createdAt: str(raw.createdAt, nowIso(), 60),
    updatedAt: str(raw.updatedAt, nowIso(), 60),
    autoReply: raw.autoReply !== false,
    fileTargetDir: str(raw.fileTargetDir, '', 1000),
    seq,
    members: Array.isArray(raw.members) ? raw.members.map(normalizeMember).filter(Boolean).slice(0, MAX_GROUP_MEMBERS) : [],
    messages: messages.slice(-MAX_ROOM_MESSAGES),
  }
}

function normalizeOutboxItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const role = ['user', 'assistant', 'system'].includes(raw.role) ? raw.role : null
  const text = typeof raw.text === 'string' ? raw.text : ''
  if (!role || !text.trim()) return null
  return {
    id: str(raw.id, newId('out'), 80),
    role,
    text: text.slice(0, 40000),
    clientMessageId: str(raw.clientMessageId, '', 160),
    createdAt: str(raw.createdAt, nowIso(), 60),
    attempts: Number.isInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0,
    nextAttemptAt: Number.isFinite(Number(raw.nextAttemptAt)) ? Number(raw.nextAttemptAt) : 0,
  }
}

function normalizeBinding(raw) {
  if (!raw || typeof raw !== 'object') return null
  const roomId = str(raw.roomId, '', 90)
  const sessionId = str(raw.sessionId, '', 200)
  const coordinatorUrl = str(raw.coordinatorUrl, '', 400).replace(/\/+$/, '')
  if (!roomId || !sessionId || !coordinatorUrl) return null
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map((m, i) => normalizeMessage(m, i + 1)).filter(Boolean).slice(-MAX_CACHE_MESSAGES)
    : []
  const pending = Array.isArray(raw.pending)
    ? raw.pending.map(normalizeMessage).filter(Boolean).slice(-MAX_CACHE_MESSAGES)
    : []
  const outbox = Array.isArray(raw.outbox)
    ? raw.outbox.map(normalizeOutboxItem).filter(Boolean).slice(-200)
    : []
  return {
    roomId,
    roomName: str(raw.roomName, '跨端群聊', 120),
    coordinatorUrl,
    coordinatorToken: str(raw.coordinatorToken, '', 256),
    coordinatorNodeId: str(raw.coordinatorNodeId, '', 100),
    coordinatorName: str(raw.coordinatorName, '节点', 80),
    local: raw.local === true,
    createdForGroup: raw.createdForGroup === true,
    memberId: str(raw.memberId, '', 80),
    nodeId: str(raw.nodeId, '', 100),
    sessionId,
    autoReply: raw.autoReply !== false,
    lastSeq: Number.isInteger(raw.lastSeq) && raw.lastSeq >= 0 ? raw.lastSeq : 0,
    totalMessages: Number.isInteger(raw.totalMessages) && raw.totalMessages >= 0 ? raw.totalMessages : messages.length,
    joinedAt: str(raw.joinedAt, nowIso(), 60),
    lastPollAt: str(raw.lastPollAt, '', 60),
    lastError: str(raw.lastError, '', 500),
    connected: raw.connected !== false,
    members: Array.isArray(raw.members) ? raw.members.map(normalizeMemberSummary).filter(Boolean) : [],
    messages,
    pending,
    outbox,
  }
}

export function normalizeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const groups = Array.isArray(source.groups) ? source.groups.map(normalizeGroup).filter(Boolean) : []
  const bindings = Array.isArray(source.bindings) ? source.bindings.map(normalizeBinding).filter(Boolean) : []
  return {
    version: STATE_VERSION,
    nodeId: str(source.nodeId, crypto.randomUUID(), 100),
    createdAt: str(source.createdAt, nowIso(), 60),
    config: normalizeConfig(source.config),
    peers: Array.isArray(source.peers) ? source.peers.map(normalizePeer).filter(Boolean) : [],
    groups,
    bindings,
  }
}

export function loadState(file) {
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { state: normalizeState(null), fresh: true, migrated: false }
    return { state: normalizeState(null), fresh: false, migrated: false, error: `读取状态文件失败：${String(error?.message || error)}` }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    try { fs.copyFileSync(file, `${file}.corrupt.bak`) } catch { /* best effort */ }
    return { state: normalizeState(null), fresh: false, migrated: false, error: `状态文件不是合法 JSON，已备份为 .corrupt.bak，未覆盖原文件：${String(error?.message || error)}` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    try { fs.copyFileSync(file, `${file}.corrupt.bak`) } catch { /* best effort */ }
    return { state: normalizeState(null), fresh: false, migrated: false, error: '状态文件格式无效，已备份为 .corrupt.bak，未覆盖原文件' }
  }
  const legacy = parsed.version !== STATE_VERSION
  if (legacy) {
    // v1 stored prompt-broadcast groups without live bindings. Keep a backup,
    // preserve node settings/peers, and let the user create live rooms afresh.
    try { fs.copyFileSync(file, `${file}.v1.bak`) } catch { /* best effort */ }
    parsed.groups = []
    parsed.bindings = []
  }
  const state = normalizeState(parsed)
  return { state, fresh: false, migrated: legacy }
}

export function trimState(state) {
  for (const group of state.groups) {
    if (group.messages.length > MAX_ROOM_MESSAGES) group.messages = group.messages.slice(-MAX_ROOM_MESSAGES)
  }
  for (const binding of state.bindings) {
    if (binding.messages.length > MAX_CACHE_MESSAGES) binding.messages = binding.messages.slice(-MAX_CACHE_MESSAGES)
    if (binding.pending.length > MAX_CACHE_MESSAGES) binding.pending = binding.pending.slice(-MAX_CACHE_MESSAGES)
    if (binding.outbox.length > 200) binding.outbox = binding.outbox.slice(-200)
  }
  return state
}

export function saveState(file, state) {
  trimState(state)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body = JSON.stringify(state, null, 2)
  const tmp = `${file}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, body, { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(tmp, file)
  } catch {
    try { fs.rmSync(tmp, { force: true }) } catch { /* best effort */ }
    fs.writeFileSync(file, body, { encoding: 'utf8', mode: 0o600 })
  }
  try { fs.chmodSync(file, 0o600) } catch { /* Windows */ }
}

export function stateFilePath(envHome = process.env.DSH_HOME) {
  if (process.env.DSH_TAILNET_GROUP_FILE) return path.resolve(process.env.DSH_TAILNET_GROUP_FILE)
  const home = envHome || path.join(os.homedir(), '.dsh')
  return path.join(home, 'tailnet-group.json')
}
