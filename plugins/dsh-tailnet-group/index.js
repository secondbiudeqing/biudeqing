/**
 * dsh-tailnet-group v2 · Host half
 *
 * The plugin is a live shared-room layer for conversations that stay inside
 * their own device's original DSH environment. It observes local session
 * messages, mirrors them to the room coordinator, polls remote room messages,
 * and feeds them back into the local session (human messages may wake the
 * local agent; assistant progress is injected as context only).
 */
import { TailnetGroupService } from './lib/service.js'
import { stateFilePath } from './lib/store.js'

export const name = 'tailnet-group'
export const inject = ['tools', 'webServer', 'sessionController']

const UI_PREFIX = '/api/dsh-tailnet-group'
const VERSION = '2.2.2'

export function apply(ctx) {
  const service = new TailnetGroupService({
    sessionController: ctx.sessionController,
    agents: typeof ctx.get === 'function' ? ctx.get('agents') : undefined,
    sessions: typeof ctx.get === 'function' ? ctx.get('sessions') : undefined,
    workspaceRegistry: typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined,
    workspaceController: typeof ctx.get === 'function' ? ctx.get('workspaceController') : undefined,
    workspaceChanges: typeof ctx.get === 'function' ? ctx.get('workspaceChanges') : undefined,
    attachments: typeof ctx.get === 'function' ? ctx.get('attachments') : undefined,
    sessionQuery: typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined,
    dataFile: stateFilePath(),
    version: VERSION,
  })

  ctx.effect(() => {
    void service.start()
    return () => service.dispose()
  }, 'dsh-tailnet-group: node service')

  ctx.on('session/event', (session, event) => {
    service.onSessionEvent(session, event)
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: UI_PREFIX,
    handler: (req, res) => service.handleUiRequest(req, res, UI_PREFIX),
  }), 'dsh-tailnet-group: settings api')

  ctx.effect(() => ctx.tools.register({
    name: 'tailnet_group',
    description:
      '跨端实时群聊（Tailscale）。每个 DSH 对话留在自己设备的原工作区、权限与工具环境中；把多个对话加入同一个实时群聊后，' +
      '各对话的用户消息和最终回复会自动实时同步到群聊，其他对话的人类消息可以唤醒本对话的代理继续处理，代理回复只作为上下文同步。' +
      '可查看节点和可拉入的对话，创建/管理实时群聊，或向群聊公共输入框发送一条会唤醒所有成员的消息。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'list_sessions', 'list_groups', 'get_group', 'create_group', 'add_members', 'send', 'send_file', 'delete_group', 'dissolve_group'],
          description: '要执行的动作。',
        },
        nodeKey: { type: 'string', description: 'list_sessions 时的节点：local 或 peers[].id。' },
        groupId: { type: 'string', description: '群聊 ID 或名称（get_group / add_members / send / send_file / delete_group / dissolve_group）。' },
        name: { type: 'string', description: 'create_group 时的群聊名称。' },
        autoReply: { type: 'boolean', description: 'create_group 时是否让其他成员的人类消息自动唤醒本对话代理，默认 true。' },
        createNew: { type: 'boolean', description: 'create_group 时是否为每台涉及的设备新建一个侧边栏群聊对话；默认 false（直接绑定所选对话）。' },
        workContext: { type: 'string', description: 'createNew=true 时写入新群聊对话的工作上下文，可包含目标、约束和需要对接的工程信息。' },
        members: {
          type: 'array',
          description: 'create_group / add_members 时要加入实时群聊的对话。',
          items: {
            type: 'object',
            properties: {
              nodeKey: { type: 'string' },
              sessionId: { type: 'string' },
            },
            required: ['nodeKey', 'sessionId'],
            additionalProperties: false,
          },
        },
        text: { type: 'string', description: 'send 时发送到群聊公共输入框的消息；会唤醒所有成员对话。' },
        filePath: { type: 'string', description: 'send_file 时本机文件路径。' },
        targetMemberId: { type: 'string', description: 'send_file 时的接收成员 memberId；all 表示所有成员，others（默认）表示除发送方外的成员。' },
        targetDir: { type: 'string', description: 'send_file 时远端目标目录；可填绝对路径或相对当前群聊工作区的路径，留空使用群默认目录。' },
        fileName: { type: 'string', description: 'send_file 时可选的接收文件名；默认沿用原文件名。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          summary: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
        },
        required: ['ok', 'summary'],
        additionalProperties: true,
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.summary ?? '') }],
    },
    async execute(args) {
      return service.toolAction(args)
    },
  }), 'dsh-tailnet-group: agent tool')
}
