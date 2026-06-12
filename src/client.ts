import { fileURLToPath } from "node:url";
import path from "node:path";
import wwebjs from "whatsapp-web.js";

const { Client, LocalAuth } = wwebjs;
type WAClient = InstanceType<typeof Client>;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Persist the WhatsApp Web session here so you only scan the QR once.
// Override with WHATSAPP_SESSION_PATH if you want to store it elsewhere.
const SESSION_PATH =
  process.env.WHATSAPP_SESSION_PATH ?? path.resolve(__dirname, "..", ".wwebjs_auth");

export type ConnectionState =
  | "uninitialized"
  | "initializing"
  | "qr" // waiting for QR scan
  | "authenticated"
  | "ready"
  | "disconnected"
  | "auth_failure";

interface ClientStatus {
  state: ConnectionState;
  qr: string | null; // latest QR string (raw), if waiting for scan
  lastError: string | null;
  me: { id: string; pushname: string } | null;
}

// All logging goes to stderr — stdout is reserved for the MCP JSON-RPC stream.
function log(...args: unknown[]) {
  console.error("[whatsapp-mcp]", ...args);
}

/**
 * Singleton wrapper around a whatsapp-web.js client.
 *
 * The client is created lazily on the first call to `get()`. The session is
 * persisted to disk via LocalAuth, so after the initial QR scan the client
 * reconnects automatically on subsequent runs.
 */
class WhatsAppManager {
  private client: WAClient | null = null;
  private initPromise: Promise<void> | null = null;
  private status: ClientStatus = {
    state: "uninitialized",
    qr: null,
    lastError: null,
    me: null,
  };

  getStatus(): ClientStatus {
    return { ...this.status };
  }

  /** Kick off initialization without waiting for the client to become ready. */
  startInit(): void {
    if (this.initPromise) return;
    this.initPromise = this.initialize();
    this.initPromise.catch((err) => {
      this.status.state = "auth_failure";
      this.status.lastError = err instanceof Error ? err.message : String(err);
      log("initialization failed:", this.status.lastError);
    });
  }

  /**
   * Return a client that has reached the "ready" state, initializing if needed.
   * Rejects with a clear message if the client is waiting for a QR scan.
   */
  async getReady(timeoutMs = 60_000): Promise<WAClient> {
    this.startInit();
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (this.status.state === "ready" && this.client) return this.client;
      if (this.status.state === "qr") {
        throw new Error(
          "WhatsApp is not linked yet. Run `npm run login` (or call the " +
            "`get_login_qr` tool) and scan the QR code with your phone " +
            "(WhatsApp → Settings → Linked Devices → Link a Device)."
        );
      }
      if (this.status.state === "auth_failure") {
        throw new Error(
          `WhatsApp authentication failed: ${this.status.lastError ?? "unknown error"}`
        );
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(
      `Timed out after ${timeoutMs}ms waiting for WhatsApp to become ready ` +
        `(current state: ${this.status.state}).`
    );
  }

  private initialize(): Promise<void> {
    this.status.state = "initializing";
    log("initializing client; session path:", SESSION_PATH);

    const client = new Client({
      authStrategy: new LocalAuth({ dataPath: SESSION_PATH }),
      puppeteer: {
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
        ],
      },
    });

    client.on("qr", (qr) => {
      this.status.state = "qr";
      this.status.qr = qr;
      log("QR code received — scan it to link this device.");
    });

    client.on("authenticated", () => {
      this.status.state = "authenticated";
      this.status.qr = null;
      log("authenticated.");
    });

    client.on("auth_failure", (msg) => {
      this.status.state = "auth_failure";
      this.status.lastError = String(msg);
      log("auth failure:", msg);
    });

    client.on("ready", () => {
      this.status.state = "ready";
      this.status.qr = null;
      const info = client.info;
      this.status.me = info
        ? { id: info.wid?._serialized ?? "", pushname: info.pushname ?? "" }
        : null;
      log("client ready as", this.status.me?.pushname ?? "(unknown)");
    });

    client.on("disconnected", (reason) => {
      this.status.state = "disconnected";
      this.status.lastError = String(reason);
      log("disconnected:", reason);
    });

    this.client = client;
    return client.initialize();
  }

  async destroy(): Promise<void> {
    if (this.client) {
      try {
        await this.client.destroy();
      } catch {
        // ignore teardown errors
      }
    }
    this.client = null;
    this.initPromise = null;
    this.status = {
      state: "uninitialized",
      qr: null,
      lastError: null,
      me: null,
    };
  }
}

export const whatsapp = new WhatsAppManager();
export { SESSION_PATH };
