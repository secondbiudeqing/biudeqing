# Tailnet live group chat

Tailnet live group chat connects DSH conversations on several devices to one shared room. **Every conversation stays in its own device's original workspace, permissions, and tool environment**; the plugin only synchronizes messages and context. No session, file, or tool is migrated to another device.

## Architecture

- **Coordinator node**: the device that creates the room stores its members and ordered message log.
- **Member binding**: every member device stores a local binding with the local conversation, coordinator URL, and the last synchronized message sequence.
- **Outbound**: a bound conversation's user messages are mirrored when submitted; every committed assistant text message (each `assistant/message`, including progress steps in a multi-step task) is mirrored immediately as well. Text already committed before a later abort stays in the room.
- **Inbound**: member devices poll for new messages about once per second. Human messages from other members enter the local conversation and wake its agent when the room's “auto reply” is on; agent replies, system messages, and human messages in sync-only mode are appended as visible “Tailnet group” context messages in the local conversation without waking the agent. Remote replies therefore appear directly in the sidebar group conversation and enter later model context.
- **New group conversations**: when creating a room, “Create a new group conversation on each device” creates one ordinary DSH conversation titled `跨端群聊 · room` per involved device, attached to the source conversation's workspace (visible in the sidebar). Work context and imported history are written into the new conversation; source conversations are history sources only. Deleting the room or removing a member archives these conversations from the sidebar.
- **History import**: creating a room reads recent history from the selected conversations and writes it into the new group conversations. Without new conversations, each bound conversation receives the other members' history as visible background context.
- **Loop prevention**: plugin-injected room prompts carry a `tn-room-` request prefix and seed prompts carry `tn-seed-`; neither is mirrored as a fresh human message. Agent replies are context-only and never wake other agents.
- **File sync**: bound conversations' `tool/call` and `tool/result` events are inspected for file-writing tools (`write`/`edit`/patch); produced files are sent as soon as the tool result arrives. `workspace/changes` events additionally read `workspaceChanges.summary()` to include shell-produced files from the same turn (deduplicated by absolute path and size/mtime). Default destination is `<receiving workspace>/tailnet-group-files/<sender>/<relative path>`; each room has a configurable default target directory, and manual transfers can override the target directory per send (absolute or relative to the receiving workspace). Single-file limit: 25 MB.
- **File notices**: after a file arrives, a visible context message with its local path is appended to the target conversation via `Session.append(...)`, so the local agent can read it next turn without waking. Public-composer file uploads also follow up with a public message to wake every member.
- **Public composer and attachments**: public-composer files use `/files/public` and are delivered to every member. DSH native file/image attachments in group conversations are read from the `attachments` service and mirrored to other members. All transfers are validated by the coordinator for membership and size, then written atomically by each peer's `/v1/files/receive` endpoint with directories created automatically.
- **File descriptor pressure**: visible-context appends are serialized per session; attachments prefer `fileHostPath`/`imageHostPath` with a `stat` size check before `fs.readFile`, and fallback stream reads explicitly call `iterator.return()`; produced-file sync runs through one global serial queue; source-history import reads at most two conversations concurrently; inbound delivery backs off 5 seconds for a binding after `EMFILE`/`ENFILE`.
- **Dissolve**: deleting a room on the coordinator notifies every member's `/v1/rooms/leave`, removes bindings, and archives group conversations created for the room. Any member can request a dissolve through `POST /groups/:id/dissolve`, `DELETE /groups/:id`, or tool actions `delete_group`/`dissolve_group`; the request is forwarded to the coordinator's `/v1/rooms/:id/dissolve`. The settings page lists joined remote rooms with a dissolve button, and bound conversations' dock has a dissolve button too. Rooms created in the legacy mode (binding existing conversations directly) have no separate group conversations; dissolve them or recreate with new group conversations.

## Usage

1. Install and enable the plugin on every device, set the same cluster token under **Settings → Tailnet group chat → Nodes**, and add each other's Tailscale addresses.
2. Under **Join conversations**, pick local or remote conversations and name the room. “Create a new group conversation on each device” is checked by default; you can enter optional work context. On creation, each involved device gets a new `跨端群聊 · room` conversation in its sidebar, seeded with work context and imported history from the selected conversations. Unchecking it binds the selected conversations directly and imports other members' history as background.
3. The new group conversation is the shared room: open it from the sidebar and chat normally. Remote messages and replies appear visibly in the same conversation; new group conversations do not show an extra room dock. Directly bound legacy conversations still show the **Tailnet group** dock.
4. Your message enters the local context once and is mirrored to other members once; replies from the other end are written back visibly and enter later context.
5. The settings page's **Live rooms** tab provides the same timeline, public composer, member management, and auto-reply switch.

## Conversation dock

- The dock appears only when the current conversation is bound to a room.
- Collapsed: room name, status, member count, and latest message preview. Expanded: recent messages and a public composer.
- Public composer messages enter the room as a human message from the room composer and wake every member conversation.
- When the coordinator is unreachable, the dock shows a temporary offline state and the last error.

## Scope and limits

- The peer API listens on `0.0.0.0:8791` by default and authenticates with a Bearer cluster token. Restrict it to your own devices with Tailscale ACLs.
- Room messages go only to members of that room. Deleting a room or removing a member notifies that device to drop its binding and archives any group conversation created for the room; if the device is offline, its binding cleans itself up after a 404 from its next poll and archives that group conversation.
- A room holds up to 24 members. If a bound conversation is archived or deleted, inbound delivery fails and the error appears in settings/dock.
- Inbound human messages are admitted with `sessionController.prompt` (visible as a user message in the target conversation); inbound context is appended with `Session.append('user/message', …, { surfaceOp: 'append' })` as a visible user-role context message and enters later model context; cold conversations are resumed with `resolveAgent` when needed. Undeliverable messages stay in the local pending queue and retry.
- The coordinator must be online to synchronize messages; members keep their bindings, show offline state, and resume polling when it returns.
- Upgrading from 1.x does not migrate old rooms because 1.x was a prompt-broadcast model without live bindings. The old file is backed up as `$DSH_HOME/tailnet-group.json.v1.bak`.
