/** Persistent state for the Tailnet group-chat bundle. No Harness imports: this file is unit-testable. */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const STATE_VERSION = 1
export const MAX_GROUP_MESSAGES = 3000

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
      ? {
          ok: raw.lastTest.ok === true,
          at: str(raw.lastTest.at, '', 60),
          message: str(raw.lastTest.message, '', 400),
        }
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
  }
}

function normalizeMessage(raw) {
  if (!raw || typeof raw !== 'object') return null
  const role = ['user', 'assistant', 'system'].includes(raw.role) ? raw.role : null
  const text = typeof raw.text === 'string' ? raw.text : ''
  if (!role || !text) return null
  return {
    id: str(raw.id, newId('msg'), 80),
    role,
    text: text.slice(0, 40000),
    ts: str(raw.ts, nowIso(), 60),
    ...(raw.imported === true ? { imported: true } : {}),
    ...(raw.roundId ? { roundId: str(raw.roundId, '', 80) } : {}),
    ...(raw.memberId ? { memberId: str(raw.memberId, '', 80) } : {}),
    ...(raw.memberName ? { memberName: str(raw.memberName, '', 200) } : {}),
    ...(raw.nodeName ? { nodeName: str(raw.nodeName, '', 80) } : {}),
    ...(raw.round === true ? { round: true } : {}),
  }
}

function normalizeRound(raw) {
  if (!raw || typeof raw !== 'object') return null
  const status = ['running', 'done', 'error'].includes(raw.status) ? raw.status : 'done'
  const responses = Array.isArray(raw.responses)
    ? raw.responses.map((r) => ({
        memberId: str(r?.memberId, '', 80),
        memberName: str(r?.memberName, '', 200),
        nodeName: str(r?.nodeName, '', 80),
        status: ['pending', 'running', 'done', 'error'].includes(r?.status) ? r.status : 'pending',
        error: str(r?.error, '', 1000),
        messageId: str(r?.messageId, '', 80),
        startedAt: str(r?.startedAt, '', 60),
        completedAt: str(r?.completedAt, '', 60),
      }))
    : []
  return {
    id: str(raw.id, newId('round'), 80),
    userMessageId: str(raw.userMessageId, '', 80),
    status,
    mode: raw.mode === 'parallel' ? 'parallel' : 'sequential',
    cancelled: raw.cancelled === true,
    startedAt: str(raw.startedAt, nowIso(), 60),
    completedAt: str(raw.completedAt, '', 60),
    error: str(raw.error, '', 1000),
    responses,
  }
}

function normalizeGroup(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = str(raw.id, newId('group'), 80)
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map(normalizeMessage).filter(Boolean).slice(-MAX_GROUP_MESSAGES)
    : []
  return {
    id,
    name: str(raw.name, '跨端协作群聊', 120),
    createdAt: str(raw.createdAt, nowIso(), 60),
    updatedAt: str(raw.updatedAt, nowIso(), 60),
    mode: raw.mode === 'parallel' ? 'parallel' : 'sequential',
    members: Array.isArray(raw.members) ? raw.members.map(normalizeMember).filter(Boolean).slice(0, 24) : [],
    messages,
    activeRound: normalizeRound(raw.activeRound),
  }
}

/** Build a validated in-memory state. A round left running by a previous process is marked interrupted. */
export function normalizeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const state = {
    version: STATE_VERSION,
    nodeId: str(source.nodeId, crypto.randomUUID(), 100),
    createdAt: str(source.createdAt, nowIso(), 60),
    config: normalizeConfig(source.config),
    peers: Array.isArray(source.peers) ? source.peers.map(normalizePeer).filter(Boolean) : [],
    groups: Array.isArray(source.groups) ? source.groups.map(normalizeGroup).filter(Boolean) : [],
  }
  let repaired = false
  for (const group of state.groups) {
    const round = group.activeRound
    if (!round || round.status !== 'running') continue
    repaired = true
    round.status = 'error'
    round.error = '宿主进程已重启，本轮群聊中断。可重新发送。'
    round.completedAt = nowIso()
    for (const response of round.responses) {
      if (response.status === 'pending' || response.status === 'running') {
        response.status = 'error'
        response.error = '宿主进程已重启，本轮已中断'
        response.completedAt = round.completedAt
      }
    }
  }
  return { state, repaired }
}

export function loadState(file) {
  let parsed = null
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    parsed = null
  }
  const { state, repaired } = normalizeState(parsed)
  return { state, repaired, fresh: parsed === null }
}

export function trimState(state) {
  for (const group of state.groups) {
    if (group.messages.length > MAX_GROUP_MESSAGES) {
      group.messages = group.messages.slice(-MAX_GROUP_MESSAGES)
    }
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
  } catch (error) {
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
