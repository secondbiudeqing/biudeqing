# Tailnet group chat

Pull DSH conversations running on several devices into one group chat. The plugin on one device coordinates the group: it reaches the same plugin on other devices over Tailscale, lists their available DSH conversations, sends each round to the selected conversations, waits for replies, and collects them on the group timeline.

## What it does

- **Pick conversations per node**: This node and each added Tailscale node list non-empty conversations with title, working directory, recent activity, and running state.
- **Create a group**: Select one or more conversations, name the group, and choose a reply mode. Optionally import each conversation's most recent messages into the timeline as shared context.
- **Two reply modes**:
  - Sequential: members are asked one by one; each later member sees earlier replies from the same round.
  - Parallel: all members are asked at once and cannot see same-round replies.
- **Add more members**: “Add conversations” on a group returns to the picker and adds the selection to that group.
- **Original conversations stay intact**: A group keeps its own timeline, while each question is posted into the member's DSH conversation and its reply is that conversation's normal assistant message. Deleting a group or removing a member does not delete any source conversation.
- **`tailnet_group` tool**: Agents can list nodes and conversations, create groups, add members, send a message, and wait for collected replies.

## Setup

1. Install and enable this plugin on every participating device, then open **Settings → Tailnet group chat → Nodes**.
2. Confirm this node is listening and note its displayed Tailscale address (usually `http://100.x.y.z:8791`) and cluster token.
3. On another device, enter that address under **Connected nodes**. Leave its token empty when both devices use the same cluster token; enter a custom token only when they differ. Adding a node runs a connection test immediately; the node's conversations become available only after it succeeds.
4. Alternatively, use **Discover from Tailscale**: when the local `tailscale status --json` CLI is accessible, online candidate devices are listed and can be added in one click.

## Groups page

- The left column lists groups and running markers; the right column holds the shared timeline, members, reply mode, round status, and composer.
- After sending, the round shows as running and the page refreshes member states about every 1.5 seconds while running (waiting, thinking, replied, failed). Only one round may run per group.
- A running round can be stopped with “Stop round” plus a confirmation. This ends collection on this device and marks unfinished members; questions already posted to member conversations are not retracted.
- If a member conversation is busy, waiting for approval, or returns no text, that member is recorded as failed without blocking other members' results.
- Imported history uses dashed bubbles and serves as display plus later-round context; members do not automatically read one another's raw sessions.

## Storage and network

- Local data is stored in `$DSH_HOME/tailnet-group.json` (default `~/.dsh/tailnet-group.json`) and contains the node ID, listener settings, cluster token, peer list, group timelines, and round state. The `tailnet_group` tool's node status omits the cluster token; the full token appears only through the settings page API.
- The peer API listens on port `8791` by default and authenticates with `Authorization: Bearer <cluster token>`. Restrict it to your own devices with Tailscale ACLs.
- The system firewall may prompt on first listen. If other devices time out, confirm that inbound TCP to DSH on this port is allowed.
- Tailscale provides the WireGuard-encrypted transport; the plugin itself does not add TLS.
- If the plugin restarts during a round, that round is marked interrupted and already received messages are kept.

## Known limits

- A group holds up to 24 members. Each member must be idle to accept a question; a running conversation or one waiting for human input reports a failure reason.
- A group is stored on the device that created it. Other devices can be asked as members, but do not automatically receive the group list.
- Only plain-text assistant replies enter the timeline; images, files, and tool-call details are not copied into the group.
