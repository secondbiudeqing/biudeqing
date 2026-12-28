# biudeqing

Public DeepSeek Harness (DSH) plugins by [secondbiudeqing](https://github.com/secondbiudeqing).

## Plugins

### [dsh-tailnet-group](plugins/dsh-tailnet-group)

Live shared group chat for DSH conversations over Tailscale. Every conversation stays in its own device's workspace and tool environment; the plugin connects conversations to one shared room, mirrors human messages and assistant messages in real time, can create one sidebar group conversation per device seeded with work context and imported history, shows remote replies directly in the group conversation, and mirrors agent-produced files, public-composer files, chat attachments, and manual transfers with a configurable target directory. Includes the **Settings → Tailnet group chat** page and the `tailnet_group` agent tool.

Install directly from this repository:

```bash
dsh plugin add "github:secondbiudeqing/biudeqing#path:/plugins/dsh-tailnet-group"
```

After the npm package and market index are available: **Plugins → Discover**, search for `dsh-tailnet-group`, or run `dsh plugin add dsh-tailnet-group`. See the [plugin README](plugins/dsh-tailnet-group/README.md) for setup, cluster token, and firewall notes. All member devices must run version 2.0.0 or newer.

## Repository topics

`dsh-plugin`, `deepseek-harness`, `tailscale`.
