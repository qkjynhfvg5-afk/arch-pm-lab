import wwebjs from "whatsapp-web.js";

const { Client } = wwebjs;
type WAClient = InstanceType<typeof Client>;

/**
 * Resolve a user-supplied recipient into a WhatsApp chat id (`...@c.us` for
 * individuals, `...@g.us` for groups).
 *
 * Accepts:
 *  - a full serialized id ("123456@c.us", "123-456@g.us")
 *  - a phone number in any common format ("+1 (555) 123-4567", "15551234567")
 *  - a contact / group display name (resolved via a case-insensitive search)
 */
export async function resolveChatId(client: WAClient, recipient: string): Promise<string> {
  const value = recipient.trim();
  if (!value) throw new Error("Recipient is empty.");

  // Already a serialized id.
  if (value.endsWith("@c.us") || value.endsWith("@g.us")) return value;

  // Looks like a phone number.
  const digits = value.replace(/[^\d]/g, "");
  if (digits.length >= 7 && /^[+()\-.\s\d]+$/.test(value)) {
    const numberId = await client.getNumberId(digits);
    if (!numberId) {
      throw new Error(
        `The number ${value} is not registered on WhatsApp (or could not be reached).`
      );
    }
    return numberId._serialized;
  }

  // Treat as a display name — search contacts and group chats.
  const lower = value.toLowerCase();

  const contacts = await client.getContacts();
  const contactMatch = contacts.find((c) => {
    const name = (c.name ?? c.pushname ?? "").toLowerCase();
    return c.isMyContact && name === lower;
  });
  if (contactMatch) return contactMatch.id._serialized;

  const chats = await client.getChats();
  const chatMatch = chats.find((c) => (c.name ?? "").toLowerCase() === lower);
  if (chatMatch) return chatMatch.id._serialized;

  // Fall back to a fuzzy "contains" match if there's exactly one.
  const fuzzy = contacts.filter(
    (c) => c.isMyContact && (c.name ?? c.pushname ?? "").toLowerCase().includes(lower)
  );
  if (fuzzy.length === 1) return fuzzy[0].id._serialized;

  throw new Error(
    `Could not resolve recipient "${recipient}". Pass a phone number, a full ` +
      `chat id (e.g. 15551234567@c.us), or an exact contact/group name. ` +
      (fuzzy.length > 1
        ? `Multiple contacts matched: ${fuzzy
            .slice(0, 5)
            .map((c) => c.name ?? c.pushname)
            .join(", ")}.`
        : "")
  );
}

/** Format a unix-seconds timestamp as an ISO string. */
export function formatTimestamp(ts: number | undefined): string | null {
  if (!ts) return null;
  return new Date(ts * 1000).toISOString();
}
