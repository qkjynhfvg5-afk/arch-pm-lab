#!/usr/bin/env node
/**
 * Interactive one-time login helper.
 *
 * Run `npm run login`, scan the QR code with your phone
 * (WhatsApp → Settings → Linked Devices → Link a Device), and the session is
 * saved to disk. After that the MCP server reconnects automatically.
 */
import qrcode from "qrcode-terminal";
import { whatsapp } from "./client.js";

async function main() {
  console.error("Starting WhatsApp login… this may take a few seconds.\n");
  whatsapp.startInit();

  let lastQr: string | null = null;
  const deadline = Date.now() + 5 * 60_000; // 5 minutes to scan

  while (Date.now() < deadline) {
    const status = whatsapp.getStatus();

    if (status.state === "qr" && status.qr && status.qr !== lastQr) {
      lastQr = status.qr;
      console.clear();
      console.error(
        "Scan this QR code in WhatsApp → Settings → Linked Devices → Link a Device:\n"
      );
      qrcode.generate(status.qr, { small: true });
    }

    if (status.state === "ready") {
      console.error(`\n✅ Linked successfully as ${status.me?.pushname ?? "(unknown)"}.`);
      console.error("Session saved. You can now start the MCP server with `npm start`.");
      await whatsapp.destroy();
      process.exit(0);
    }

    if (status.state === "auth_failure") {
      console.error(`\n❌ Authentication failed: ${status.lastError}`);
      await whatsapp.destroy();
      process.exit(1);
    }

    await new Promise((r) => setTimeout(r, 500));
  }

  console.error("\n⏱️  Timed out waiting for the QR scan. Please run `npm run login` again.");
  await whatsapp.destroy();
  process.exit(1);
}

main().catch((err) => {
  console.error("Login failed:", err);
  process.exit(1);
});
