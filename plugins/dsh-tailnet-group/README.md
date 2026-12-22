# dsh-tailnet-group

通过 Tailscale 把多台设备上的 DSH 对话实时接入同一个共享群聊。**对话本身不搬家**：仍然运行在各自设备的原工作区、权限和工具环境里；插件只做消息与上下文的实时同步。

## 它怎么工作

- 在一台设备上创建实时群聊，选择本机或其他节点上的对话作为成员；协调节点会通知每个成员所在设备为对应会话建立绑定。
- 成员对话下方会出现「跨端群聊」坞，显示同一个群聊的实时消息，并可以直接发群聊消息。
- 在成员对话里输入的人类消息会自动同步到群聊；其他对话里的人类消息默认会进入本对话并唤醒本地代理（可在群聊设置中关闭为“仅同步”）。
- 代理每提交一段助手文字消息（包括多步任务中的进展回复）都会立即同步回群聊；即使某轮之后被中止，已经提交的文字也已经共享。其他对话的代理回复只作为上下文注入，不会反过来唤醒代理，避免循环刷屏。
- 在共享群聊的公共输入框发消息，会唤醒所有成员对话；每个成员仍在自己的原环境里处理和回复。
- 设置页 **设置 → 跨端群聊** 管理节点、口令、对端和群聊成员；智能体工具 `tailnet_group` 可查询状态、创建/管理群聊和向群聊发公共消息。

## 安装

直接从 GitHub 仓库安装（插件在仓库的 `plugins/dsh-tailnet-group` 子目录）：

```bash
dsh plugin add "github:secondbiudeqing/biudeqing#path:/plugins/dsh-tailnet-group"
```

npm 包发布后也可以使用：

```bash
dsh plugin add dsh-tailnet-group
```

在 DSH 的 **插件 → 添加插件** 选择本地插件目录也可以安装。安装或更新后重启 DSH Desktop。

每台参与协同的设备都要安装并启用本插件，在 **设置 → 跨端群聊 → 节点** 里配置相同的集群口令，然后用本机 Tailscale 地址（默认端口 `8791`）互相添加节点。两端都需要 2.0.0 版本；旧版 1.x 插件使用不同的消息模型，需要一起升级。

## 数据与网络

- 数据文件：`$DSH_HOME/tailnet-group.json`。
- 对端接口默认监听 `0.0.0.0:8791`，Bearer 集群口令鉴权；其他设备连不上时检查系统防火墙的入站 TCP 端口。
- 群聊由创建它的协调节点保存消息日志；成员节点每秒拉取新消息并立即注入/唤醒本地对话。
- 第一次从 1.x 升级时会保留一份 `tailnet-group.json.v1.bak` 备份；旧版群聊不迁移，重新创建群聊即可启用实时共享。

详细说明见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md) / [docs/DETAIL.md](docs/DETAIL.md)。

- 仓库：<https://github.com/secondbiudeqing/biudeqing/tree/main/plugins/dsh-tailnet-group>
- 许可证：MIT，见 [LICENSE](LICENSE)。
