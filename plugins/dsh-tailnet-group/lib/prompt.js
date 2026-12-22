/** Pure prompt/context builders for a group round. */

export const DEFAULT_CONTEXT_MESSAGES = 14
export const DEFAULT_CONTEXT_CHARS = 7000

export function truncateText(value, max) {
  const text = typeof value === 'string' ? value : String(value ?? '')
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1))}…`
}

/** Extract plain text from Harness content blocks or a plain string. */
export function extractText(content) {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text.trim())
    }
  }
  return parts.join('\n').trim()
}

/** `sessionController.wait()` returns assistant messages newest-first. */
export function pickFinalReply(records) {
  if (!Array.isArray(records)) return ''
  for (const record of records) {
    const event = record?.event ?? record
    if (!event || event.type !== 'assistant/message') continue
    if (event.data?.interrupted === true) continue
    const text = extractText(event.data?.message?.content)
    if (text) return text
  }
  return ''
}

/**
 * Build the compact shared transcript shown to one member.
 * `messages` is the group's message array; `skipRoundId` removes the current
 * user prompt (it is delivered separately as the round topic).
 */
export function buildGroupContext(messages, options = {}) {
  const maxMessages = Math.max(1, Math.min(40, Number(options.maxMessages) || DEFAULT_CONTEXT_MESSAGES))
  const maxChars = Math.max(500, Math.min(30000, Number(options.maxChars) || DEFAULT_CONTEXT_CHARS))
  const skipRoundId = typeof options.skipRoundId === 'string' ? options.skipRoundId : ''
  const selected = []
  for (let i = (Array.isArray(messages) ? messages.length : 0) - 1; i >= 0 && selected.length < maxMessages; i--) {
    const message = messages[i]
    if (!message || !message.text) continue
    if (skipRoundId && message.roundId === skipRoundId && message.role === 'user') continue
    if (message.role === 'system') continue
    selected.push(message)
  }
  selected.reverse()
  const lines = selected.map((message) => {
    let label = '群友'
    if (message.role === 'user') label = '用户'
    else if (message.memberName) label = `${message.memberName}${message.nodeName ? `@${message.nodeName}` : ''}`
    else if (message.nodeName) label = `成员@${message.nodeName}`
    if (message.imported) label += '·历史'
    return `【${label}】${truncateText(message.text.replace(/\s+/g, ' ').trim(), 1100)}`
  })
  let context = lines.join('\n')
  if (context.length > maxChars) context = `…${context.slice(context.length - maxChars + 1)}`
  return context
}

export function buildMemberPrompt({ group, member, userText, context }) {
  const intro = [
    `【跨端 DSH 群聊 · ${group.name}】`,
    `你是群成员「${member.title}」（设备：${member.nodeName}）。你正在通过 Tailscale 与其他设备上的 DSH 对话协同推进同一个工程任务。`,
  ].join('\n')
  const parts = [intro]
  if (context && context.trim()) {
    parts.push(`最近的群聊记录（来自多个成员，仅供理解上下文）：\n${context.trim()}`)
  }
  parts.push(`本轮用户消息：\n${String(userText).trim()}`)
  parts.push(
    '请直接给出你作为这个成员的回复：结合你所在对话的上下文，说明你的判断、进展、产出或下一步建议。' +
    '不要复述群聊格式说明。若当前对话缺少必要信息，请明确列出需要哪位成员补充什么。',
  )
  return parts.join('\n\n')
}
