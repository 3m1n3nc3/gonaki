/** Messages between the isolated app tab, which runs the Fiber node, and the JoyID wallet tab, which signs. */

export interface ScriptJson {
  code_hash: string;
  hash_type: string;
  args: string;
}

export interface CellDepJson {
  dep_type: string;
  out_point: { tx_hash: string; index: string };
}

export interface WalletInfo {
  type: "wallet";
  address: string;
  balance: string;
  lock: ScriptJson;
  cellDeps: CellDepJson[];
}

export type TxJson = any;

type Message =
  | WalletInfo
  | { type: "hello" }
  | { type: "sign"; id: string; tx: TxJson }
  | { type: "sign-seen"; id: string }
  | { type: "signed"; id: string; tx: TxJson }
  | { type: "sign-error"; id: string; error: string };

const CHANNEL = "gonaki-wallet";
const RESEND_MS = 3000;
const SIGN_TIMEOUT_MS = 10 * 60 * 1000;

export const randomHex = (bytes = 32) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The app side: learns which wallet is connected and asks it to sign funding transactions. */
export class WalletBridge {
  private channel = new BroadcastChannel(CHANNEL);
  wallet: WalletInfo | null = null;

  constructor(onWallet: (wallet: WalletInfo) => void) {
    this.channel.addEventListener("message", (event: MessageEvent<Message>) => {
      if (event.data.type === "wallet") {
        this.wallet = event.data;
        onWallet(event.data);
      }
    });
    this.channel.postMessage({ type: "hello" } satisfies Message);
  }

  /** Resends until the wallet tab answers, because phones pause background tabs and drop messages. */
  sign(tx: TxJson, onSeen?: () => void): Promise<TxJson> {
    const id = randomHex(16);

    return new Promise((resolve, reject) => {
      const send = () => this.channel.postMessage({ type: "sign", id, tx } satisfies Message);
      const timer = setInterval(send, RESEND_MS);
      const timeout = setTimeout(() => {
        done();
        reject(new Error("The wallet tab did not answer. Open it and try again."));
      }, SIGN_TIMEOUT_MS);
      const done = () => {
        clearInterval(timer);
        clearTimeout(timeout);
        this.channel.removeEventListener("message", listener);
      };
      const listener = (event: MessageEvent<Message>) => {
        const data = event.data;
        if (!("id" in data) || data.id !== id) return;
        if (data.type === "sign-seen") onSeen?.();
        if (data.type === "signed") {
          done();
          resolve(data.tx);
        }
        if (data.type === "sign-error") {
          done();
          reject(new Error(data.error));
        }
      };

      this.channel.addEventListener("message", listener);
      send();
    });
  }

  close() {
    this.channel.close();
  }
}

/** The wallet side: announces the connected wallet, shows each sign request once, and repeats its answer to resends. */
export class WalletTab {
  private channel = new BroadcastChannel(CHANNEL);
  private answers = new Map<string, Message | null>();
  info: WalletInfo | null = null;

  constructor(private onRequest: (id: string, tx: TxJson) => void) {
    this.channel.addEventListener("message", (event: MessageEvent<Message>) => {
      const data = event.data;
      if (data.type === "hello" && this.info) this.channel.postMessage(this.info);
      if (data.type !== "sign") return;

      const answer = this.answers.get(data.id);
      if (answer) this.channel.postMessage(answer);
      if (this.answers.has(data.id)) return;

      this.answers.set(data.id, null);
      this.channel.postMessage({ type: "sign-seen", id: data.id } satisfies Message);
      this.onRequest(data.id, data.tx);
    });
  }

  announce(info: WalletInfo) {
    this.info = info;
    this.channel.postMessage(info);
  }

  signed(id: string, tx: TxJson) {
    this.answer({ type: "signed", id, tx });
  }

  failed(id: string, error: string) {
    this.answer({ type: "sign-error", id, error });
  }

  private answer(message: Message & { id: string }) {
    this.answers.set(message.id, message);
    this.channel.postMessage(message);
  }
}
