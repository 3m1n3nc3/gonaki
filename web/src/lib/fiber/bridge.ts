import { errorText } from "@/lib/util";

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

/** What wallet tabs post. Each carries `from`, the posting tab's open time, so tabs can tell which is newest. */
type TabMessage =
  | WalletInfo
  | { type: "tab-opened" }
  | { type: "tab-busy" }
  | { type: "sign-seen"; id: string }
  | { type: "signed"; id: string; tx: TxJson }
  | { type: "sign-error"; id: string; error: string };

type Message =
  | { type: "hello" }
  | { type: "sign"; id: string; tx: TxJson }
  | { type: "answer-ack"; id: string }
  | { type: "dismiss" }
  | (TabMessage & { from?: number });

const CHANNEL = "gonaki-wallet";
const RESEND_MS = 3000;
const SIGN_TIMEOUT_MS = 10 * 60 * 1000;
const CLOSE_DELAY_MS = 1200;
const WALLET_PAGE = "/joyid/";

/** Why the app opened the wallet tab, which tells the tab to close itself once that is done. */
export type WalletPurpose = "connect" | "sign";

export interface SignRequest {
  id: string;
  tx: TxJson;
}

export const randomHex = (bytes = 32) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The app side: learns which wallet is connected and asks it to sign funding transactions. */
export class WalletBridge {
  private channel = new BroadcastChannel(CHANNEL);
  private expectingSign = false;
  wallet: WalletInfo | null = null;

  constructor(onWallet: (wallet: WalletInfo) => void) {
    this.channel.addEventListener("message", (event: MessageEvent<Message>) => {
      const data = event.data;
      if (data.type === "wallet") {
        this.wallet = data;
        onWallet(data);
      }
      if (data.type === "signed" || data.type === "sign-error") {
        this.channel.postMessage({ type: "answer-ack", id: data.id } satisfies Message);
      }
      if (data.type === "tab-opened" && !this.expectingSign) this.channel.postMessage({ type: "dismiss" } satisfies Message);
    });
    this.channel.postMessage({ type: "hello" } satisfies Message);
  }

  /** Resends until the wallet tab answers, because phones pause background tabs and drop messages. */
  sign(tx: TxJson, onSeen?: () => void): Promise<TxJson> {
    const id = randomHex(16);
    this.expectingSign = true;

    return new Promise((resolve, reject) => {
      const send = () => this.channel.postMessage({ type: "sign", id, tx } satisfies Message);
      const timer = setInterval(send, RESEND_MS);
      const timeout = setTimeout(() => {
        done();
        reject(new Error("The wallet tab didn't answer. Open it and try again."));
      }, SIGN_TIMEOUT_MS);
      const done = () => {
        this.expectingSign = false;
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

  /** Opens a fresh wallet tab, which closes itself once its purpose is done. It must run inside a tap, before any await, or the browser blocks it. */
  openTab(purpose?: WalletPurpose) {
    if (purpose === "sign") this.expectingSign = true;
    window.open(purpose ? `${WALLET_PAGE}?for=${purpose}` : WALLET_PAGE, "_blank");
  }

  /** Lets a wallet tab opened for signing close when no request reached it. */
  dismissTab() {
    this.expectingSign = false;
    this.channel.postMessage({ type: "dismiss" } satisfies Message);
  }

  close() {
    this.channel.close();
  }
}

/**
 * The wallet side: announces the connected wallet, shows each sign request once, and repeats its answer to resends.
 * Only the newest wallet tab takes requests. An older tab retires when it hears a newer one, unless it is signing
 * or waiting for the app to confirm an answer, in which case the newer tab retires instead.
 * A tab the app opened closes itself once its purpose is done.
 */
export class WalletTab {
  private channel = new BroadcastChannel(CHANNEL);
  private answers = new Map<string, TabMessage | null>();
  private unconfirmed = new Set<string>();
  private resender: ReturnType<typeof setInterval> | null = null;
  private openedAt = Date.now() + Math.random();
  private retired = false;
  private signing = false;
  private shown: string | null = null;
  readonly purpose: WalletPurpose | null;
  info: WalletInfo | null = null;

  constructor(private onRequest: (request: SignRequest | null) => void, private onRetire: () => void) {
    const wanted = new URLSearchParams(location.search).get("for");
    this.purpose = wanted === "connect" || wanted === "sign" ? wanted : null;

    this.channel.addEventListener("message", (event: MessageEvent<Message>) => this.receive(event.data));
    this.post({ type: "tab-opened" });
  }

  announce(info: WalletInfo) {
    this.info = info;
    if (this.retired) return;

    this.post(info);
    if (this.purpose === "connect") this.closeSoon();
  }

  /** Runs the signer for a request and sends its result, or its error, to the app. */
  async sign(id: string, signer: () => Promise<TxJson>) {
    this.signing = true;
    this.show(null);

    try {
      this.answer({ type: "signed", id, tx: await signer() });
    } catch (e) {
      this.answer({ type: "sign-error", id, error: errorText(e) });
      throw e;
    } finally {
      this.signing = false;
    }
  }

  close() {
    this.stopResending();
    this.channel.close();
  }

  private receive(data: Message) {
    if (this.isOtherTab(data)) this.hearTab(data);
    if (this.retired) return;

    if (data.type === "hello" && this.info) this.post(this.info);
    if (data.type === "dismiss" && this.purpose === "sign" && this.answers.size === 0) window.close();
    if (data.type === "answer-ack" && this.unconfirmed.delete(data.id)) this.confirmed();
    if (data.type !== "sign") return;

    const answer = this.answers.get(data.id);
    if (answer) this.post(answer);
    if (this.answers.has(data.id)) return;

    this.answers.set(data.id, null);
    this.post({ type: "sign-seen", id: data.id });
    this.show({ id: data.id, tx: data.tx });
  }

  private isOtherTab(data: Message): data is TabMessage & { from: number } {
    return "from" in data && data.from !== undefined && data.from !== this.openedAt;
  }

  /** Keeps answers other tabs gave, and settles which tab is the one that takes requests. */
  private hearTab(data: TabMessage & { from: number }) {
    if (data.type === "signed" || data.type === "sign-error") {
      if (!this.answers.get(data.id)) this.answers.set(data.id, data);
      if (this.shown === data.id) this.show(null);
    }

    const busy = this.signing || this.unconfirmed.size > 0;
    if (this.retired || (data.type !== "tab-busy" && data.from < this.openedAt)) return;

    if (!busy) this.retire();
    else if (data.type !== "tab-busy") this.post({ type: "tab-busy" });
  }

  private show(request: SignRequest | null) {
    this.shown = request?.id ?? null;
    this.onRequest(request);
  }

  private retire() {
    this.retired = true;
    this.show(null);
    this.onRetire();
    window.close();
  }

  private closeSoon() {
    setTimeout(() => window.close(), CLOSE_DELAY_MS);
  }

  /** Posts an answer, and keeps posting it until the app confirms it, since either tab may be paused when it is sent. */
  private answer(message: TabMessage & { id: string }) {
    this.answers.set(message.id, message);
    this.unconfirmed.add(message.id);
    this.post(message);

    this.resender ??= setInterval(() => this.unconfirmed.forEach((id) => this.post(this.answers.get(id)!)), RESEND_MS);
  }

  private confirmed() {
    if (this.unconfirmed.size > 0) return;

    this.stopResending();
    if (this.purpose === "sign") this.closeSoon();
  }

  private stopResending() {
    if (this.resender) clearInterval(this.resender);
    this.resender = null;
  }

  private post(message: TabMessage) {
    this.channel.postMessage({ ...message, from: this.openedAt } satisfies Message);
  }
}
