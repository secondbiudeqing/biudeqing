/**
 * dsh-tailnet-group · Host half
 *
 * One Host service powers three callers:
 *   - the settings page through same-origin /api/dsh-tailnet-group routes;
 *   - other devices' DSH instances through the token-protected HTTP listener;
 *   - the `tailnet_group` agent tool.
 */
import { TailnetGroupService, SERVICE_TAG } from './lib/service.js'
import { stateFilePath } from './lib/store.js'

export const name = 'tailnet-group'
export const inject = ['tools', 'webServer', 'sessionController']

const UI_PREFIX = '/api/dsh-tailnet-group'
const VERSION = '1.0.0'

export function apply(ctx) {
  const service = new TailnetGroupService({
    sessionController: ctx.sessionController,
    sessionQuery: typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined,
    dataFile: stateFilePath(),
    version: VERSION,
  })

  ctx.effect(() => {
    void service.start()
    return () => service.dispose()
  }, 'dsh-tailnet-group: node service')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: UI_PREFIX,
    handler: (req, res) => service.handleUiRequest(req, res, UI_PREFIX),
  }), 'dsh-tailnet-group: settings api')

  ctx.effect(() => ctx.tools.register({
    name: 'tailnet_group',
    description:
      '跨设备 DSH 群聊（Tailscale）。查看本机节点状态与已连接节点，列出本机或远端节点上可选的 DSH 对话，' +
      '把多个设备的 DSH 对话拉入一个群聊，向群聊发消息并等待各成员回复。' +
      'nodeKey 用 "local" 表示本机，其余来自 status 的 peers[].id。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'list_sessions', 'list_groups', 'get_group', 'create_group', 'add_members', 'send'],
          description: '要执行的动作。',
        },
        nodeKey: { type: 'string', description: 'list_sessions 时的节点：local 或 peers[].id。' },
        groupId: { type: 'string', description: '群聊 ID（get_group / add_members / send）。' },
        name: { type: 'string', description: 'create_group 时的群聊名称。' },
        mode: { type: 'string', enum: ['sequential', 'parallel'], description: '群聊回复模式，默认 sequential。' },
        members: {
          type: 'array',
          description: 'create_group / add_members 时要拉入的对话。',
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
        importHistory: { type: 'boolean', description: '拉入时是否导入最近历史，默认 true。' },
        importLimit: { type: 'number', description: '每个成员导入的历史条数（1–40），默认 12。' },
        text: { type: 'string', description: 'send 时要发送到群聊的消息。' },
        wait: { type: 'boolean', description: 'send 时是否等待所有成员回复，默认 true。' },
        waitTimeoutMs: { type: 'number', description: 'send 等待超时（毫秒），默认 300000。' },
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

export { SERVICE_TAG }
