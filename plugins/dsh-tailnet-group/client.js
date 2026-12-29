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
      "subtitle": "对话仍留在各自设备的原工作区和工具环境里；跨端群聊只把消息实时共享给同一群聊中的其他对话。",
      "tab.nodes": "节点",
      "tab.pull": "接入对话",
      "tab.groups": "实时群聊",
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
      "node.timeout": "对端请求超时（秒）",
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
      "node.timeoutHint": "对端 HTTP 监听请求的超时上限（30–900 秒）。",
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
      "group.deleteHint": "删除群聊时间线，并自动归档本群新建的侧边栏群聊对话；不会删除你原本的 DSH 对话。",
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
      "live.subtitle": "对话仍留在各自设备的原工作区和工具环境里；跨端群聊只把消息实时共享给同一群聊中的其他对话。",
      "live.pullTitle": "把对话接入实时共享群聊",
      "live.pullDesc": "勾选一个或多个对话创建群聊，或把新对话加入已有群聊。每个对话继续在原来的 DSH 设备和环境中运行。",
      "live.autoReply": "其他成员的人类消息自动唤醒本对话代理",
      "live.autoReplyHint": "开启：其他对话里的人类消息会进入本对话并触发代理回复。关闭：只作为上下文同步，不自动唤醒。代理解答们的回复始终只作为上下文同步，不自动唤醒其他代理。",
      "live.create": "创建实时群聊",
      "live.creating": "正在连接成员对话…",
      "live.join": "加入群聊",
      "live.joining": "正在加入…",
      "live.selectedHint": "成员对话保持在本机或远端的原环境中，只同步消息与上下文。",
      "live.desc": "这里的消息来自各成员对话本身。在任意成员对话里输入内容，或使用下面的公共输入框，都会实时同步给同一群聊的其他成员；对话仍在各自设备的原环境中运行。",
      "live.composerLabel": "群聊公共输入框（会唤醒所有成员对话）",
      "live.composerPlaceholder": "以群聊身份发一条消息，所有成员对话都会在自己的环境中收到并回复…",
      "live.composerHint": "这里发出的消息会进入所有成员对话；成员在原设备原环境里的回复会自动同步回来。",
      "live.composerSend": "发给全员",
      "live.composerSending": "发送中…",
      "live.autoShort": "自动回复",
      "live.contextOnlyShort": "仅同步",
      "live.members": "成员",
      "live.noMessages": "群里还没有消息。在任一成员的对话里直接聊天，内容就会实时同步到这里；也可以用下面的公共输入框发消息。",
      "live.groupComposer": "群聊公共输入框",
      "live.dockTitle": "跨端群聊",
      "live.dockExpand": "展开",
      "live.dockCollapse": "收起",
      "live.dockNoRecent": "暂无消息；在任意成员对话里发言即可实时共享。",
      "live.dockComposer": "发一条群聊消息（会唤醒所有成员）…",
      "live.dockSend": "发送",
      "live.dockSending": "发送中…",
      "live.dockDisconnected": "同步暂时离线",
      "live.dockLocal": "本机协调",
      "live.memberLabel": "成员",
      "live.live": "实时同步",
      "live.system": "系统",
      "live.newGroup": "新建群聊",
      "live.pullContext": "其他成员的人类消息会自动进入本对话并唤醒代理；代理回复仅用于同步上下文。",
      "pull.createNew": "为每台设备新建群聊对话（显示在侧边栏）",
      "pull.createNewHint": "勾选后会按设备各新建一个群聊对话，选中的原对话只作为历史来源，不再直接绑定。新对话会出现在对应设备的侧边栏，删除群聊时会自动归档移除。",
      "pull.workContext": "工作上下文（可选）",
      "pull.workContextPlaceholder": "输入群聊目标、约束、工程信息、需要对接的内容等，会写入两端新建的群聊对话。",
      "pull.workContextHint": "只在勾选“新建群聊对话”时使用。",
      "pull.historyHint": "创建时会自动读取所选对话最近的历史，作为工程背景带入新对话；不新建对话时，会把其他成员的历史写入各自对话作为背景。",
      "pull.fileTargetDir": "文件同步目标目录（可选）",
      "pull.fileTargetDirPlaceholder": "留空则各端保存到 群聊工作区/tailnet-group-files",
      "group.groupSession": "群聊对话",
      "group.remoteRooms": "已加入的远端群聊",
      "group.remoteTag": "远端",
      "group.dissolve": "解散",
      "group.dissolveConfirm": "确认解散",
      "group.dissolveHint": "解散群聊会通知所有成员设备解除绑定；为群新建的群聊对话会归档到侧边栏之外。",
      "group.dissolved": "群聊已解散",
      "live.offlineShort": "离线",
      "file.tooLarge": "单个文件上限 {size}",
      "file.readFailed": "读取本地文件失败",
      "file.attach": "添加文件",
      "file.selected": "已选 {n} 个文件",
      "file.remove": "移除",
      "file.publicHint": "公共输入框发送的文件会同步到所有成员设备。",
      "file.transferTitle": "文件传输",
      "file.transferHint": "把本机文件发送到指定成员或全部成员；目标目录可逐次修改，留空使用群默认目录。",
      "file.target": "接收成员",
      "file.targetAll": "全部成员",
      "file.targetDir": "目标目录（可修改）",
      "file.targetDirPlaceholder": "例如 D:\\共享\\群文件 或相对当前工作区的目录；留空使用群默认",
      "file.pick": "选择文件",
      "file.send": "发送文件",
      "file.sending": "正在发送…",
      "file.sent": "已发送：{detail}",
      "file.groupDirTitle": "默认文件同步目录",
      "file.groupDirPlaceholder": "留空则保存到各端群聊工作区的 tailnet-group-files",
      "file.groupDirHint": "其他端产出的文件会按 发送端/相对路径 保存到目标目录下；公共输入框文件和手动传输直接保存到目标目录；相对路径按接收端工作区解析。",
      "file.targetDirField": "目标目录",
      "file.noFiles": "还没有选择文件",
      "file.publicSent": "文件已同步到 {n} 个端",
      "localNodeName": "本机",
    }

    const en = {
      "nav": "Tailnet group chat",
      "title": "Tailnet group chat",
      "subtitle": "Conversations stay in their own device's workspace and tool environment; the plugin only shares messages live with the other conversations in the room.",
      "tab.nodes": "Nodes",
      "tab.pull": "Join conversations",
      "tab.groups": "Live rooms",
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
      "node.timeout": "Peer request timeout (seconds)",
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
      "node.timeoutHint": "Timeout ceiling for peer HTTP listener requests (30–900 seconds).",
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
      "group.deleteHint": "Deletes the room timeline and archives group conversations created for this room from the sidebar; your original conversations stay untouched.",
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
      "live.subtitle": "Conversations stay in their own device's workspace and tool environment; the plugin only shares messages live with the other conversations in the room.",
      "live.pullTitle": "Connect conversations to a live room",
      "live.pullDesc": "Select conversations to create a room, or add new conversations to an existing room. Every conversation keeps running on its original DSH device and environment.",
      "live.autoReply": "Wake this conversation's agent on human messages from other members",
      "live.autoReplyHint": "On: human messages from other conversations enter this conversation and trigger an agent reply. Off: they are synced as context only. Agents' replies are always context-only, so agents never trigger each other in a loop.",
      "live.create": "Create live room",
      "live.creating": "Connecting member conversations…",
      "live.join": "Join room",
      "live.joining": "Joining…",
      "live.selectedHint": "Member conversations stay in their own environment; only messages and context are shared.",
      "live.desc": "Messages here come from the member conversations themselves. Anything typed in any member conversation, or in the public composer below, is synced live to the other members; every conversation keeps running in its original environment.",
      "live.composerLabel": "Public room composer (wakes every member conversation)",
      "live.composerPlaceholder": "Send a room message as the group; every member conversation receives it in its own environment and replies…",
      "live.composerHint": "Messages sent here enter every member conversation; replies produced in their original environments are synced back automatically.",
      "live.composerSend": "Send to all",
      "live.composerSending": "Sending…",
      "live.autoShort": "Auto reply",
      "live.contextOnlyShort": "Sync only",
      "live.members": "Members",
      "live.noMessages": "No messages yet. Chat in any member conversation and it syncs here live, or use the public composer below.",
      "live.groupComposer": "Public room composer",
      "live.dockTitle": "Tailnet group",
      "live.dockExpand": "Expand",
      "live.dockCollapse": "Collapse",
      "live.dockNoRecent": "No messages yet; speak in any member conversation to share it live.",
      "live.dockComposer": "Send a room message (wakes every member)…",
      "live.dockSend": "Send",
      "live.dockSending": "Sending…",
      "live.dockDisconnected": "Sync temporarily offline",
      "live.dockLocal": "Local coordinator",
      "live.memberLabel": "Member",
      "live.live": "Live",
      "live.system": "System",
      "live.newGroup": "New room",
      "live.pullContext": "Human messages from other members wake this conversation's agent; agent replies are used as synced visible context.",
      "pull.createNew": "Create a new group conversation on each device (shown in sidebar)",
      "pull.createNewHint": "When checked, one new group conversation is created per device. Selected conversations become history sources instead of being bound directly. New conversations appear in each device's sidebar and are archived automatically when the room is deleted.",
      "pull.workContext": "Work context (optional)",
      "pull.workContextPlaceholder": "Enter room goals, constraints, project details, or integration context; it is written into the new group conversations on each device.",
      "pull.workContextHint": "Used only when “create new group conversations” is checked.",
      "pull.historyHint": "Recent history from the selected conversations is imported automatically as engineering background into the new conversations; without new conversations it is written into each member conversation as background context.",
      "pull.fileTargetDir": "File sync target directory (optional)",
      "pull.fileTargetDirPlaceholder": "Leave empty to use <workspace>/tailnet-group-files on each end",
      "group.groupSession": "Group conversation",
      "group.remoteRooms": "Joined remote rooms",
      "group.remoteTag": "Remote",
      "group.dissolve": "Dissolve",
      "group.dissolveConfirm": "Confirm dissolve",
      "group.dissolveHint": "Dissolving notifies every member device to unbind; group conversations created for the room are archived out of the sidebar.",
      "group.dissolved": "Room dissolved",
      "live.offlineShort": "Offline",
      "file.tooLarge": "Single file limit is {size}",
      "file.readFailed": "Failed to read the local file",
      "file.attach": "Add files",
      "file.selected": "{n} file(s) selected",
      "file.remove": "Remove",
      "file.publicHint": "Files sent from the public composer sync to every member device.",
      "file.transferTitle": "File transfer",
      "file.transferHint": "Send a local file to one member or all members. The target directory can be edited per transfer; leave empty to use the group default.",
      "file.target": "Recipient",
      "file.targetAll": "All members",
      "file.targetDir": "Target directory (editable)",
      "file.targetDirPlaceholder": "e.g. D:\\Shared\\room-files or a path relative to the workspace; empty uses the group default",
      "file.pick": "Choose file",
      "file.send": "Send file",
      "file.sending": "Sending…",
      "file.sent": "Sent: {detail}",
      "file.groupDirTitle": "Default file sync directory",
      "file.groupDirPlaceholder": "Leave empty to save under <workspace>/tailnet-group-files on each end",
      "file.groupDirHint": "Remote outputs are saved under <sender>/<relative path> inside this directory; public and manual files are saved directly here; relative paths resolve against the receiving workspace.",
      "file.targetDirField": "Target directory",
      "file.noFiles": "No file selected yet",
      "file.publicSent": "File synced to {n} end(s)",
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

    const MAX_UI_FILE_BYTES = 25 * 1024 * 1024

    function fileToBase64(file) {
      return new Promise((resolve, reject) => {
        if (!file) { resolve(""); return }
        if (file.size > MAX_UI_FILE_BYTES) { reject(new Error(activeTr("file.tooLarge", { size: "25 MB" }))); return }
        const reader = new FileReader()
        reader.onload = () => {
          const text = String(reader.result || "")
          resolve(text.includes(",") ? text.slice(text.indexOf(",") + 1) : text)
        }
        reader.onerror = () => reject(new Error(activeTr("file.readFailed")))
        reader.readAsDataURL(file)
      })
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
      const [autoReply, setAutoReply] = useState(true)
      const [createNew, setCreateNew] = useState(true)
      const [workContext, setWorkContext] = useState("")
      const [fileTargetDir, setFileTargetDir] = useState("")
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
        setAutoReply(true)
        setCreateNew(true)
        setWorkContext("")
        setFileTargetDir("")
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
        try {
          let data
          if (addTarget) {
            data = await apiRequest("/groups/" + encodeURIComponent(addTarget.id) + "/members", { method: "POST", body: { members }, timeoutMs: 240000 })
          } else {
            data = await apiRequest("/groups", { method: "POST", body: { name: groupName.trim(), members, autoReply, createNew, workContext: createNew ? workContext : "", fileTargetDir: fileTargetDir.trim() }, timeoutMs: 300000 })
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
          h("h2", { style: S.h2 }, addTarget ? tr("live.join") + "「" + addTarget.name + "」" : tr("live.pullTitle")),
          h("p", { style: S.p }, tr("live.pullDesc")),
          h("div", { style: S.row },
            h("span", { style: S.label }, tr("pull.node")),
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
                ...selectedKeys.map((key) => h(Pill, { key, tone: "brand" }, (selected[key].title || "") + " @ " + selected[key].nodeName))),
              h("span", { style: S.hint }, tr("live.selectedHint")))
          : null,

        h("div", { style: S.card },
          addTarget
            ? null
            : h("div", { style: S.grid2 },
                h(Field, { label: tr("pull.groupName") },
                  h("input", { style: S.input, value: groupName, maxLength: 120, placeholder: tr("pull.groupNameDefault"), onChange: (e) => setGroupName(e.target.value) })),
                h("div", { style: S.col },
                  h("label", { style: S.row, cursor: "pointer" },
                    h("input", { type: "checkbox", checked: autoReply, onChange: (e) => setAutoReply(e.target.checked), style: { accentColor: C.brand } }),
                    h("span", { style: S.h3 }, tr("live.autoReply"))),
                  h("span", { style: S.hint }, tr("live.autoReplyHint")))),
          addTarget
            ? null
            : h("div", { style: S.subCard },
                h("label", { style: S.row, cursor: "pointer" },
                  h("input", { type: "checkbox", checked: createNew, onChange: (e) => setCreateNew(e.target.checked), style: { accentColor: C.brand } }),
                  h("span", { style: S.h3 }, tr("pull.createNew"))),
                h("span", { style: S.hint }, tr("pull.createNewHint")),
                createNew
                  ? h("div", { style: S.col },
                      h("span", { style: S.label }, tr("pull.workContext")),
                      h("textarea", {
                        style: Object.assign({}, S.textarea, { minHeight: "64px" }),
                        value: workContext,
                        rows: 3,
                        maxLength: 8000,
                        placeholder: tr("pull.workContextPlaceholder"),
                        "aria-label": tr("pull.workContext"),
                        onChange: (e) => setWorkContext(e.target.value),
                      }),
                      h("span", { style: S.hint }, tr("pull.workContextHint")))
                  : null,
                h("span", { style: S.hint }, tr("pull.historyHint")),
                h("div", { style: S.col },
                  h("span", { style: S.label }, tr("pull.fileTargetDir")),
                  h("input", {
                    style: S.input, value: fileTargetDir, maxLength: 1000,
                    placeholder: tr("pull.fileTargetDirPlaceholder"),
                    "aria-label": tr("pull.fileTargetDir"),
                    onChange: (e) => setFileTargetDir(e.target.value),
                  }))),
          h(Notice, { notice }),
          h("div", { style: S.wrap },
            h("span", { style: S.hint }, addTarget ? "" : tr("live.pullContext")),
            h("span", { style: S.spacer }),
            h(Btn, { primary: true, disabled: !!busy || selectedCount === 0, onClick: submit },
              busy === "create" ? (addTarget ? tr("live.joining") : tr("live.creating")) : (addTarget ? tr("live.join") : tr("live.create"))))))
    }

    // ── Shared room message rendering ────────────────────────────────
    function roomMessageLabel(m, tr) {
      if (m.role === "assistant") return (m.memberName || tr("live.memberLabel")) + (m.nodeName ? " · " + m.nodeName : "")
      if (m.role === "system") return tr("live.system")
      if (!m.memberId) return tr("live.groupComposer") + " · " + tr("group.you")
      return (m.memberName || tr("live.memberLabel")) + (m.nodeName ? " · " + m.nodeName : "")
    }

    function renderRoomMessage(m, tr, compact) {
      const human = m.role === "user"
      const style = Object.assign({}, S.msgBubble, human ? S.msgUser : S.msgAssistant, compact ? { padding: "5px 8px", maxWidth: "96%" } : null)
      const textStyle = compact ? Object.assign({}, S.msgText, { fontSize: "12px", lineHeight: "18px" }) : S.msgText
      return h("div", { key: m.id || m.seq, style },
        h("div", { style: S.msgMeta }, h("span", null, roomMessageLabel(m, tr)), h("span", null, fmtClock(m.ts))),
        h("div", { style: textStyle }, m.text))
    }

    // ── Live rooms tab ──────────────────────────────────────────────
    function GroupPanel({ state, tr, selectedGroupId, onSelectGroup, onGoPull, onAddMembers, onRefresh }) {
      const groups = (state.groups || []).slice().sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
      const joinedRooms = Array.isArray(state.joinedRooms) ? state.joinedRooms : []
      const [detail, setDetail] = useState(null)
      const [confirmRemoteId, setConfirmRemoteId] = useState("")
      const [detailError, setDetailError] = useState("")
      const [sendText, setSendText] = useState("")
      const [composerFiles, setComposerFiles] = useState([])
      const [manualTarget, setManualTarget] = useState("all")
      const [manualDir, setManualDir] = useState("")
      const [manualFile, setManualFile] = useState(null)
      const [manualBusy, setManualBusy] = useState(false)
      const [busy, setBusy] = useState("")
      const [notice, setNotice] = useState(null)
      const fileDirRef = useRef(null)
      const [editingName, setEditingName] = useState(false)
      const [nameDraft, setNameDraft] = useState("")
      const [confirmDelete, setConfirmDelete] = useState(false)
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
        setComposerFiles([])
        setManualTarget("all")
        setManualDir("")
        setManualFile(null)
        setManualBusy(false)
        setConfirmRemoteId("")
        setBusy("")
        setEditingName(false)
        setConfirmDelete(false)
        setNameDraft("")
      }, [selectedGroupId])

      useEffect(() => {
        if (!selectedGroupId) return undefined
        let alive = true
        let timer = null
        const tick = async () => {
          if (!alive) return
          if (typeof document === "undefined" || document.visibilityState !== "hidden") await loadDetail(selectedGroupId)
          if (alive) timer = setTimeout(tick, 1500)
        }
        tick()
        return () => { alive = false; if (timer) clearTimeout(timer) }
      }, [selectedGroupId])

      useEffect(() => {
        const el = scrollRef.current
        if (el) el.scrollTop = el.scrollHeight
      }, [detail ? detail.messages.length : 0, selectedGroupId])

      const group = detail && detail.id === selectedGroupId ? detail : null
      const members = group?.members || []
      const messages = group?.messages || []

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
        if (!group || busy) return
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
        if (!group || busy) return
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

      const send = async () => {
        const target = group
        const text = sendText.trim()
        const files = composerFiles.slice()
        if (!target || (!text && !files.length) || busy) return
        const targetId = target.id
        setBusy("send"); setNotice(null)
        try {
          let synced = 0
          for (const file of files) {
            const dataBase64 = await fileToBase64(file)
            const data = await apiRequest("/files/public", { method: "POST", body: { groupId: targetId, fileName: file.name, dataBase64 }, timeoutMs: 180000 })
            synced += (data.result?.results || []).filter((r) => r.ok).length
          }
          const messageText = text || (files.length ? "【文件】" + files.map((f) => f.name).join("、") : "")
          await apiRequest("/groups/" + encodeURIComponent(targetId) + "/composer", { method: "POST", body: { text: messageText }, timeoutMs: 20000 })
          setSendText("")
          setComposerFiles([])
          if (files.length) setNotice({ tone: "success", text: tr("file.publicSent", { n: synced }) })
          if (selectedRef.current === targetId) {
            await loadDetail(targetId)
            await onRefresh()
          }
        } catch (error) {
          if (selectedRef.current === targetId) {
            setNotice({ tone: "error", text: tr("pull.loadFailed") + "：" + String(error.message || error) })
          }
        } finally { setBusy("") }
      }

      const sendManualFile = async () => {
        if (!group || !manualFile || manualBusy) return
        setManualBusy(true); setNotice(null)
        try {
          const dataBase64 = await fileToBase64(manualFile)
          const data = await apiRequest("/files/send", {
            method: "POST", timeoutMs: 180000,
            body: { groupId: group.id, targetMemberId: manualTarget, targetDir: manualDir.trim(), fileName: manualFile.name, dataBase64 },
          })
          const results = data.result?.results || []
          const detail = results.map((r) => `${r.memberName || r.memberId}@${r.nodeName || ""}：${r.ok ? (r.path || "已接收") : (r.error || "失败")}`).join("；")
          setNotice({ tone: results.some((r) => r.ok) ? "success" : "error", text: tr("file.sent", { detail: detail || "完成" }) })
          setManualFile(null)
          await loadDetail(group.id)
        } catch (error) {
          setNotice({ tone: "error", text: String(error.message || error) })
        } finally { setManualBusy(false) }
      }

      const saveFileTargetDir = async () => {
        const value = String(fileDirRef.current?.value || "").trim()
        await patchGroup({ fileTargetDir: value }, tr("common.saved"))
      }

      const dissolveRemote = async (roomId) => {
        if (!roomId || busy) return
        setBusy("dissolve"); setNotice(null)
        try {
          await apiRequest("/groups/" + encodeURIComponent(roomId) + "/dissolve", { method: "POST", body: {} })
          setConfirmRemoteId("")
          if (selectedGroupId === roomId) onSelectGroup(null)
          await onRefresh()
          setNotice({ tone: "success", text: tr("group.dissolved") })
        } catch (error) {
          setNotice({ tone: "error", text: String(error.message || error) })
        } finally { setBusy("") }
      }

      const left = h("div", { style: { flex: "0 1 238px", minWidth: "200px", display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 } },
        h("div", { style: S.wrap },
          h("span", { style: S.h3 }, tr("group.listTitle")),
          h("span", { style: S.spacer }),
          h(Btn, { small: true, primary: true, onClick: onGoPull }, tr("live.newGroup"))),
        groups.length === 0 ? null : h("div", { style: S.col },
          ...groups.map((g) => h("button", {
            key: g.id, type: "button", onClick: () => onSelectGroup(g.id),
            style: Object.assign({}, S.groupListItem, g.id === selectedGroupId ? S.groupListItemActive : null),
          },
            h("div", { style: S.wrap },
              h("span", { style: S.h3 }, g.name),
              h(Pill, { tone: "success" }, tr("live.live"))),
            h("span", { style: S.hint }, tr("group.memberCount", { n: g.memberCount }) + " · " + tr("group.msgCount", { n: g.messageCount })),
            g.lastMessagePreview ? h("span", { style: S.hint }, g.lastMessagePreview) : null))),
        joinedRooms.length === 0 ? null : h("span", { style: S.label, marginTop: "4px" }, tr("group.remoteRooms")),
        joinedRooms.length === 0 ? null : h("div", { style: S.col },
          ...joinedRooms.map((r) => h("div", { key: r.id, style: S.groupListItem },
            h("div", { style: S.wrap },
              h("span", { style: S.h3 }, r.name),
              h(Pill, { tone: r.connected === false ? "error" : "neutral" }, r.connected === false ? tr("live.offlineShort") : tr("group.remoteTag"))),
            h("span", { style: S.hint }, tr("group.memberCount", { n: r.memberCount }) + " · " + (r.coordinators || r.coordinatorUrl || "")),
            h("div", { style: S.row },
              confirmRemoteId === r.id
                ? h("span", { style: S.row },
                    h(Btn, { small: true, danger: true, disabled: !!busy, onClick: () => dissolveRemote(r.id) }, busy === "dissolve" ? tr("common.saving") : tr("group.dissolveConfirm")),
                    h(Btn, { small: true, disabled: !!busy, onClick: () => setConfirmRemoteId("") }, tr("common.cancel")))
                : h(Btn, { small: true, danger: true, disabled: !!busy, title: tr("group.dissolveHint"), onClick: () => setConfirmRemoteId(r.id) }, tr("group.dissolve")))))),
        !selectedGroupId ? h(Notice, { notice }) : null)

      if (!groups.length && !joinedRooms.length) {
        return h("div", { style: S.card },
          h("h2", { style: S.h2 }, tr("group.emptyTitle")),
          h("p", { style: S.p }, tr("live.noMessages")),
          h("div", null, h(Btn, { primary: true, onClick: onGoPull }, tr("live.pullTitle"))))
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
                  h(Pill, { tone: "success" }, tr("live.live")),
                  h("span", { style: S.spacer }),
                  h(Btn, { small: true, disabled: !!busy, onClick: () => { setNameDraft(group.name); setEditingName(true) } }, tr("group.rename")),
                  h(Btn, { small: true, disabled: !!busy, onClick: () => onAddMembers(group.id) }, tr("group.addMember")),
                  confirmDelete
                    ? h("span", { style: S.row },
                        h(Btn, { small: true, danger: true, disabled: !!busy, onClick: deleteGroup }, tr("common.confirmDelete")),
                        h(Btn, { small: true, disabled: !!busy, onClick: () => setConfirmDelete(false) }, tr("common.cancel")))
                    : h(Btn, { small: true, danger: true, disabled: !!busy, title: tr("group.deleteHint"), onClick: deleteGroup }, tr("group.delete"))),
            h("p", { style: S.p }, tr("live.desc")),
            h("div", { style: S.wrap },
              h("label", { style: S.row, cursor: "pointer" },
                h("input", { type: "checkbox", checked: group.autoReply !== false, disabled: !!busy, onChange: (e) => patchGroup({ autoReply: e.target.checked }, tr("common.saved")), style: { accentColor: C.brand } }),
                h("span", { style: S.h3 }, tr("live.autoReply"))),
              h("span", { style: S.hint }, tr("live.autoReplyHint"))),
            h("div", { style: S.wrap },
              h("span", { style: S.label }, tr("file.groupDirTitle")),
              h("input", {
                ref: fileDirRef,
                key: group.id + ":" + (group.fileTargetDir || ""),
                defaultValue: group.fileTargetDir || "",
                style: Object.assign({}, S.input, { flex: "1 1 260px", maxWidth: "520px" }),
                placeholder: tr("file.groupDirPlaceholder"),
                "aria-label": tr("file.groupDirTitle"),
              }),
              h(Btn, { small: true, disabled: !!busy, onClick: saveFileTargetDir }, busy === "patch" ? tr("common.saving") : tr("common.save"))),
            h("span", { style: S.hint }, tr("file.groupDirHint")),
            h("div", { style: S.wrap },
              h("span", { style: S.label }, tr("live.members")),
              members.length === 0
                ? h("span", { style: S.hint }, tr("group.noMembers"))
                : members.map((m) => h("span", { key: m.id, style: { display: "inline-flex", alignItems: "center", gap: "4px", padding: "2px 6px 2px 9px", borderRadius: "999px", border: `1px solid ${C.border}`, background: C.layer2, fontSize: "12px", lineHeight: "18px", maxWidth: "100%" } },
                    h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "260px" }, title: (m.title || "") + (m.cwd ? "\n" + m.cwd : "") }, (m.title || tr("pull.noSession")) + " · " + m.nodeName + (m.createdForGroup ? " · " + tr("group.groupSession") : "")),
                    h("button", { type: "button", title: tr("group.removeMember"), "aria-label": tr("group.removeMember") + "：" + (m.title || ""), disabled: !!busy, onClick: () => removeMember(m.id), style: { border: "none", background: "transparent", color: C.sub, cursor: busy ? "default" : "pointer", padding: "0 2px", font: "inherit", lineHeight: "18px", opacity: busy ? 0.4 : 1 } }, "×"))))),

          detailError
            ? h("div", { style: S.notice("warn") }, h("span", { style: S.grow }, tr("loadFailed") + "：" + detailError))
            : null,

          h("div", { ref: scrollRef, style: S.chatBox, role: "log", "aria-live": "polite", "aria-label": tr("group.title") },
            messages.length === 0
              ? h("div", { style: Object.assign({}, S.hint, { margin: "auto", textAlign: "center", maxWidth: "380px", padding: "20px 0" }) }, tr("live.noMessages"))
              : messages.map((m) => renderRoomMessage(m, tr, false))),

          h(Notice, { notice }),

          h("div", { style: S.card },
            h("span", { style: S.h3 }, tr("file.transferTitle")),
            h("span", { style: S.hint }, tr("file.transferHint")),
            h("div", { style: S.grid2 },
              h("label", { style: S.field },
                h("span", { style: S.label }, tr("file.target")),
                h("select", { style: S.select, value: manualTarget, onChange: (e) => setManualTarget(e.target.value) },
                  h("option", { value: "all" }, tr("file.targetAll")),
                  ...members.map((m) => h("option", { key: m.id, value: m.id }, (m.title || tr("pull.noSession")) + " · " + m.nodeName)))),
              h("label", { style: S.field },
                h("span", { style: S.label }, tr("file.targetDir")),
                h("input", { style: S.input, value: manualDir, maxLength: 1000, placeholder: tr("file.targetDirPlaceholder"), onChange: (e) => setManualDir(e.target.value) }))),
            h("div", { style: S.wrap },
              h("label", { style: Object.assign({}, S.btn, S.btnSmall, { cursor: "pointer" }) },
                tr("file.pick"),
                h("input", { type: "file", style: { display: "none" }, onChange: (e) => { setManualFile((e.target.files || [])[0] || null); e.target.value = "" } })),
              h("span", { style: S.hint }, manualFile ? manualFile.name : tr("file.noFiles")),
              h("span", { style: S.spacer }),
              h(Btn, { small: true, primary: true, disabled: !manualFile || manualBusy, onClick: sendManualFile }, manualBusy ? tr("file.sending") : tr("file.send")))),

          h("div", { style: S.card },
            h("span", { style: S.label }, tr("live.composerLabel")),
            h("textarea", {
              style: S.textarea, value: sendText, placeholder: tr("live.composerPlaceholder"),
              "aria-label": tr("live.composerLabel"),
              onChange: (e) => setSendText(e.target.value),
              onKeyDown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() } },
              rows: 3,
            }),
            h("div", { style: S.wrap },
              h("label", { style: Object.assign({}, S.btn, S.btnSmall, { cursor: "pointer" }) },
                composerFiles.length ? tr("file.selected", { n: composerFiles.length }) : tr("file.attach"),
                h("input", { type: "file", multiple: true, style: { display: "none" }, onChange: (e) => { setComposerFiles(Array.from(e.target.files || [])); e.target.value = "" } })),
              composerFiles.length
                ? h("span", { style: S.hint }, composerFiles.map((f) => f.name).join("、"))
                : h("span", { style: S.hint }, tr("file.publicHint")),
              composerFiles.length ? h(Btn, { small: true, onClick: () => setComposerFiles([]) }, tr("file.remove")) : null,
              h("span", { style: S.spacer }),
              h(Btn, { primary: true, disabled: !!busy || (!sendText.trim() && composerFiles.length === 0), onClick: send }, busy === "send" ? tr("live.composerSending") : tr("live.composerSend")))))
      }

      return h("div", { style: { display: "flex", gap: "14px", alignItems: "flex-start", flexWrap: "wrap", minWidth: 0 } }, left, right)
    }

    // ── Conversation dock (live shared room inside each chat) ───────
    function GroupDock(props) {
      const tr = makeTranslate(props)
      const sessionId = typeof props?.sessionId === "string" ? props.sessionId : ""
      const [payload, setPayload] = useState(null)
      const [expanded, setExpanded] = useState(false)
      const [activeRoomId, setActiveRoomId] = useState("")
      const [text, setText] = useState("")
      const [files, setFiles] = useState([])
      const [busy, setBusy] = useState(false)
      const [confirmDissolve, setConfirmDissolve] = useState(false)
      const [error, setError] = useState("")
      const scrollRef = useRef(null)

      const load = useCallback(async () => {
        if (!sessionId) return
        try {
          const data = await apiRequest("/session-room?sessionId=" + encodeURIComponent(sessionId))
          setPayload(data.result)
          setError("")
        } catch (err) {
          setError(String(err.message || err))
        }
      }, [sessionId])

      useEffect(() => {
        setPayload(null); setExpanded(false); setActiveRoomId(""); setText(""); setFiles([]); setBusy(false); setConfirmDissolve(false); setError("")
        if (!sessionId) return undefined
        let alive = true
        let timer = null
        const tick = async () => {
          if (!alive) return
          if (typeof document === "undefined" || document.visibilityState !== "hidden") await load()
          if (alive) timer = setTimeout(tick, 1500)
        }
        tick()
        return () => { alive = false; if (timer) clearTimeout(timer) }
      }, [sessionId])

      const rooms = payload && Array.isArray(payload.rooms)
        ? payload.rooms.filter((r) => r.groupSession !== true)
        : []
      const room = rooms.find((r) => r.roomId === activeRoomId) || rooms[0] || null

      useEffect(() => {
        const el = scrollRef.current
        if (el && expanded) el.scrollTop = el.scrollHeight
      }, [expanded, room ? room.messages.length : 0, room?.roomId])

      if (!sessionId || !room) return null

      const messages = room.messages || []
      const last = messages[messages.length - 1]
      const statusText = room.connected === false ? tr("live.dockDisconnected") : (room.autoReply === false ? tr("live.contextOnlyShort") : tr("live.autoShort"))
      const statusTone = room.connected === false ? "error" : (room.autoReply === false ? "neutral" : "success")

      const dissolveRoom = async () => {
        if (!room || busy) return
        setBusy(true); setError("")
        try {
          await apiRequest("/groups/" + encodeURIComponent(room.roomId) + "/dissolve", { method: "POST", body: {} })
          setConfirmDissolve(false)
          await load()
        } catch (err) {
          setError(String(err.message || err))
        } finally { setBusy(false) }
      }

      const send = async () => {
        const value = text.trim()
        const picked = files.slice()
        if ((!value && !picked.length) || busy) return
        setBusy(true); setError("")
        try {
          for (const file of picked) {
            const dataBase64 = await fileToBase64(file)
            await apiRequest("/files/public", { method: "POST", body: { groupId: room.roomId, fileName: file.name, dataBase64 }, timeoutMs: 180000 })
          }
          const messageText = value || "【文件】" + picked.map((f) => f.name).join("、")
          await apiRequest("/session-room/send", { method: "POST", body: { sessionId, roomId: room.roomId, text: messageText }, timeoutMs: 20000 })
          setText(""); setFiles([])
          await load()
        } catch (err) {
          setError(String(err.message || err))
        } finally { setBusy(false) }
      }

      return h("div", { style: { border: `1px solid ${C.border}`, borderRadius: "10px", background: C.layer1, padding: "6px 10px", display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px", minWidth: 0 } },
        h("div", { style: S.wrap },
          h("span", { style: { fontSize: "12px", fontWeight: 600, color: C.text, whiteSpace: "nowrap" } }, tr("live.dockTitle") + " · " + room.name),
          h(Pill, { tone: statusTone }, statusText),
          h("span", { style: S.hint }, tr("group.memberCount", { n: (room.members || []).length })),
          h("span", { style: S.spacer }),
          rooms.length > 1
            ? h("select", { style: Object.assign({}, S.select, { width: "auto", maxWidth: "180px", padding: "2px 6px", fontSize: "12px" }), value: room.roomId, "aria-label": tr("live.dockTitle"), onChange: (e) => { setActiveRoomId(e.target.value); setText("") } },
                ...rooms.map((r) => h("option", { key: r.roomId, value: r.roomId }, r.name)))
            : null,
          confirmDissolve
            ? h("span", { style: S.row },
                h(Btn, { small: true, danger: true, disabled: busy, onClick: dissolveRoom }, busy ? tr("common.saving") : tr("group.dissolveConfirm")),
                h(Btn, { small: true, disabled: busy, onClick: () => setConfirmDissolve(false) }, tr("common.cancel")))
            : h(Btn, { small: true, danger: true, disabled: busy, title: tr("group.dissolveHint"), onClick: () => setConfirmDissolve(true) }, tr("group.dissolve")),
          h(Btn, { small: true, onClick: () => setExpanded((v) => !v) }, expanded ? tr("live.dockCollapse") : tr("live.dockExpand"))),
        room.connected === false && room.lastError ? h("span", { style: S.bannerErr() }, room.lastError) : null,
        !expanded
          ? h("div", { style: Object.assign({}, S.hint, { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }) },
              last ? (roomMessageLabel(last, tr) + "：" + String(last.text || "").replace(/\s+/g, " ")) : tr("live.dockNoRecent"))
          : h("div", { style: S.col },
              h("div", { ref: scrollRef, style: { border: `1px solid ${C.border}`, borderRadius: "8px", background: C.base, padding: "8px", maxHeight: "220px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" }, role: "log", "aria-live": "polite", "aria-label": tr("live.dockTitle") + " · " + room.name },
                messages.length === 0
                  ? h("span", { style: S.hint }, tr("live.dockNoRecent"))
                  : messages.map((m) => renderRoomMessage(m, tr, true))),
              h("div", { style: S.row },
                h("input", { style: S.input, value: text, placeholder: tr("live.dockComposer"), "aria-label": tr("live.dockComposer"), onChange: (e) => setText(e.target.value), onKeyDown: (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() } } }),
                h("label", { style: Object.assign({}, S.btn, S.btnSmall, { cursor: "pointer" }), title: tr("file.attach") },
                  files.length ? String(files.length) : "＋",
                  h("input", { type: "file", multiple: true, style: { display: "none" }, onChange: (e) => { setFiles(Array.from(e.target.files || [])); e.target.value = "" } })),
                h(Btn, { small: true, primary: true, disabled: busy || (!text.trim() && files.length === 0), onClick: send }, busy ? tr("live.dockSending") : tr("live.dockSend"))),
              files.length ? h("span", { style: S.hint }, files.map((f) => f.name).join("、")) : null,
              h("span", { style: S.hint }, tr("live.pullContext"))),
        error ? h("span", { style: S.bannerErr() }, error) : null)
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

      const runningCount = 0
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
      ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
        name: "conversation.composer.dock",
        id: "dsh-tailnet-group-room",
        order: 6,
        locale: NAMESPACE,
      }, GroupDock))
    }

    return { inject: ["slots", "locale"], apply }
  },
})
