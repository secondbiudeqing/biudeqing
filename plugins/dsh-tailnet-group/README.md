# dsh-tailnet-group

通过 Tailscale 把多台设备上的 DSH 对话拉进同一个群聊。

- 设置页位置：**设置 → 跨端群聊**（配置本机节点、连接其他设备、勾选对话建群、在群聊里发言）。
- 智能体工具：`tailnet_group`（`status` / `list_sessions` / `list_groups` / `get_group` / `create_group` / `add_members` / `send`）。
- 数据文件：`$DSH_HOME/tailnet-group.json`。
- 对端监听：默认 `0.0.0.0:8791`，Bearer 集群口令鉴权。

## 安装

市场索引刷新后，在另一台 DSH 里打开 **插件 → 发现**，搜索 `dsh-tailnet-group` 或 `tailnet`，一键安装。

从 npm 安装：

```bash
dsh plugin add dsh-tailnet-group
```

从本仓库目录离线安装：在 DSH 的 **插件 → 添加插件** 选择 `plugins/dsh-tailnet-group` 目录，或在具备 `plugin_manager` 的会话中把这一个目录作为本地 bundle 安装。

每台参与协同的设备都要安装并启用本插件，并在 **设置 → 跨端群聊 → 节点** 里配置相同的集群口令；再用本机 Tailscale 地址（默认端口 `8791`）互相添加节点。若对方不在线或连接超时，检查对方插件监听状态和系统防火墙的入站 TCP 端口。

## 文档

详细功能、配置步骤和边界见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md) / [docs/DETAIL.md](docs/DETAIL.md)。

- 仓库：<https://github.com/secondbiudeqing/biudeqing/tree/main/plugins/dsh-tailnet-group>
- 许可证：MIT，见 [LICENSE](LICENSE)。
