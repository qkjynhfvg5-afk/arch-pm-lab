#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import qrcode from "qrcode-terminal";
import wwebjs from "whatsapp-web.js";
import { whatsapp } from "./client.js";
import { resolveChatId, formatTimestamp } from "./util.js";

const { MessageMedia } = wwebjs;

const server = new McpServer({
  name: "whatsapp-mcp",
  version: "0.1.0",
});

/** Wrap a plain object result as MCP text content (pretty-printed JSON). */
function json(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: `Error: ${message}` }],
  };
}

// ---------------------------------------------------------------------------
// Connection / auth tools
// ---------------------------------------------------------------------------

server.tool(
  "get_connection_status",
  "Check whether the WhatsApp client is linked and ready. Returns the current " +
    "connection state and, if a QR scan is pending, instructions to link a device.",
  {},
  async () => {
    whatsapp.startInit();
    const status = whatsapp.getStatus();
    return json({
      state: status.state,
      ready: status.state === "ready",
      me: status.me,
      lastError: status.lastError,
      hint:
        status.state === "qr"
          ? "Call get_login_qr (or run `npm run login`) and scan the code with your phone."
          : status.state === "ready"
            ? "Connected. You can send and read messages."
            : "Initializing — call again in a moment.",
    });
  }
);

server.tool(
  "get_login_qr",
  "Get the QR code needed to link this server to your WhatsApp account. " +
    "Open WhatsApp on your phone → Settings → Linked Devices → Link a Device, " +
    "then scan the returned code. Only needed once per session.",
  {},
  async () => {
    whatsapp.startInit();
    // Give the client a moment to emit the QR if it hasn't yet.
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const status = whatsapp.getStatus();
      if (status.state === "ready") {
        return json({ alreadyLinked: true, me: status.me });
      }
      if (status.state === "qr" && status.qr) {
        const ascii = await new Promise<string>((resolve) => {
          qrcode.generate(status.qr as string, { small: true }, (out) => resolve(out));
        });
        return {
          content: [
            {
              type: "text" as const,
              text:
                "Scan this QR code in WhatsApp (Settings → Linked Devices → " +
                "Link a Device):\n\n" +
                ascii +
                "\n\nRaw QR string (if you need to render it yourself):\n" +
                status.qr,
            },
          ],
        };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return errorResult(
      "No QR code is available yet. The client may still be starting or is " +
        "already authenticated. Check get_connection_status."
    );
  }
);

// ---------------------------------------------------------------------------
// Read tools
// ---------------------------------------------------------------------------

server.tool(
  "list_chats",
  "List your most recent WhatsApp chats (individuals and groups), ordered by " +
    "most recent activity.",
  {
    limit: z
      .number()
      .int()
      .min(1)
      .max(200)
      .default(20)
      .describe("Maximum number of chats to return (default 20)."),
    unread_only: z
      .boolean()
      .default(false)
      .describe("If true, only return chats that have unread messages."),
  },
  async ({ limit, unread_only }) => {
    try {
      const client = await whatsapp.getReady();
      let chats = await client.getChats();
      if (unread_only) chats = chats.filter((c) => c.unreadCount > 0);
      const result = chats.slice(0, limit).map((c) => ({
        id: c.id._serialized,
        name: c.name,
        isGroup: c.isGroup,
        unreadCount: c.unreadCount,
        lastMessageAt: formatTimestamp(c.timestamp),
        lastMessage: c.lastMessage?.body ?? null,
      }));
      return json({ count: result.length, chats: result });
    } catch (err) {
      return errorResult(err);
    }
  }
);

server.tool(
  "search_contacts",
  "Search your WhatsApp contacts by name or phone number. Useful for finding " +
    "the chat id to send a message to.",
  {
    query: z.string().min(1).describe("Name or partial phone number to search for."),
    limit: z.number().int().min(1).max(100).default(20),
  },
  async ({ query, limit }) => {
    try {
      const client = await whatsapp.getReady();
      const lower = query.toLowerCase();
      const contacts = await client.getContacts();
      const matches = contacts
        .filter((c) => {
          if (!c.isMyContact) return false;
          const name = (c.name ?? c.pushname ?? "").toLowerCase();
          const number = c.number ?? "";
          return name.includes(lower) || number.includes(query.replace(/[^\d]/g, ""));
        })
        .slice(0, limit)
        .map((c) => ({
          id: c.id._serialized,
          name: c.name ?? c.pushname ?? null,
          number: c.number ?? null,
        }));
      return json({ count: matches.length, contacts: matches });
    } catch (err) {
      return errorResult(err);
    }
  }
);

server.tool(
  "get_messages",
  "Fetch recent messages from a specific chat. Identify the chat by phone " +
    "number, contact/group name, or full chat id.",
  {
    chat: z
      .string()
      .min(1)
      .describe("Phone number, contact/group name, or chat id (e.g. 15551234567@c.us)."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .describe("Number of most recent messages to fetch (default 20)."),
  },
  async ({ chat, limit }) => {
    try {
      const client = await whatsapp.getReady();
      const chatId = await resolveChatId(client, chat);
      const chatObj = await client.getChatById(chatId);
      const messages = await chatObj.fetchMessages({ limit });
      const result = messages.map((m) => ({
        id: m.id?._serialized ?? null,
        from: m.from,
        to: m.to,
        fromMe: m.fromMe,
        author: m.author ?? null, // sender in a group
        body: m.body,
        type: m.type,
        hasMedia: m.hasMedia,
        timestamp: formatTimestamp(m.timestamp),
      }));
      return json({
        chatId,
        chatName: chatObj.name,
        count: result.length,
        messages: result,
      });
    } catch (err) {
      return errorResult(err);
    }
  }
);

// ---------------------------------------------------------------------------
// Write tools
// ---------------------------------------------------------------------------

server.tool(
  "send_message",
  "Send a text message to a WhatsApp contact or group. Identify the recipient " +
    "by phone number, exact contact/group name, or full chat id.",
  {
    to: z
      .string()
      .min(1)
      .describe("Phone number, contact/group name, or chat id (e.g. 15551234567@c.us)."),
    message: z.string().min(1).describe("The text message to send."),
  },
  async ({ to, message }) => {
    try {
      const client = await whatsapp.getReady();
      const chatId = await resolveChatId(client, to);
      const sent = await client.sendMessage(chatId, message);
      return json({
        success: true,
        chatId,
        messageId: sent.id?._serialized ?? null,
        timestamp: formatTimestamp(sent.timestamp),
      });
    } catch (err) {
      return errorResult(err);
    }
  }
);

server.tool(
  "send_media",
  "Send a file (image, video, document, or audio) to a WhatsApp contact or " +
    "group from a local file path, with an optional caption.",
  {
    to: z
      .string()
      .min(1)
      .describe("Phone number, contact/group name, or chat id."),
    file_path: z
      .string()
      .min(1)
      .describe("Absolute path to a local file to send."),
    caption: z.string().optional().describe("Optional caption to attach to the media."),
  },
  async ({ to, file_path, caption }) => {
    try {
      const client = await whatsapp.getReady();
      const chatId = await resolveChatId(client, to);
      const media = MessageMedia.fromFilePath(file_path);
      const sent = await client.sendMessage(chatId, media, { caption });
      return json({
        success: true,
        chatId,
        messageId: sent.id?._serialized ?? null,
        timestamp: formatTimestamp(sent.timestamp),
      });
    } catch (err) {
      return errorResult(err);
    }
  }
);

server.tool(
  "mark_chat_read",
  "Mark a chat as read (clear its unread badge).",
  {
    chat: z.string().min(1).describe("Phone number, contact/group name, or chat id."),
  },
  async ({ chat }) => {
    try {
      const client = await whatsapp.getReady();
      const chatId = await resolveChatId(client, chat);
      const chatObj = await client.getChatById(chatId);
      await chatObj.sendSeen();
      return json({ success: true, chatId });
    } catch (err) {
      return errorResult(err);
    }
  }
);

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

async function main() {
  // Begin linking in the background so the QR is ready when first asked for.
  whatsapp.startInit();

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[whatsapp-mcp] server started (stdio).");
}

main().catch((err) => {
  console.error("[whatsapp-mcp] fatal:", err);
  process.exit(1);
});

process.on("SIGINT", async () => {
  await whatsapp.destroy();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  await whatsapp.destroy();
  process.exit(0);
});
