# WhatsApp MCP

A [Model Context Protocol](https://modelcontextprotocol.io) server that connects
an MCP client (Claude Desktop, Claude Code, Cursor, etc.) to your **personal
WhatsApp account** via the WhatsApp Web protocol
([`whatsapp-web.js`](https://wwebjs.dev)).

Once linked, your assistant can read your chats, search contacts, and send
messages and media on your behalf.

## ⚠️ Before you start

This uses the **unofficial** WhatsApp Web protocol (the same one
`web.whatsapp.com` uses). It is **not** the official WhatsApp Business API, and
automating a personal account is **against WhatsApp's Terms of Service** — your
number could in theory be banned. Use it on an account you're comfortable
risking, and don't use it for bulk/spam messaging. For production or commercial
use, switch to the official WhatsApp Business Cloud API instead.

The session credentials are stored locally in `.wwebjs_auth/` and are
**git-ignored** — never commit them.

## Requirements

- Node.js 18+
- A phone with WhatsApp installed (to scan the linking QR code)
- Chromium is downloaded automatically by Puppeteer on `npm install`. On Linux
  you may need system libraries (`libnss3`, `libatk-1.0-0`, `libgbm1`,
  `libasound2`, …). On Debian/Ubuntu:
  `sudo apt-get install -y chromium libnss3 libatk-bridge2.0-0 libgbm1 libasound2`

## Setup

```bash
npm install
npm run build

# One-time: link your phone. Scan the QR with
# WhatsApp → Settings → Linked Devices → Link a Device
npm run login
```

After a successful link the session is saved to `.wwebjs_auth/`, and the server
reconnects automatically on future runs — you won't need to scan again unless
you log out or the session expires.

## Running

```bash
npm start
```

The server speaks MCP over **stdio**. Normally you don't run it by hand — your
MCP client launches it for you (see below).

## Connect it to your MCP client

### Claude Desktop

Edit your `claude_desktop_config.json`
(macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`,
Windows: `%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "whatsapp": {
      "command": "node",
      "args": ["/absolute/path/to/whatsapp-mcp/dist/index.js"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add whatsapp -- node /absolute/path/to/whatsapp-mcp/dist/index.js
```

Restart the client, then ask it to check the WhatsApp connection. If it's the
first run, use the `get_login_qr` tool (or run `npm run login` in a terminal) to
link your phone.

A ready-to-copy example lives in [`mcp.example.json`](./mcp.example.json).

## Tools

| Tool | Description |
| --- | --- |
| `get_connection_status` | Report whether WhatsApp is linked and ready. |
| `get_login_qr` | Return the QR code to link a device (first run only). |
| `list_chats` | List recent chats; optionally only unread ones. |
| `search_contacts` | Find contacts by name or phone number. |
| `get_messages` | Fetch recent messages from a chat. |
| `send_message` | Send a text message to a contact or group. |
| `send_media` | Send an image/video/document/audio file with a caption. |
| `mark_chat_read` | Clear the unread badge on a chat. |

### Identifying recipients

Tools that take a recipient (`to` / `chat`) accept any of:

- a **phone number** in any format — `+1 (555) 123-4567`, `15551234567`
- an **exact contact or group name** — `Mom`, `Family Group`
- a full **chat id** — `15551234567@c.us` (individual) or `...@g.us` (group)

Phone numbers are the most reliable. Use `search_contacts` / `list_chats` to
discover ids when a name is ambiguous.

## Configuration

| Env var | Default | Description |
| --- | --- | --- |
| `WHATSAPP_SESSION_PATH` | `./.wwebjs_auth` | Where the linked-device session is stored. |

## Troubleshooting

- **"WhatsApp is not linked yet"** — run `npm run login` and scan the QR, or call
  `get_login_qr`.
- **Puppeteer/Chromium fails to launch on Linux** — install the system libraries
  listed under Requirements.
- **Logged out unexpectedly** — delete `.wwebjs_auth/` and re-run `npm run login`.

## Site log

`site-log/index.html` turns an exported WhatsApp project chat into a dated
construction site log. Open it in a browser and choose the `.zip` or `.txt` file
that WhatsApp makes with **Export chat**. It needs no install, does not use the
MCP server, and keeps the chat on your device.

It sorts messages by category, reads structured daily reports (a "Tasks
executed" heading with areas and percentages), tracks each activity's reported
progress, and saves an Excel workbook. Run `npm test` to test it. Never commit a
real chat export.

## License

MIT
