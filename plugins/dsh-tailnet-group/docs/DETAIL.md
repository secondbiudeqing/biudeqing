# Tailnet live group chat

Tailnet live group chat connects DSH conversations on several devices to one shared room. **Every conversation stays in its own device's original workspace, permissions, and tool environment**; the plugin only synchronizes messages and context. No session, file, or tool is migrated to another device.

## Architecture

- **Coordinator node**: the device that creates the room stores its members and ordered message log.
- **Member binding**: every member device stores a local binding with the local conversation, coordinator URL, and the last synchronized message sequence.
- **Outbound**: a bound conversation's user messages are mirrored when submitted; every committed assistant text message (each `assistant/message`, including progress steps in a multi-step task) is mirrored immediately as well. Text already committed before a later abort stays in the room.
- **Inbound**: member devices poll for new messages about once per second. Human messages from other members enter the local conversation and wake its agent when the room's “auto reply” is on; agent replies, system messages, and human messages in sync-only mode are injected as context only.
- **Loop prevention**: plugin-injected room prompts carry a `tn-room-` request prefix and are not mirrored as fresh human messages; agent replies are always context-only and never wake other agents.

## Usage

1. Install and enable the plugin on every device, set the same cluster token under **Settings → Tailnet group chat → Nodes**, and add each other's Tailscale addresses.
2. Under **Join conversations**, pick local or remote conversations, name the room, and choose whether human messages from other members wake this conversation's agent. Remote conversations receive a binding as soon as the room is created.
3. Open any joined conversation; a **Tailnet group** dock appears under its composer. Expand it to see live messages and send a public room message.
4. Chat normally in a member conversation: your message appears in the room and other members; their agents work in their own environments and mirror final replies back.
5. The settings page's **Live rooms** tab provides the same timeline, public composer, member management, and auto-reply switch.

## Conversation dock

- The dock appears only when the current conversation is bound to a room.
- Collapsed: room name, status, member count, and latest message preview. Expanded: recent messages and a public composer.
- Public composer messages enter the room as a human message from the room composer and wake every member conversation.
- When the coordinator is unreachable, the dock shows a temporary offline state and the last error.

## Scope and limits

- The peer API listens on `0.0.0.0:8791` by default and authenticates with a Bearer cluster token. Restrict it to your own devices with Tailscale ACLs.
- Room messages go only to members of that room. Deleting a room or removing a member notifies that device to drop its binding; if the device is offline, its binding cleans itself up after a 404 from its next poll.
- A room holds up to 24 members. If a bound conversation is archived or deleted, inbound delivery fails and the error appears in settings/dock.
- Inbound human messages are admitted with `sessionController.prompt` (visible as a user message in the target conversation); inbound context uses `agent.inject` for the next admitted model step and requires a live Agent for that session. Messages for non-live sessions remain visible in the room timeline and dock only.
- The coordinator must be online to synchronize messages; members keep their bindings, show offline state, and resume polling when it returns.
- Upgrading from 1.x does not migrate old rooms because 1.x was a prompt-broadcast model without live bindings. The old file is backed up as `$DSH_HOME/tailnet-group.json.v1.bak`.
