// dsh-tailnet-group · browser half
// Settings page (settings.section) for node configuration, peer discovery,
// picking conversations from local/remote DSH nodes, and running group chats.
window.__ModuleLoader__.load({
  id: "dsh-tailnet-group",
  factory(require) {
    const React = require("react")
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback } = React
    const API = "/api/dsh-tailnet-group"
    const NAMESPACE = "dsh-tailnet-group"

    const zh = {
      "nav": "跨端群聊",
      "title": "跨端群聊",
      "subtitle": "通过 Tailscale 把多台设备上的 DSH 对话拉进同一个群聊，让它们围绕同一件事协同推进。",
      "tab.nodes": "节点",
      "tab.pull": "拉入对话",
      "tab.groups": "群聊",
      "refresh": "刷新",
      "loading": "正在读取节点状态…",
      "loadFailed": "读取失败",
      "retry": "重试",
      "common.save": "保存",
      "common.saving": "保存中…",
      "common.cancel": "取消",
      "common.delete": "删除",
      "common.remove": "移除",
      "common.confirmDelete": "确认删除",
      "common.add": "添加",
      "common.test": "测试",
      "common.testing": "测试中…",
      "common.copy": "复制",
      "common.copied": "已复制",
      "common.copyFailed": "复制失败，请手动选择复制",
      "common.saved": "已保存",
      "common.adding": "添加中…",
      "common.dismiss": "关闭通知",
      "err.network": "连接本机 DSH 服务失败",
      "err.timeout": "请求超时，请稍后重试",
      "node.section": "本机节点",
      "node.settings": "节点设置",
      "node.desc": "每台装了本插件的设备都是一个节点。把本机的 Tailscale 地址和集群口令填到其他设备的节点列表里，就能互相拉取对话。",
      "node.name": "节点名称",
      "node.listenHost": "监听地址",
      "node.listenPort": "监听端口",
      "node.advertise": "对外通告地址（可选）",
      "node.token": "集群口令",
      "node.timeout": "等待成员回复超时（秒）",
      "node.tokenShow": "显示",
      "node.tokenHide": "隐藏",
      "node.tokenNew": "重新生成",
      "node.tokenHint": "其他设备添加本机时填写这个口令；两端必须一致。修改后要同步更新对端。",
      "node.save": "保存并应用",
      "node.listenOn": "监听中",
      "node.listenOff": "未监听",
      "node.addr": "本机访问地址",
      "node.copyAddr": "复制地址",
      "node.listenWarn": "监听启动失败",
      "node.hostHint": "0.0.0.0 表示所有网卡；配合 Tailscale ACL 只放行自己的设备。",
      "node.advertiseHint": "留空自动取本机 Tailscale IP / 主机名；只填 IP 或 MagicDNS 名，不带 http://。",
      "node.firewallHint": "其他设备连不上时，检查系统防火墙是否放行了本机 DSH 的入站 TCP 端口（首次监听可能弹窗，请允许）。",
      "node.unsaved": "有未保存的修改",
      "node.unsavedLeave": "节点设置还有未保存的修改，离开后会丢弃。确定离开吗？",
      "node.timeoutHint": "每个成员一次回复最多等这么久（30–900 秒）。",
      "peer.section": "已连接节点",
      "peer.desc": "添加对方设备的 Tailscale 地址（通常是 http://100.x.y.z:8791），连接成功后才能看到它的对话。",
      "peer.empty": "还没有添加其他设备。",
      "peer.name": "显示名称（可选）",
      "peer.url": "节点地址",
      "peer.token": "独立口令（可选）",
      "peer.tokenHint": "留空则使用本机集群口令；只有对方口令不同时才填写。",
      "peer.add": "添加节点",
      "peer.online": "连接正常",
      "peer.offline": "连接失败",
      "peer.untested": "未测试",
      "peer.customToken": "独立口令",
      "peer.inheritToken": "使用本机口令",
      "peer.discover": "从 Tailscale 发现",
      "peer.discovering": "正在发现…",
      "peer.discovered": "发现候选节点",
      "peer.noCandidate": "没有发现其他在线设备。",
      "peer.discoverFailed": "无法调用 tailscale status，可手动填写节点地址。",
      "peer.cliHint": "需要本机 tailscale 命令行可访问；即使失败，也可以手动添加 Tailscale IP。",
      "peer.testedOk": "连接成功",
      "peer.urlPlaceholder": "http://100.x.y.z:8791",
      "peer.namePlaceholder": "例如：客厅台式机",
      "peer.tokenPlaceholder": "留空使用本机集群口令",
      "pull.title": "把对话拉入群聊",
      "pull.desc": "选择节点和对话，组一个新的群聊；也可以在已有群聊里继续添加成员。",
      "pull.addTo": "添加到群聊",
      "pull.node": "对话所在节点",
      "pull.reload": "刷新列表",
      "pull.searchPlaceholder": "搜索对话标题或工作目录",
      "pull.loading": "正在读取对话列表…",
      "pull.empty": "这个节点上没有可拉入的对话。",
      "pull.loadFailed": "读取对话失败",
      "pull.running": "运行中",
      "pull.selectedCount": "已选 {n} 个对话",
      "pull.clear": "清空选择",
      "pull.groupName": "群聊名称",
      "pull.groupNameDefault": "跨端协作群聊",
      "pull.mode": "回复方式",
      "pull.modeSeq": "顺序发言（后一位能看到前一位本轮回复）",
      "pull.modePar": "并行发言（同时提问，互不可见本轮回复）",
      "pull.import": "拉入时导入最近历史",
      "pull.importHint": "仅导入到群聊时间线作为共同上下文；之后每轮由成员各自按自己的对话历史回答。",
      "pull.importLimit": "每个对话导入条数",
      "pull.create": "拉入并创建群聊",
      "pull.creating": "正在创建…",
      "pull.join": "加入群聊",
      "pull.joining": "正在加入…",
      "pull.needSelect": "先勾选至少一个对话。",
      "pull.needName": "请填写群聊名称。",
      "pull.selected": "已选对话",
      "pull.noSession": "无标题对话",
      "pull.importFailed": "部分历史未导入",
      "pull.noPeersHint": "还没有连接其他设备。先到「节点」添加对方的 Tailscale 地址，才能把它的对话拉进来。",
      "pull.goNodes": "去添加节点",
      "pull.noMatch": "没有标题或目录匹配搜索词的对话。",
      "group.title": "群聊",
      "group.desc": "每轮会向所有成员对话发送同一条消息，并把各自回复汇总到这里；选择顺序发言时，后一位能看到前一位本轮的回答。",
      "group.listTitle": "我的群聊",
      "group.emptyTitle": "还没有群聊",
      "group.emptyDesc": "先去「拉入对话」勾选几个本机或远端 DSH 对话，就能组成一个群聊。",
      "group.createFirst": "去拉入对话",
      "group.selectHint": "从左侧选择一个群聊。",
      "group.members": "成员",
      "group.addMember": "添加对话",
      "group.mode": "回复方式",
      "group.rename": "改名",
      "group.renamePlaceholder": "群聊名称",
      "group.delete": "删除群聊",
      "group.deleteHint": "只删除群聊时间线，不会删除成员的原始 DSH 对话。",
      "group.runningNow": "进行中",
      "group.roundRunning": "本轮进行中",
      "group.roundSeq": "顺序发言",
      "group.roundPar": "并行发言",
      "group.roundDone": "本轮完成",
      "group.roundError": "本轮结束，但没有成员成功回复",
      "group.roundStopped": "本轮已停止，部分成员可能未回复",
      "group.memberPending": "等待发言",
      "group.memberRunning": "正在思考…",
      "group.memberDone": "已回复",
      "group.memberError": "失败",
      "group.failedTitle": "本轮有成员未回复",
      "group.emptyChat": "群里还没有消息。发一条消息，让各端 DSH 对话一起开工。",
      "group.imported": "导入的历史",
      "group.you": "你",
      "group.member": "成员",
      "group.sessionUser": "用户",
      "group.sessionAssistant": "助手",
      "group.inputPlaceholder": "输入群聊消息，例如：各自汇报当前进展，并确认下一步由谁推进什么…",
      "group.send": "发送",
      "group.sending": "发送中…",
      "group.inputHint": "Ctrl / ⌘ + Enter 发送；每轮同时只允许一条群消息。",
      "group.removeMember": "移出群聊（不删除原对话）",
      "group.memberCount": "{n} 个成员",
      "group.msgCount": "{n} 条消息",
      "group.pending": "上一轮还在进行，等所有成员回复完再发送。",
      "group.noMembers": "群聊里还没有成员。",
      "group.sendFailed": "发送失败",
      "group.historyNote": "导入的历史仅作为群聊上下文展示；成员之间不会自动读取彼此的原始对话。",
      "group.newGroup": "新建群聊",
      "group.cancelRound": "停止本轮",
      "group.confirmCancel": "确认停止",
      "group.cancelHint": "停止只结束本端的汇总和等待；已经发给各成员的提问不会被撤回。",
      "group.cancelDone": "本轮已停止",
      "localNodeName": "本机",
    }

    const en = {
      "nav": "Tailnet group chat",
      "title": "Tailnet group chat",
      "subtitle": "Pull DSH conversations from several devices into one group chat over Tailscale so they can work on the same task together.",
      "tab.nodes": "Nodes",
      "tab.pull": "Add conversations",
      "tab.groups": "Groups",
      "refresh": "Refresh",
      "loading": "Reading node state…",
      "loadFailed": "Failed to load",
      "retry": "Retry",
      "common.save": "Save",
      "common.saving": "Saving…",
      "common.cancel": "Cancel",
      "common.delete": "Delete",
      "common.remove": "Remove",
      "common.confirmDelete": "Confirm delete",
      "common.add": "Add",
      "common.test": "Test",
      "common.testing": "Testing…",
      "common.copy": "Copy",
      "common.copied": "Copied",
      "common.copyFailed": "Copy failed; select and copy manually",
      "common.saved": "Saved",
      "common.adding": "Adding…",
      "common.dismiss": "Dismiss",
      "err.network": "Could not reach the local DSH service",
      "err.timeout": "Request timed out; try again",
      "node.section": "This node",
      "node.settings": "Node settings",
      "node.desc": "Every device with this plugin is a node. Put this node's Tailscale address and cluster token on the other devices to list each other's conversations.",
      "node.name": "Node name",
      "node.listenHost": "Listen address",
      "node.listenPort": "Listen port",
      "node.advertise": "Advertised host (optional)",
      "node.token": "Cluster token",
      "node.timeout": "Member reply timeout (seconds)",
      "node.tokenShow": "Show",
      "node.tokenHide": "Hide",
      "node.tokenNew": "Regenerate",
      "node.tokenHint": "Other devices enter this token when adding this node. Both sides must match; update peers after changing it.",
      "node.save": "Save and apply",
      "node.listenOn": "Listening",
      "node.listenOff": "Not listening",
      "node.addr": "Local addresses",
      "node.copyAddr": "Copy address",
      "node.listenWarn": "Listener failed to start",
      "node.hostHint": "0.0.0.0 listens on all interfaces; restrict it to your devices with Tailscale ACLs.",
      "node.advertiseHint": "Leave empty to use the local Tailscale IP / host name. Enter only an IP or MagicDNS name, without http://.",
      "node.firewallHint": "If another device cannot connect, make sure the system firewall admits inbound TCP to DSH on this port (Windows may ask on first listen).",
      "node.unsaved": "Unsaved changes",
      "node.unsavedLeave": "Node settings have unsaved changes that will be lost. Leave anyway?",
      "node.timeoutHint": "Maximum wait per member reply (30–900 seconds).",
      "peer.section": "Connected nodes",
      "peer.desc": "Add the other device's Tailscale address (usually http://100.x.y.z:8791). Only reachable nodes can list conversations.",
      "peer.empty": "No other devices added yet.",
      "peer.name": "Display name (optional)",
      "peer.url": "Node address",
      "peer.token": "Custom token (optional)",
      "peer.tokenHint": "Leave empty to use this node's cluster token; fill it only when the peer uses a different token.",
      "peer.add": "Add node",
      "peer.online": "Online",
      "peer.offline": "Connection failed",
      "peer.untested": "Not tested",
      "peer.customToken": "Custom token",
      "peer.inheritToken": "Uses local token",
      "peer.discover": "Discover from Tailscale",
      "peer.discovering": "Discovering…",
      "peer.discovered": "Candidate nodes",
      "peer.noCandidate": "No other online devices found.",
      "peer.discoverFailed": "Could not run tailscale status; enter the node address manually.",
      "peer.cliHint": "Requires the local tailscale CLI. Manual Tailscale IPs work even when discovery fails.",
      "peer.testedOk": "Connection succeeded",
      "peer.urlPlaceholder": "http://100.x.y.z:8791",
      "peer.namePlaceholder": "e.g. Studio desktop",
      "peer.tokenPlaceholder": "Leave empty to use local token",
      "pull.title": "Add conversations to a group",
      "pull.desc": "Pick a node and its conversations to create a group, or add more members to an existing group.",
      "pull.addTo": "Add to group",
      "pull.node": "Conversation node",
      "pull.reload": "Reload list",
      "pull.searchPlaceholder": "Search conversation title or working directory",
      "pull.loading": "Loading conversations…",
      "pull.empty": "This node has no conversations to add.",
      "pull.loadFailed": "Could not load conversations",
      "pull.running": "Running",
      "pull.selectedCount": "{n} conversation(s) selected",
      "pull.clear": "Clear selection",
      "pull.groupName": "Group name",
      "pull.groupNameDefault": "Cross-device group",
      "pull.mode": "Reply mode",
      "pull.modeSeq": "Sequential (each member sees earlier replies in this round)",
      "pull.modePar": "Parallel (asked together; no same-round replies visible)",
      "pull.import": "Import recent history on add",
      "pull.importHint": "Imported entries are only shared context on the group timeline; each member keeps answering from its own conversation history.",
      "pull.importLimit": "Entries per conversation",
      "pull.create": "Add and create group",
      "pull.creating": "Creating…",
      "pull.join": "Add to group",
      "pull.joining": "Adding…",
      "pull.needSelect": "Select at least one conversation first.",
      "pull.needName": "Enter a group name.",
      "pull.selected": "Selected conversations",
      "pull.noSession": "Untitled conversation",
      "pull.importFailed": "Some history was not imported",
      "pull.noPeersHint": "No other devices are connected yet. Add their Tailscale address under Nodes before pulling their conversations in.",
      "pull.goNodes": "Go to Nodes",
      "pull.noMatch": "No conversation title or directory matches the search.",
      "group.title": "Groups",
      "group.desc": "Each round sends the same message to every member conversation and collects their replies here. In sequential mode each member sees earlier replies from the same round.",
      "group.listTitle": "My groups",
      "group.emptyTitle": "No groups yet",
      "group.emptyDesc": "Open “Add conversations”, select local or remote DSH conversations, and create a group.",
      "group.createFirst": "Add conversations",
      "group.selectHint": "Select a group on the left.",
      "group.members": "Members",
      "group.addMember": "Add conversations",
      "group.mode": "Reply mode",
      "group.rename": "Rename",
      "group.renamePlaceholder": "Group name",
      "group.delete": "Delete group",
      "group.deleteHint": "Deletes only the group timeline; member DSH conversations stay untouched.",
      "group.runningNow": "Running",
      "group.roundRunning": "Round in progress",
      "group.roundSeq": "Sequential",
      "group.roundPar": "Parallel",
      "group.roundDone": "Round complete",
      "group.roundError": "Round ended without any successful reply",
      "group.roundStopped": "Round stopped; some members may not have replied",
      "group.memberPending": "Waiting",
      "group.memberRunning": "Thinking…",
      "group.memberDone": "Replied",
      "group.memberError": "Failed",
      "group.failedTitle": "Some members did not reply",
      "group.emptyChat": "No messages yet. Send one to get every DSH conversation working together.",
      "group.imported": "Imported history",
      "group.you": "You",
      "group.member": "Member",
      "group.sessionUser": "User",
      "group.sessionAssistant": "Assistant",
      "group.inputPlaceholder": "Write a group message, e.g. report current progress and agree on who does what next…",
      "group.send": "Send",
      "group.sending": "Sending…",
      "group.inputHint": "Ctrl / ⌘ + Enter sends. Only one round may run at a time.",
      "group.removeMember": "Remove from group (conversation is kept)",
      "group.memberCount": "{n} member(s)",
      "group.msgCount": "{n} message(s)",
      "group.pending": "The previous round is still running; wait for all members before sending.",
      "group.noMembers": "This group has no members.",
      "group.sendFailed": "Send failed",
      "group.historyNote": "Imported history is displayed as shared context only; members do not automatically read each other's raw conversations.",
      "group.newGroup": "New group",
      "group.cancelRound": "Stop round",
      "group.confirmCancel": "Confirm stop",
      "group.cancelHint": "Stopping ends collection on this device; questions already sent to members are not retracted.",
      "group.cancelDone": "Round stopped",
      "localNodeName": "Local",
    }

    // ── Helpers ──────────────────────────────────────────────────────
    function formatValue(text, params) {
      let out = String(text)
      if (params && typeof params === "object") {
        for (const key of Object.keys(params)) out = out.replace(new RegExp("\\{" + key + "\\}", "g"), String(params[key]))
      }
      return out
    }

    function makeTranslate(props) {
      return (key, params) => {
        try {
          if (typeof props?.t === "function") {
            const value = props.t(key, params)
            if (typeof value === "string" && value !== key) return formatValue(value, params)
          }
        } catch { /* fall through */ }
        return formatValue(zh[key] ?? en[key] ?? key, params)
      }
    }

    let activeTr = (key) => zh[key] ?? en[key] ?? key

    async function apiRequest(path, options) {
      const opts = options || {}
      const init = { method: opts.method || "GET", credentials: "same-origin", headers: { "X-DSH-Tailnet-Group": "1", Accept: "application/json" } }
      if (opts.body !== undefined) {
        init.headers["Content-Type"] = "application/json"
        init.body = JSON.stringify(opts.body)
      }
      const controller = new AbortController()
      const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || 60000)
      let timedOut = false
      const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
      init.signal = controller.signal
      let response
      try {
        response = await fetch(API + path, init)
      } catch {
        throw new Error(timedOut ? activeTr("err.timeout") : activeTr("err.network"))
      } finally {
        clearTimeout(timer)
      }
      let data = null
      try { data = await response.json() } catch { data = null }
      if (!response.ok || !data || data.ok === false) {
        throw new Error(String(data?.error || `HTTP ${response.status}`))
      }
      return data
    }

    function randomToken() {
      const bytes = new Uint8Array(24)
      const c = globalThis.crypto
      if (c && typeof c.getRandomValues === "function") c.getRandomValues(bytes)
      else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
    }

    function fmtClock(value) {
      const d = new Date(value)
      if (Number.isNaN(d.getTime())) return ""
      const now = new Date()
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
      const hh = String(d.getHours()).padStart(2, "0")
      const mm = String(d.getMinutes()).padStart(2, "0")
      return sameDay ? `${hh}:${mm}` : `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`
    }

    function fmtUpdated(ms) {
      if (!ms) return ""
      return fmtClock(ms)
    }

    const C = {
      text: "var(--dsw-alias-label-primary)",
      sub: "var(--dsw-alias-label-secondary)",
      border: "var(--dsw-alias-border-l1)",
      borderStrong: "var(--dsw-alias-border-l2)",
      base: "var(--dsw-alias-bg-base)",
      layer1: "var(--dsw-alias-bg-layer-1)",
      layer2: "var(--dsw-alias-bg-layer-2)",
      brand: "var(--dsw-alias-brand-primary)",
      success: "var(--dsw-alias-state-success-primary)",
      warn: "var(--dsw-alias-state-warn-primary)",
      danger: "var(--dsw-alias-state-error-primary)",
      idle: "var(--dsw-alias-state-idle-primary)",
    }

    const S = {
      page: { display: "flex", flexDirection: "column", gap: "14px", width: "100%", maxWidth: "1080px", minWidth: 0, paddingBottom: "28px", color: C.text, boxSizing: "border-box" },
      header: { display: "flex", alignItems: "flex-start", gap: "12px", flexWrap: "wrap" },
      h1: { margin: 0, fontSize: "19px", lineHeight: "26px", fontWeight: 650 },
      h2: { margin: 0, fontSize: "14px", lineHeight: "20px", fontWeight: 650 },
      h3: { margin: 0, fontSize: "13px", lineHeight: "20px", fontWeight: 600 },
      p: { margin: 0, fontSize: "13px", lineHeight: "20px", color: C.sub },
      hint: { fontSize: "12px", lineHeight: "18px", color: C.sub },
      label: { fontSize: "12px", lineHeight: "18px", color: C.sub },
      card: { border: `1px solid ${C.border}`, borderRadius: "12px", background: C.layer1, padding: "14px", display: "flex", flexDirection: "column", gap: "10px", minWidth: 0 },
      subCard: { border: `1px solid ${C.border}`, borderRadius: "10px", background: C.layer2, padding: "10px 12px", display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 },
      row: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0 },
      wrap: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", minWidth: 0 },
      col: { display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 },
      grow: { flex: 1, minWidth: 0 },
      spacer: { flex: 1 },
      input: { width: "100%", boxSizing: "border-box", padding: "6px 10px", borderRadius: "8px", border: `1px solid ${C.borderStrong}`, background: C.base, color: C.text, font: "inherit", fontSize: "13px", lineHeight: "20px", outline: "none" },
      select: { width: "100%", boxSizing: "border-box", padding: "6px 10px", borderRadius: "8px", border: `1px solid ${C.borderStrong}`, background: C.base, color: C.text, font: "inherit", fontSize: "13px", lineHeight: "20px" },
      textarea: { width: "100%", boxSizing: "border-box", padding: "8px 10px", borderRadius: "10px", border: `1px solid ${C.borderStrong}`, background: C.base, color: C.text, font: "inherit", fontSize: "13px", lineHeight: "20px", resize: "vertical", minHeight: "72px", outline: "none" },
      code: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "12px", lineHeight: "18px", background: C.layer2, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "3px 6px", wordBreak: "break-all" },
      btn: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "4px", padding: "5px 12px", borderRadius: "8px", border: `1px solid ${C.borderStrong}`, background: "transparent", color: C.text, font: "inherit", fontSize: "13px", lineHeight: "20px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 },
      btnSmall: { padding: "3px 8px", fontSize: "12px", lineHeight: "18px", borderRadius: "7px" },
      btnPrimary: { background: C.brand, borderColor: "transparent", color: "#fff" },
      btnDanger: { color: C.danger },
      btnDisabled: { opacity: 0.5, cursor: "default" },
      tab: { padding: "6px 12px", borderRadius: "8px", border: "1px solid transparent", background: "transparent", color: C.sub, font: "inherit", fontSize: "13px", lineHeight: "20px", cursor: "pointer" },
      tabActive: { background: C.layer2, borderColor: C.border, color: C.text, fontWeight: 600 },
      field: { display: "flex", flexDirection: "column", gap: "4px", minWidth: 0, flex: "1 1 200px" },
      grid2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" },
      sessionList: { border: `1px solid ${C.border}`, borderRadius: "10px", background: C.base, maxHeight: "360px", overflowY: "auto", display: "flex", flexDirection: "column" },
      sessionRow: { display: "flex", alignItems: "flex-start", gap: "10px", padding: "9px 12px", borderBottom: `1px solid ${C.border}`, cursor: "pointer", minWidth: 0 },
      chatBox: { border: `1px solid ${C.border}`, borderRadius: "10px", background: C.base, padding: "12px", minHeight: "260px", maxHeight: "48vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px" },
      msgBubble: { display: "flex", flexDirection: "column", gap: "4px", padding: "8px 11px", borderRadius: "10px", border: `1px solid ${C.border}`, maxWidth: "92%", minWidth: 0, boxSizing: "border-box" },
      msgUser: { alignSelf: "flex-end", background: C.layer2, borderColor: C.borderStrong },
      msgAssistant: { alignSelf: "flex-start", background: C.layer1 },
      msgImported: { opacity: 0.82, borderStyle: "dashed", fontSize: "12px", background: "transparent" },
      msgMeta: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "11px", lineHeight: "16px", color: C.sub },
      msgText: { fontSize: "13px", lineHeight: "20px", whiteSpace: "pre-wrap", wordBreak: "break-word", color: C.text },
      groupListItem: { display: "flex", flexDirection: "column", gap: "3px", textAlign: "left", padding: "9px 10px", borderRadius: "9px", border: `1px solid ${C.border}`, background: "transparent", color: C.text, font: "inherit", cursor: "pointer", width: "100%", boxSizing: "border-box" },
      groupListItemActive: { background: C.layer2, borderColor: C.borderStrong },
      bannerOk: (ms) => ({ fontSize: "12px", lineHeight: "18px", color: C.success }),
      bannerErr: (ms) => ({ fontSize: "12px", lineHeight: "18px", color: C.danger }),
      notice: (tone) => ({ display: "flex", alignItems: "center", gap: "8px", padding: "8px 10px", borderRadius: "8px", border: `1px solid ${tone === "error" ? C.danger : tone === "success" ? C.success : tone === "warn" ? C.warn : C.border}`, background: C.layer2, color: tone === "error" ? C.danger : tone === "success" ? C.success : tone === "warn" ? C.warn : C.text, fontSize: "12px", lineHeight: "18px" }),
    }

    function Btn(props) {
      const style = Object.assign({}, S.btn, props.small ? S.btnSmall : null, props.primary ? S.btnPrimary : null, props.danger ? S.btnDanger : null, props.disabled ? S.btnDisabled : null, props.style || null)
      return h("button", { type: "button", title: props.title, onClick: props.onClick, disabled: !!props.disabled, style }, props.children)
    }

    function Pill({ tone, children }) {
      const color = tone === "success" ? C.success : tone === "warn" ? C.warn : tone === "error" ? C.danger : tone === "brand" ? C.brand : C.sub
      return h("span", { style: { display: "inline-flex", alignItems: "center", gap: "4px", padding: "1px 7px", borderRadius: "999px", border: `1px solid ${tone === "neutral" || !tone ? C.border : color}`, color, fontSize: "11px", lineHeight: "17px", whiteSpace: "nowrap" } }, children)
    }

    function Field({ label, hint, children }) {
      return h("label", { style: S.field },
        h("span", { style: S.label }, label),
        children,
        hint ? h("span", { style: S.hint }, hint) : null)
    }

    function Notice({ notice, style }) {
      if (!notice) return null
      return h("div", { style: Object.assign({}, S.notice(notice.tone || "neutral"), style || null) }, h("span", { style: S.grow }, notice.text))
    }

    // ── Nodes tab ────────────────────────────────────────────────────
    function NodePanel({ state, tr, onState, onRefresh, onDirtyChange }) {
      const config = state.config
      const toDraft = (c) => ({ name: c.name, listenHost: c.listenHost, listenPort: String(c.listenPort), advertiseHost: c.advertiseHost, token: c.token, requestTimeoutSec: String(c.requestTimeoutSec) })
      const [draft, setDraft] = useState(() => toDraft(config))
      const [showToken, setShowToken] = useState(false)
      const [busy, setBusy] = useState("")
      const [notice, setNotice] = useState(null)
      const [peerDraft, setPeerDraft] = useState({ name: "", url: "", token: "" })
      const [discovery, setDiscovery] = useState(null)
      const [testing, setTesting] = useState({})

      useEffect(() => { setDraft(toDraft(state.config)) }, [state.node.id])
      const saved = toDraft(config)
      const dirty = draft.name !== saved.name || draft.listenHost !== saved.listenHost || draft.listenPort !== saved.listenPort ||
        draft.advertiseHost !== saved.advertiseHost || draft.token !== saved.token || draft.requestTimeoutSec !== saved.requestTimeoutSec
      useEffect(() => { if (typeof onDirtyChange === "function") onDirtyChange(dirty) }, [dirty])
      useEffect(() => () => { if (typeof onDirtyChange === "function") onDirtyChange(false) }, [])
      const set = (key, value) => setDraft((d) => Object.assign({}, d, { [key]: value }))

      const save = async () => {
        if (busy) return
        setBusy("save"); setNotice(null)
        try {
          const data = await apiRequest("/config", { method: "POST", body: Object.assign({}, draft, { listenPort: Number(draft.listenPort), requestTimeoutSec: Number(draft.requestTimeoutSec) }) })
          setDraft(toDraft(data.state.config))
          onState(data.state)
          setNotice({ scope: "node", tone: "success", text: tr("common.saved") })
        } catch (error) {
          setNotice({ scope: "node", tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const copy = async (text) => {
        try {
          await navigator.clipboard.writeText(text)
          setNotice({ scope: "address", tone: "success", text: tr("common.copied") })
        } catch {
          setNotice({ scope: "address", tone: "error", text: tr("common.copyFailed") })
        }
      }

      const discover = async () => {
        if (busy) return
        setBusy("discover"); setNotice(null)
        try {
          const data = await apiRequest("/discover", { method: "POST" })
          setDiscovery(data.result)
        } catch (error) {
          setNotice({ scope: "peer", tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const addPeer = async (input) => {
        if (busy) return
        setBusy("peer"); setNotice(null)
        try {
          await apiRequest("/peers", { method: "POST", body: input })
          setPeerDraft({ name: "", url: "", token: "" })
          await onRefresh()
          setNotice({ scope: "peer", tone: "success", text: tr("peer.testedOk") })
          return true
        } catch (error) {
          setNotice({ scope: "peer", tone: "error", text: String(error.message || error) })
          return false
        } finally { setBusy("") }
      }

      const removePeer = async (id) => {
        if (busy) return
        setBusy("remove:" + id); setNotice(null)
        try {
          await apiRequest("/peers/" + encodeURIComponent(id), { method: "DELETE" })
          await onRefresh()
        } catch (error) {
          setNotice({ scope: "peer", tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const testPeer = async (id) => {
        setTesting((t) => Object.assign({}, t, { [id]: true }))
        setNotice(null)
        try {
          const data = await apiRequest("/peers/" + encodeURIComponent(id) + "/test", { method: "POST" })
          await onRefresh()
          setNotice({ scope: "peer", tone: data.result.online ? "success" : "error", text: data.result.message || (data.result.online ? tr("peer.testedOk") : tr("peer.offline")) })
        } catch (error) {
          setNotice({ scope: "peer", tone: "error", text: String(error.message || error) })
        } finally {
          setTesting((t) => { const n = Object.assign({}, t); delete n[id]; return n })
        }
      }

      const listener = state.listener || {}
      const tailscale = state.tailscale || {}
      const candidates = discovery && discovery.cliOk !== false
        ? (discovery.candidates || []).filter((c) => !state.peers.some((p) => p.url === c.url))
        : []

      return h("div", { style: S.col },
        h("div", { style: S.card },
          h("div", { style: S.wrap },
            h("h2", { style: S.h2 }, tr("node.section")),
            listener.running ? h(Pill, { tone: "success" }, tr("node.listenOn")) : h(Pill, { tone: "error" }, tr("node.listenOff")),
            h("span", { style: S.spacer }),
            h("span", { style: S.hint }, state.node.name + " · " + state.node.id.slice(0, 8))),
          h("p", { style: S.p }, tr("node.desc")),
          listener.running
            ? h("div", { style: S.subCard },
                h("div", { style: S.wrap },
                  h("span", { style: S.label }, tr("node.addr")),
                  ...(state.urls || []).map((url) => h("code", { key: url, style: S.code }, url)),
                  h("span", { style: S.spacer }),
                  state.urls && state.urls[0] ? h(Btn, { small: true, onClick: () => copy(state.urls[0]) }, tr("node.copyAddr")) : null),
                tailscale.localIps && tailscale.localIps.length
                  ? h("span", { style: S.hint }, "Tailscale IP: " + tailscale.localIps.join(", "))
                  : h("span", { style: S.hint }, "Tailscale IP: —"),
                h("span", { style: S.hint }, tr("node.firewallHint")))
            : h("div", { style: S.notice("error") }, h("span", { style: S.grow }, tr("node.listenWarn") + (listener.error ? "：" + listener.error : ""))),
          notice && notice.scope === "address" ? h(Notice, { notice }) : null),

        h("div", { style: S.card },
          h("div", { style: S.wrap },
            h("h2", { style: S.h2 }, tr("node.settings")),
            dirty ? h(Pill, { tone: "warn" }, tr("node.unsaved")) : null,
            h("span", { style: S.spacer }),
            h(Btn, { primary: true, disabled: !!busy, onClick: save }, busy === "save" ? tr("common.saving") : tr("node.save"))),
          h("div", { style: S.grid2 },
            h(Field, { label: tr("node.name") },
              h("input", { style: S.input, value: draft.name, onChange: (e) => set("name", e.target.value), maxLength: 80 })),
            h(Field, { label: tr("node.listenHost"), hint: tr("node.hostHint") },
              h("input", { style: S.input, value: draft.listenHost, onChange: (e) => set("listenHost", e.target.value), placeholder: "0.0.0.0", spellCheck: false })),
            h(Field, { label: tr("node.listenPort") },
              h("input", { style: S.input, type: "number", min: 1024, max: 65535, value: draft.listenPort, onChange: (e) => set("listenPort", e.target.value) })),
            h(Field, { label: tr("node.advertise"), hint: tr("node.advertiseHint") },
              h("input", { style: S.input, value: draft.advertiseHost, onChange: (e) => set("advertiseHost", e.target.value), placeholder: "100.x.y.z 或 host.tailxxxx.ts.net", spellCheck: false })),
            h(Field, { label: tr("node.timeout"), hint: tr("node.timeoutHint") },
              h("input", { style: S.input, type: "number", min: 30, max: 900, value: draft.requestTimeoutSec, onChange: (e) => set("requestTimeoutSec", e.target.value) }))),
          h("div", { style: S.col },
            h("span", { style: S.label }, tr("node.token")),
            h("div", { style: S.row },
              h("input", { style: Object.assign({}, S.input, S.grow), type: showToken ? "text" : "password", value: draft.token, onChange: (e) => set("token", e.target.value), autoComplete: "off", spellCheck: false }),
              h(Btn, { small: true, onClick: () => setShowToken((v) => !v) }, showToken ? tr("node.tokenHide") : tr("node.tokenShow")),
              h(Btn, { small: true, onClick: () => set("token", randomToken()) }, tr("node.tokenNew"))),
            h("span", { style: S.hint }, tr("node.tokenHint"))),
          notice && notice.scope === "node" ? h(Notice, { notice }) : null),

        h("div", { style: S.card },
          h("div", { style: S.wrap },
            h("h2", { style: S.h2 }, tr("peer.section")),
            h(Pill, { tone: "neutral" }, String(state.peers.length)),
            h("span", { style: S.spacer }),
            h(Btn, { small: true, disabled: !!busy, onClick: discover }, busy === "discover" ? tr("peer.discovering") : tr("peer.discover"))),
          h("p", { style: S.p }, tr("peer.desc")),
          state.peers.length === 0
            ? h("p", { style: S.hint }, tr("peer.empty"))
            : h("div", { style: S.col },
                ...state.peers.map((peer) => {
                  const tested = testing[peer.id]
                  const tone = peer.lastTest ? (peer.lastTest.ok ? "success" : "error") : "neutral"
                  const statusText = peer.lastTest ? (peer.lastTest.ok ? tr("peer.online") : tr("peer.offline")) : tr("peer.untested")
                  return h("div", { key: peer.id, style: S.subCard },
                    h("div", { style: S.wrap },
                      h("span", { style: S.h3 }, peer.name),
                      h(Pill, { tone }, statusText),
                      h(Pill, { tone: peer.hasCustomToken ? "warn" : "neutral" }, peer.hasCustomToken ? tr("peer.customToken") : tr("peer.inheritToken")),
                      h("span", { style: S.spacer }),
                      h(Btn, { small: true, disabled: !!tested, onClick: () => testPeer(peer.id) }, tested ? tr("common.testing") : tr("common.test")),
                      h(Btn, { small: true, danger: true, disabled: !!busy, onClick: () => removePeer(peer.id) }, tr("common.remove"))),
                    h("code", { style: S.code }, peer.url),
                    peer.lastTest && !peer.lastTest.ok
                      ? h("span", { style: S.hint }, peer.lastTest.message)
                      : null)
                })),
          notice && notice.scope === "peer" ? h(Notice, { notice }) : null,
          h("div", { style: S.subCard },
            h("span", { style: S.h3 }, tr("peer.add")),
            h("div", { style: S.grid2 },
              h(Field, { label: tr("peer.name") },
                h("input", { style: S.input, value: peerDraft.name, placeholder: tr("peer.namePlaceholder"), onChange: (e) => setPeerDraft((d) => Object.assign({}, d, { name: e.target.value })) })),
              h(Field, { label: tr("peer.url") },
                h("input", { style: S.input, value: peerDraft.url, placeholder: tr("peer.urlPlaceholder"), spellCheck: false, onChange: (e) => setPeerDraft((d) => Object.assign({}, d, { url: e.target.value })) })),
              h(Field, { label: tr("peer.token"), hint: tr("peer.tokenHint") },
                h("input", { style: S.input, type: "password", value: peerDraft.token, placeholder: tr("peer.tokenPlaceholder"), autoComplete: "off", onChange: (e) => setPeerDraft((d) => Object.assign({}, d, { token: e.target.value })) }))),
            h("div", { style: S.wrap },
              h("span", { style: S.hint, }, tr("peer.cliHint")),
              h("span", { style: S.spacer }),
              h(Btn, { primary: true, disabled: !!busy || !peerDraft.url.trim(), onClick: () => addPeer(peerDraft) }, busy === "peer" ? tr("common.adding") : tr("peer.add")))),

          discovery
            ? h("div", { style: S.subCard },
                h("div", { style: S.wrap },
                  h("span", { style: S.h3 }, tr("peer.discovered")),
                  discovery.cliOk === false ? h(Pill, { tone: "warn" }, "CLI") : null,
                  h("span", { style: S.spacer }),
                  discovery.port ? h("span", { style: S.hint }, "port " + discovery.port) : null),
                discovery.cliOk === false
                  ? h("span", { style: S.hint }, tr("peer.discoverFailed") + (discovery.error ? "（" + discovery.error + "）" : ""))
                  : null,
                !candidates.length && discovery.cliOk !== false
                  ? h("span", { style: S.hint }, tr("peer.noCandidate"))
                  : null,
                ...candidates.map((c) => h("div", { key: c.url, style: S.wrap },
                  h("span", { style: S.h3 }, c.hostName || c.url),
                  h(Pill, { tone: c.online ? "success" : "neutral" }, c.online ? tr("peer.online") : tr("peer.untested")),
                  h("code", { style: S.code }, c.url),
                  h("span", { style: S.spacer }),
                  h(Btn, { small: true, disabled: !!busy, onClick: () => addPeer({ name: c.hostName || "", url: c.url, token: "" }) }, tr("common.add")))))
            : null))
    }

    // ── Add-conversations tab ────────────────────────────────────────
    function PullPanel({ state, tr, onRefresh, onCreated, addTarget, onGoNodes }) {
      const nodes = [{ key: "local", name: tr("localNodeName") || "本机", url: "" }].concat(state.peers.map((p) => ({ key: p.id, name: p.name, url: p.url })))
      const nodeName = (key) => key === "local" ? tr("localNodeName") + " · " + state.node.name : ((state.peers.find((p) => p.id === key) || {}).name || key)
      const [nodeKey, setNodeKey] = useState("local")
      const [cache, setCache] = useState({})
      const [query, setQuery] = useState("")
      const [selected, setSelected] = useState({})
      const [groupName, setGroupName] = useState(tr("pull.groupNameDefault"))
      const [mode, setMode] = useState("sequential")
      const [importHistory, setImportHistory] = useState(true)
      const [importLimit, setImportLimit] = useState("12")
      const [busy, setBusy] = useState("")
      const [notice, setNotice] = useState(null)

      const load = useCallback(async (key, force) => {
        setCache((c) => Object.assign({}, c, { [key]: Object.assign({}, c[key] || {}, { items: c[key]?.items || [], loading: true, error: "" }) }))
        try {
          const data = await apiRequest("/sessions?node=" + encodeURIComponent(key))
          setCache((c) => Object.assign({}, c, { [key]: { items: data.result.items || [], loading: false, error: "" } }))
        } catch (error) {
          setCache((c) => Object.assign({}, c, { [key]: { items: [], loading: false, error: String(error.message || error) } }))
        }
      }, [])

      useEffect(() => { if (nodes.some((n) => n.key === nodeKey)) load(nodeKey) }, [nodeKey])
      useEffect(() => {
        setSelected({})
        setNotice(null)
        setGroupName(addTarget ? (addTarget.name || tr("pull.groupNameDefault")) : tr("pull.groupNameDefault"))
      }, [addTarget ? addTarget.id : "new"])

      const current = cache[nodeKey] || { items: [], loading: true, error: "" }
      const q = query.trim().toLowerCase()
      const visible = (current.items || []).filter((s) => !q || String(s.title || "").toLowerCase().includes(q) || String(s.cwd || "").toLowerCase().includes(q))
      const chosen = Object.values(selected)
      const selectedCount = chosen.length

      const toggle = (session) => {
        const key = nodeKey + "::" + session.sessionId
        setSelected((prev) => {
          const next = Object.assign({}, prev)
          if (next[key]) delete next[key]
          else next[key] = { nodeKey, sessionId: session.sessionId, title: session.title || tr("pull.noSession"), nodeName: nodeName(nodeKey), cwd: session.cwd || "" }
          return next
        })
      }

      const submit = async () => {
        if (busy) return
        if (!chosen.length) { setNotice({ tone: "error", text: tr("pull.needSelect") }); return }
        if (!addTarget && !groupName.trim()) { setNotice({ tone: "error", text: tr("pull.needName") }); return }
        setBusy("create"); setNotice(null)
        const members = chosen.map((m) => ({ nodeKey: m.nodeKey, sessionId: m.sessionId }))
        const limit = Math.max(1, Math.min(40, Math.trunc(Number(importLimit)) || 12))
        try {
          let data
          if (addTarget) {
            data = await apiRequest("/groups/" + encodeURIComponent(addTarget.id) + "/members", { method: "POST", body: { members, importHistory, importLimit: limit }, timeoutMs: 180000 })
          } else {
            data = await apiRequest("/groups", { method: "POST", body: { name: groupName.trim(), mode, members, importHistory, importLimit: limit }, timeoutMs: 180000 })
          }
          setSelected({})
          await onRefresh()
          onCreated(data.result.group.id, data.result.warnings || [])
        } catch (error) {
          setNotice({ tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const selectedKeys = Object.keys(selected)

      return h("div", { style: S.col },
        h("div", { style: S.card },
          h("h2", { style: S.h2 }, addTarget ? tr("pull.addTo") + "「" + addTarget.name + "」" : tr("pull.title")),
          h("p", { style: S.p }, tr("pull.desc")),
          h("div", { style: S.row },
            h("span", { style: S.label, }, tr("pull.node")),
            h("select", { style: Object.assign({}, S.select, { maxWidth: "340px" }), value: nodeKey, onChange: (e) => setNodeKey(e.target.value) },
              ...nodes.map((n) => h("option", { key: n.key, value: n.key }, n.key === "local" ? n.name + " · " + state.node.name : n.name + (n.url ? "  (" + n.url + ")" : "")))),
            h(Btn, { small: true, disabled: current.loading, onClick: () => load(nodeKey, true) }, tr("pull.reload"))),
          state.peers.length === 0
            ? h("div", { style: S.subCard },
                h("span", { style: S.hint }, tr("pull.noPeersHint")),
                h("div", null, h(Btn, { small: true, onClick: onGoNodes }, tr("pull.goNodes"))))
            : null,
          h("div", { style: S.row },
            h("input", { style: S.input, value: query, placeholder: tr("pull.searchPlaceholder"), "aria-label": tr("pull.searchPlaceholder"), onChange: (e) => setQuery(e.target.value) })),
          current.loading
            ? h("p", { style: S.hint }, tr("pull.loading"))
            : current.error
              ? h("div", { style: S.notice("error") }, h("span", { style: S.grow }, tr("pull.loadFailed") + "：" + current.error), h(Btn, { small: true, onClick: () => load(nodeKey) }, tr("retry")))
              : visible.length === 0
                ? h("p", { style: S.hint }, (current.items || []).length > 0 ? tr("pull.noMatch") : tr("pull.empty"))
                : h("div", { style: S.sessionList },
                    ...visible.map((s) => {
                      const key = nodeKey + "::" + s.sessionId
                      const checked = !!selected[key]
                      return h("label", { key, style: Object.assign({}, S.sessionRow, checked ? { background: C.layer2 } : null) },
                        h("input", { type: "checkbox", checked, onChange: () => toggle(s), style: { marginTop: "3px", accentColor: C.brand, cursor: "pointer" } }),
                        h("div", { style: S.grow },
                          h("div", { style: S.wrap },
                            h("span", { style: S.h3 }, s.title || tr("pull.noSession")),
                            s.running ? h(Pill, { tone: "warn" }, tr("pull.running")) : null),
                          s.cwd ? h("div", { style: Object.assign({}, S.hint, { wordBreak: "break-all" }) }, s.cwd) : null,
                          h("div", { style: S.hint }, fmtUpdated(s.updatedAt) + " · " + s.sessionId)))
                    }))),

        selectedCount > 0
          ? h("div", { style: S.card },
              h("div", { style: S.wrap },
                h("span", { style: S.h3 }, tr("pull.selected") + " · " + tr("pull.selectedCount", { n: selectedCount })),
                h("span", { style: S.spacer }),
                h(Btn, { small: true, onClick: () => setSelected({}) }, tr("pull.clear"))),
              h("div", { style: S.wrap },
                ...selectedKeys.map((key) => h(Pill, { key, tone: "brand" }, (selected[key].title || "") + " @ " + selected[key].nodeName))))
          : null,

        h("div", { style: S.card },
          addTarget
            ? null
            : h("div", { style: S.grid2 },
                h(Field, { label: tr("pull.groupName") },
                  h("input", { style: S.input, value: groupName, maxLength: 120, placeholder: tr("pull.groupNameDefault"), onChange: (e) => setGroupName(e.target.value) })),
                h(Field, { label: tr("pull.mode") },
                  h("select", { style: S.select, value: mode, onChange: (e) => setMode(e.target.value) },
                    h("option", { value: "sequential" }, tr("pull.modeSeq")),
                    h("option", { value: "parallel" }, tr("pull.modePar"))))),
          h("div", { style: S.wrap },
            h("label", { style: S.row, cursor: "pointer" },
              h("input", { type: "checkbox", checked: importHistory, onChange: (e) => setImportHistory(e.target.checked), style: { accentColor: C.brand } }),
              h("span", { style: S.h3 }, tr("pull.import"))),
            importHistory
              ? h("input", { style: Object.assign({}, S.input, { width: "74px" }), type: "number", min: 1, max: 40, value: importLimit, onChange: (e) => setImportLimit(e.target.value) })
              : null,
            importHistory ? h("span", { style: S.hint }, tr("pull.importHint")) : null),
          h(Notice, { notice }),
          h("div", { style: S.wrap },
            h("span", { style: S.hint }, addTarget ? tr("group.historyNote") : ""),
            h("span", { style: S.spacer }),
            h(Btn, { primary: true, disabled: !!busy || selectedCount === 0, onClick: submit },
              busy === "create" ? (addTarget ? tr("pull.joining") : tr("pull.creating")) : (addTarget ? tr("pull.join") : tr("pull.create"))))))
    }

    // ── Groups tab ───────────────────────────────────────────────────
    function GroupPanel({ state, tr, selectedGroupId, onSelectGroup, onGoPull, onAddMembers, onRefresh }) {
      const groups = (state.groups || []).slice().sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
      const [detail, setDetail] = useState(null)
      const [detailError, setDetailError] = useState("")
      const [sendText, setSendText] = useState("")
      const [busy, setBusy] = useState("")
      const [notice, setNotice] = useState(null)
      const [editingName, setEditingName] = useState(false)
      const [nameDraft, setNameDraft] = useState("")
      const [confirmDelete, setConfirmDelete] = useState(false)
      const [confirmCancelId, setConfirmCancelId] = useState("")
      const [pollSignal, setPollSignal] = useState(0)
      const scrollRef = useRef(null)
      const selectedRef = useRef(selectedGroupId)
      selectedRef.current = selectedGroupId

      const loadDetail = useCallback(async (id) => {
        if (!id) { setDetail(null); setDetailError(""); return null }
        try {
          const data = await apiRequest("/groups/" + encodeURIComponent(id))
          if (selectedRef.current !== id) return null
          setDetail(data.group)
          setDetailError("")
          return data.group
        } catch (error) {
          if (selectedRef.current === id) setDetailError(String(error.message || error))
          return null
        }
      }, [])

      useEffect(() => {
        setDetail(null)
        setDetailError("")
        setNotice(null)
        setSendText("")
        setBusy("")
        setEditingName(false)
        setConfirmDelete(false)
        setConfirmCancelId("")
        setNameDraft("")
      }, [selectedGroupId])

      useEffect(() => {
        if (!selectedGroupId) return undefined
        let alive = true
        let timer = null
        const tick = async () => {
          if (!alive) return
          if (typeof document !== "undefined" && document.visibilityState === "hidden") {
            timer = setTimeout(tick, 8000)
            return
          }
          const groupNow = await loadDetail(selectedGroupId)
          if (!alive) return
          timer = setTimeout(tick, groupNow?.activeRound?.status === "running" ? 1500 : 8000)
        }
        tick()
        return () => { alive = false; if (timer) clearTimeout(timer) }
      }, [selectedGroupId, pollSignal])

      useEffect(() => {
        const el = scrollRef.current
        if (el) el.scrollTop = el.scrollHeight
      }, [detail ? detail.messages.length : 0, detail?.activeRound?.status, selectedGroupId])

      const group = detail && detail.id === selectedGroupId ? detail : null
      const running = group?.activeRound?.status === "running"
      const members = group?.members || []
      const messages = group?.messages || []
      const round = group?.activeRound || null

      const patchGroup = async (patch, okText) => {
        const target = group
        if (!target || busy) return false
        setBusy("patch")
        try {
          const data = await apiRequest("/groups/" + encodeURIComponent(target.id), { method: "PATCH", body: patch })
          if (selectedRef.current === target.id) setDetail(data.result.group)
          await onRefresh()
          if (okText && selectedRef.current === target.id) setNotice({ tone: "success", text: okText })
          return true
        } catch (error) {
          if (selectedRef.current === target.id) setNotice({ tone: "error", text: String(error.message || error) })
          return false
        } finally { setBusy("") }
      }

      const deleteGroup = async () => {
        if (!group || running) return
        if (!confirmDelete) { setConfirmDelete(true); return }
        setBusy("delete"); setNotice(null)
        try {
          const id = group.id
          const next = groups.find((g) => g.id !== id)
          await apiRequest("/groups/" + encodeURIComponent(id), { method: "DELETE" })
          setConfirmDelete(false)
          onSelectGroup(next ? next.id : null)
          await onRefresh()
        } catch (error) {
          setNotice({ tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const removeMember = async (memberId) => {
        if (!group || running || busy) return
        setBusy("member"); setNotice(null)
        const targetId = group.id
        try {
          const data = await apiRequest("/groups/" + encodeURIComponent(targetId) + "/members/" + encodeURIComponent(memberId), { method: "DELETE" })
          if (selectedRef.current === targetId) setDetail(data.result.group)
          await onRefresh()
        } catch (error) {
          if (selectedRef.current === targetId) setNotice({ tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const saveName = async () => {
        const name = nameDraft.trim()
        if (!name) { setNotice({ tone: "error", text: tr("pull.needName") }); return }
        const ok = await patchGroup({ name }, tr("common.saved"))
        if (ok) setEditingName(false)
      }

      const cancelRound = async () => {
        const target = group
        if (!target || !running || busy) return
        const roundId = target.activeRound?.id || ""
        if (confirmCancelId !== roundId) { setConfirmCancelId(roundId); return }
        setBusy("cancel"); setNotice(null)
        try {
          await apiRequest("/groups/" + encodeURIComponent(target.id) + "/cancel", { method: "POST" })
          setConfirmCancelId("")
          if (selectedRef.current === target.id) {
            await loadDetail(target.id)
            setNotice({ tone: "success", text: tr("group.cancelDone") })
            await onRefresh()
          }
        } catch (error) {
          if (selectedRef.current === target.id) setNotice({ tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const send = async () => {
        const target = group
        const text = sendText.trim()
        if (!target || !text || running || busy) return
        const targetId = target.id
        setSendText(""); setBusy("send"); setNotice(null)
        try {
          await apiRequest("/groups/" + encodeURIComponent(targetId) + "/send", { method: "POST", body: { text } })
          if (selectedRef.current === targetId) {
            setPollSignal((n) => n + 1)
            await loadDetail(targetId)
            await onRefresh()
          }
        } catch (error) {
          if (selectedRef.current === targetId) {
            setSendText((current) => current ? current : text)
            setNotice({ tone: "error", text: tr("group.sendFailed") + "：" + String(error.message || error) })
          }
        } finally { setBusy("") }
      }

      const renderMessage = (m) => {
        const isUser = m.role === "user"
        const imported = m.imported === true
        let label
        if (imported) {
          label = tr("group.imported") + " · " + (m.memberName || tr("group.member")) + (m.nodeName ? " @" + m.nodeName : "") + " · " + (isUser ? tr("group.sessionUser") : tr("group.sessionAssistant"))
        } else if (isUser) {
          label = tr("group.you")
        } else {
          label = (m.memberName || tr("group.member")) + (m.nodeName ? " · " + m.nodeName : "")
        }
        return h("div", { key: m.id, style: Object.assign({}, S.msgBubble, isUser ? S.msgUser : S.msgAssistant, imported ? S.msgImported : null) },
          h("div", { style: S.msgMeta }, h("span", null, label), h("span", null, fmtClock(m.ts))),
          h("div", { style: S.msgText }, m.text))
      }

      const memberStatus = (r) => {
        if (r.status === "pending") return { tone: "neutral", text: tr("group.memberPending") }
        if (r.status === "running") return { tone: "warn", text: tr("group.memberRunning") }
        if (r.status === "done") return { tone: "success", text: tr("group.memberDone") }
        return { tone: "error", text: tr("group.memberError") }
      }

      const failed = round && round.status !== "running" ? (round.responses || []).filter((r) => r.status === "error") : []

      const left = h("div", { style: { flex: "0 1 238px", minWidth: "200px", display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 } },
        h("div", { style: S.wrap },
          h("span", { style: S.h3 }, tr("group.listTitle")),
          h("span", { style: S.spacer }),
          h(Btn, { small: true, primary: true, onClick: onGoPull }, tr("group.newGroup"))),
        groups.length === 0 ? null : h("div", { style: S.col },
          ...groups.map((g) => h("button", {
            key: g.id,
            type: "button",
            onClick: () => onSelectGroup(g.id),
            style: Object.assign({}, S.groupListItem, g.id === selectedGroupId ? S.groupListItemActive : null),
          },
            h("div", { style: S.wrap },
              h("span", { style: S.h3 }, g.name),
              g.activeRound?.status === "running" ? h(Pill, { tone: "warn" }, tr("group.runningNow")) : null),
            h("span", { style: S.hint }, tr("group.memberCount", { n: g.memberCount }) + " · " + tr("group.msgCount", { n: g.messageCount }))))))

      if (!groups.length) {
        return h("div", { style: S.card },
          h("h2", { style: S.h2 }, tr("group.emptyTitle")),
          h("p", { style: S.p }, tr("group.emptyDesc")),
          h("div", null, h(Btn, { primary: true, onClick: onGoPull }, tr("group.createFirst"))))
      }

      let right
      if (!selectedGroupId) {
        right = h("div", { style: S.card }, h("p", { style: S.p }, tr("group.selectHint")))
      } else if (!group) {
        right = h("div", { style: S.card },
          detailError
            ? h("div", { style: S.wrap }, h("span", { style: S.bannerErr(), }, tr("loadFailed") + "：" + detailError), h("span", { style: S.spacer }), h(Btn, { small: true, onClick: () => loadDetail(selectedGroupId) }, tr("retry")))
            : h("p", { style: S.p }, tr("loading")))
      } else {
        right = h("div", { style: { flex: "1 1 440px", minWidth: "0", display: "flex", flexDirection: "column", gap: "10px" } },
          h("div", { style: S.card },
            editingName
              ? h("div", { style: S.row },
                  h("input", { style: Object.assign({}, S.input, S.grow), value: nameDraft, maxLength: 120, placeholder: tr("group.renamePlaceholder"), onChange: (e) => setNameDraft(e.target.value), autoFocus: true }),
                  h(Btn, { small: true, primary: true, disabled: !!busy, onClick: saveName }, busy === "patch" ? tr("common.saving") : tr("common.save")),
                  h(Btn, { small: true, onClick: () => setEditingName(false) }, tr("common.cancel")))
              : h("div", { style: S.wrap },
                  h("h2", { style: S.h2 }, group.name),
                  running ? h(Pill, { tone: "warn" }, tr("group.runningNow")) : null,
                  h("span", { style: S.spacer }),
                  h(Btn, { small: true, disabled: !!busy, onClick: () => { setNameDraft(group.name); setEditingName(true) } }, tr("group.rename")),
                  h(Btn, { small: true, disabled: running || !!busy, onClick: () => onAddMembers(group.id) }, tr("group.addMember")),
                  confirmDelete
                    ? h("span", { style: S.row },
                        h(Btn, { small: true, danger: true, disabled: !!busy, onClick: deleteGroup }, tr("common.confirmDelete")),
                        h(Btn, { small: true, disabled: !!busy, onClick: () => setConfirmDelete(false) }, tr("common.cancel")))
                    : h(Btn, { small: true, danger: true, disabled: running || !!busy, title: tr("group.deleteHint"), onClick: deleteGroup }, tr("group.delete"))),
            h("div", { style: S.wrap },
              h("span", { style: S.label }, tr("group.mode")),
              h("select", { style: Object.assign({}, S.select, { width: "auto", maxWidth: "360px" }), value: group.mode, disabled: running || !!busy, onChange: (e) => patchGroup({ mode: e.target.value }) },
                h("option", { value: "sequential" }, tr("pull.modeSeq")),
                h("option", { value: "parallel" }, tr("pull.modePar"))),
              h("span", { style: S.hint }, tr("group.memberCount", { n: members.length }) + " · " + tr("group.msgCount", { n: messages.length }))),
            h("div", { style: S.wrap },
              h("span", { style: S.label }, tr("group.members")),
              members.length === 0
                ? h("span", { style: S.hint }, tr("group.noMembers"))
                : members.map((m) => h("span", { key: m.id, style: { display: "inline-flex", alignItems: "center", gap: "4px", padding: "2px 6px 2px 9px", borderRadius: "999px", border: `1px solid ${C.border}`, background: C.layer2, fontSize: "12px", lineHeight: "18px", maxWidth: "100%" } },
                    h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "230px" }, title: (m.title || "") + (m.cwd ? "\n" + m.cwd : "") }, (m.title || tr("pull.noSession")) + " · " + m.nodeName),
                    h("button", { type: "button", title: tr("group.removeMember"), "aria-label": tr("group.removeMember") + "：" + (m.title || ""), disabled: running || !!busy, onClick: () => removeMember(m.id), style: { border: "none", background: "transparent", color: C.sub, cursor: (running || busy) ? "default" : "pointer", padding: "0 2px", font: "inherit", lineHeight: "18px", opacity: (running || busy) ? 0.4 : 1 } }, "×"))))),

          detailError
            ? h("div", { style: S.notice("warn") }, h("span", { style: S.grow }, tr("loadFailed") + "：" + detailError))
            : null,

          h("div", { ref: scrollRef, style: S.chatBox, role: "log", "aria-live": "polite", "aria-label": tr("group.title") },
            messages.length === 0
              ? h("div", { style: Object.assign({}, S.hint, { margin: "auto", textAlign: "center", maxWidth: "360px", padding: "20px 0" }) }, tr("group.emptyChat"))
              : messages.map(renderMessage)),

          running
            ? h("div", { style: Object.assign({}, S.subCard, { borderColor: C.warn }) },
                h("div", { style: S.wrap },
                  h("span", { style: S.h3 }, tr("group.roundRunning")),
                  h(Pill, { tone: "warn" }, round.mode === "parallel" ? tr("group.roundPar") : tr("group.roundSeq")),
                  h("span", { style: S.spacer }),
                  h("span", { style: S.hint }, fmtClock(round.startedAt))),
                h("div", { style: S.wrap },
                  ...(round.responses || []).map((r) => {
                    const st = memberStatus(r)
                    return h(Pill, { key: r.memberId, tone: st.tone }, (r.memberName || tr("group.member")) + " · " + st.text)
                  })),
                h("div", { style: S.wrap },
                  h("span", { style: S.hint }, tr("group.cancelHint")),
                  h("span", { style: S.spacer }),
                  confirmCancelId === round.id
                    ? h("span", { style: S.row },
                        h(Btn, { small: true, danger: true, disabled: !!busy, onClick: cancelRound }, busy === "cancel" ? tr("common.saving") : tr("group.confirmCancel")),
                        h(Btn, { small: true, disabled: !!busy, onClick: () => setConfirmCancelId("") }, tr("common.cancel")))
                    : h(Btn, { small: true, danger: true, disabled: !!busy, onClick: cancelRound }, tr("group.cancelRound"))))
            : null,

          failed.length > 0 || (round && round.status === "error")
            ? h("div", { style: S.notice("error") },
                h("div", { style: S.grow },
                  h("div", { style: S.h3 }, round.cancelled ? tr("group.roundStopped") : round.status === "error" ? tr("group.roundError") : tr("group.failedTitle")),
                  ...failed.map((r) => h("div", { key: r.memberId, style: S.hint }, (r.memberName || tr("group.member")) + "：" + (r.error || tr("group.memberError")))),
                  round.error ? h("div", { style: S.hint }, round.error) : null))
            : null,

          h(Notice, { notice }),

          h("div", { style: S.card },
            h("textarea", {
              style: S.textarea,
              value: sendText,
              placeholder: tr("group.inputPlaceholder"),
              "aria-label": tr("group.inputPlaceholder"),
              onChange: (e) => setSendText(e.target.value),
              onKeyDown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() } },
              rows: 3,
            }),
            h("div", { style: S.wrap },
              h("span", { style: S.hint }, running ? tr("group.pending") : tr("group.inputHint")),
              h("span", { style: S.spacer }),
              h(Btn, { primary: true, disabled: running || !!busy || !sendText.trim(), onClick: send }, busy === "send" ? tr("group.sending") : tr("group.send")))))
      }

      return h("div", { style: { display: "flex", gap: "14px", alignItems: "flex-start", flexWrap: "wrap", minWidth: 0 } }, left, right)
    }

    // ── Settings page ────────────────────────────────────────────────
    function Page(props) {
      const tr = makeTranslate(props)
      activeTr = tr
      const [state, setState] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState("")
      const [tab, setTab] = useState("nodes")
      const [selectedGroupId, setSelectedGroupId] = useState(null)
      const [addTargetId, setAddTargetId] = useState(null)
      const [pageNotice, setPageNotice] = useState(null)
      const nodeDirtyRef = useRef(false)
      const tabRefs = useRef({})
      const onNodeDirty = useCallback((value) => { nodeDirtyRef.current = value === true }, [])

      const refresh = useCallback(async (nextState) => {
        if (nextState) {
          setState(nextState); setError(""); setLoading(false)
          return nextState
        }
        try {
          const data = await apiRequest("/state")
          setState(data.state); setError("")
          return data.state
        } catch (err) {
          setError(String(err.message || err))
          return null
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        let alive = true
        const tick = async () => { if (alive) await refresh() }
        tick()
        const timer = setInterval(tick, 4000)
        return () => { alive = false; clearInterval(timer) }
      }, [refresh])

      useEffect(() => {
        if (!pageNotice) return undefined
        const timer = setTimeout(() => setPageNotice(null), 6000)
        return () => clearTimeout(timer)
      }, [pageNotice])

      useEffect(() => {
        const onBeforeUnload = (event) => {
          if (!nodeDirtyRef.current) return
          event.preventDefault()
          event.returnValue = ""
        }
        window.addEventListener("beforeunload", onBeforeUnload)
        return () => window.removeEventListener("beforeunload", onBeforeUnload)
      }, [])

      const goTab = (id) => {
        if (id === tab) return
        if (tab === "nodes" && nodeDirtyRef.current) {
          let leave = true
          try { leave = window.confirm(tr("node.unsavedLeave")) } catch { leave = true }
          if (!leave) return
          nodeDirtyRef.current = false
        }
        if (id === "pull") setAddTargetId(null)
        if (id === "groups" && !selectedGroupId && state.groups.length) setSelectedGroupId(state.groups[0].id)
        setTab(id)
      }

      const onCreated = async (groupId, warnings) => {
        setAddTargetId(null)
        setSelectedGroupId(groupId)
        setTab("groups")
        setPageNotice(warnings && warnings.length
          ? { tone: "warn", text: tr("pull.importFailed") + "：" + warnings.join("；") }
          : null)
        await refresh()
      }

      const addTarget = addTargetId && state ? state.groups.find((g) => g.id === addTargetId) || null : null

      if (loading && !state) {
        return h("div", { style: S.page }, h("h1", { style: S.h1 }, tr("title")), h("p", { style: S.p }, tr("loading")))
      }
      if (!state) {
        return h("div", { style: S.page },
          h("h1", { style: S.h1 }, tr("title")),
          h("div", { style: S.notice("error") }, h("span", { style: S.grow }, tr("loadFailed") + (error ? "：" + error : "")), h(Btn, { small: true, onClick: () => refresh() }, tr("retry"))))
      }
      if (state.ready === false) {
        return h("div", { style: S.page },
          h("h1", { style: S.h1 }, tr("title")),
          h("div", { style: S.notice("error") }, h("span", { style: S.grow }, state.error || tr("loadFailed")), h(Btn, { small: true, onClick: () => refresh() }, tr("retry"))))
      }

      const runningCount = (state.groups || []).filter((g) => g.activeRound?.status === "running").length
      const tabs = [
        { id: "nodes", label: tr("tab.nodes") + (state.peers.length ? " · " + state.peers.length : "") },
        { id: "pull", label: tr("tab.pull") },
        { id: "groups", label: tr("tab.groups") + (state.groups.length ? " · " + state.groups.length : "") + (runningCount ? " ●" : "") },
      ]

      return h("div", { style: S.page },
        h("div", { style: S.header },
          h("div", { style: S.grow },
            h("h1", { style: S.h1 }, tr("title")),
            h("p", { style: S.p }, tr("subtitle"))),
          h("div", { style: S.wrap },
            h(Pill, { tone: state.listener?.running ? "success" : "error" }, (state.listener?.running ? tr("node.listenOn") : tr("node.listenOff")) + " · " + state.config.listenPort),
            h(Pill, { tone: "neutral" }, state.node.name),
            h(Btn, { small: true, onClick: () => refresh() }, tr("refresh")))),
        h("div", { style: S.wrap, role: "tablist" },
          ...tabs.map((t, index) => h("button", {
            key: t.id, id: "dsh-tng-tab-" + t.id, type: "button", role: "tab", "aria-selected": tab === t.id,
            "aria-controls": "dsh-tng-panel", tabIndex: tab === t.id ? 0 : -1,
            ref: (el) => { tabRefs.current[t.id] = el },
            onClick: () => goTab(t.id),
            onKeyDown: (e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
              e.preventDefault()
              const delta = e.key === "ArrowRight" ? 1 : -1
              const nextTab = tabs[(index + delta + tabs.length) % tabs.length]
              goTab(nextTab.id)
              setTimeout(() => {
                const target = tabRefs.current[nextTab.id]
                if (target && typeof target.focus === "function") target.focus()
              }, 0)
            },
            style: Object.assign({}, S.tab, tab === t.id ? S.tabActive : null),
          }, t.label))),
        error ? h("div", { style: S.notice("warn") }, h("span", { style: S.grow }, tr("loadFailed") + "：" + error), h(Btn, { small: true, onClick: () => refresh() }, tr("retry"))) : null,
        pageNotice ? h("div", { style: Object.assign({}, S.notice(pageNotice.tone), { alignItems: "flex-start" }) },
          h("span", { style: S.grow }, pageNotice.text),
          h(Btn, { small: true, onClick: () => setPageNotice(null) }, tr("common.dismiss"))) : null,
        h("div", { role: "tabpanel", id: "dsh-tng-panel", "aria-labelledby": "dsh-tng-tab-" + tab, style: S.col },
          tab === "nodes" ? h(NodePanel, { key: "nodes", state, tr, onState: (s) => refresh(s), onRefresh: () => refresh(), onDirtyChange: onNodeDirty }) : null,
          tab === "pull" ? h(PullPanel, {
            key: addTarget ? "pull:" + addTarget.id : "pull:new",
            state, tr, onRefresh: () => refresh(), onCreated,
            onGoNodes: () => goTab("nodes"),
            addTarget: addTarget ? { id: addTarget.id, name: addTarget.name } : null,
          }) : null,
          tab === "groups" ? h(GroupPanel, {
            key: "groups:" + (selectedGroupId || "none"), state, tr, selectedGroupId,
            onSelectGroup: (id) => setSelectedGroupId(id),
            onGoPull: () => { setAddTargetId(null); goTab("pull") },
            onAddMembers: (id) => { setAddTargetId(id); setTab("pull") },
            onRefresh: () => refresh(),
          }) : null))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NAMESPACE, { zh, en }), "dsh-tailnet-group: locale")
      ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "dsh-tailnet-group",
        order: 125,
        label: () => {
          try {
            const value = ctx.locale.bind(NAMESPACE)("nav")
            if (typeof value === "string" && value && value !== "nav") return value
          } catch { /* fall through */ }
          let id = ""
          try { id = String(ctx.locale.getLocale?.().id || "") } catch { /* fall through */ }
          return /^en/i.test(id) ? en.nav : zh.nav
        },
        locale: NAMESPACE,
      }, Page))
    }

    return { inject: ["slots", "locale"], apply }
  },
})
