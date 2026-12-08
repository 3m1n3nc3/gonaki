import { CKB_RPC_URL, sleep } from "../util";
import type { WalletBridge, WalletInfo } from "./bridge";
import { randomHex } from "./bridge";

const SHANNONS_PER_CKB = 100_000_000;
const PAYMENT_WAIT_MS = 60_000;
const FUNDING_FEE_RATE = "0xfa0";
const CLOSE_FEE_RATE = "0x3fc";

/** Channel states before the funding transaction is submitted, which can be abandoned safely. */
const UNFUNDED = ["NegotiatingFunding", "CollaboratingFundingTx", "SigningCommitment", "AwaitingTxSignatures"];

export interface ChannelView {
  id: string;
  state: string;
  ready: boolean;
  opening: boolean;
  unfunded: boolean;
  localCkb: number;
  remoteCkb: number;
}

export interface PaymentResult {
  /** Pending means the payment left this node but its outcome could not be read yet. */
  status: "Success" | "Failed" | "Pending";
  ms: number;
  error?: string;
}

interface FiberWasm {
  getDefaultConfig(network: "testnet" | "mainnet", ckbRpcUrl: string): string;
  start(config: string, key: Uint8Array, ckb?: Uint8Array, spec?: string, level?: string, prefix?: string): Promise<void>;
  invokeCommand(name: string, args?: unknown[]): Promise<any>;
}

interface RawChannel {
  channel_id: string;
  state: { state_name: string };
  local_balance: string;
  remote_balance: string;
}
const hexBytes = (hex: string) => new Uint8Array(hex.match(/../g)!.map((b) => parseInt(b, 16)));
const toCkb = (hex: string) => Number(BigInt(hex)) / SHANNONS_PER_CKB;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

/**
 * The customer's own non-custodial Fiber node, running in this tab as WebAssembly.
 * It holds no CKB key: channels are funded by the customer's wallet, which signs in the JoyID tab.
 * Each signed-in user gets their own node key, so people sharing a phone never share a channel.
 */
export class InAppFiber {
  private static starting: Promise<InAppFiber> | null = null;
  pubkey = "";

  private constructor(private fiber: FiberWasm, private gonakiPubkey: string, private gonakiPeer: string, private channelKey: string) {}

  static get(userId: number, gonakiPubkey: string, gonakiPeer: string): Promise<InAppFiber> {
    InAppFiber.starting ??= InAppFiber.start(userId, gonakiPubkey, gonakiPeer).catch((error) => {
      InAppFiber.starting = null;
      throw error;
    });

    return InAppFiber.starting;
  }

  private static async start(userId: number, gonakiPubkey: string, gonakiPeer: string): Promise<InAppFiber> {
    if (!crossOriginIsolated) throw new Error("This browser can't run the Fiber wallet here. Try Chrome or Safari.");

    const keyName = `gonaki.fiberkey.${userId}`;
    let key = stored(keyName);
    if (!key) {
      key = randomHex();
      store(keyName, key);
    }

    const url = "/fiber-js.js";
    const { Fiber } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
    const fiber: FiberWasm = new Fiber();
    const config = fiber
      .getDefaultConfig("testnet", CKB_RPC_URL)
      .replace(/bootnode_addrs:\n(\s+- .*\n)+/, "bootnode_addrs: []\n")
      .replace("announce_listening_addr: true", "announce_listening_addr: false");
    await fiber.start(config, hexBytes(key), undefined, undefined, "error", `/gonaki-${key.slice(0, 8)}`);

    const node = new InAppFiber(fiber, gonakiPubkey, gonakiPeer, `gonaki.channel.${userId}`);
    node.pubkey = (await node.rpc("node_info")).pubkey;
    await node.ensureConnected();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) node.ensureConnected().catch(() => {});
    });

    return node;
  }

  rpc(method: string, params?: object) {
    return this.fiber.invokeCommand(method, params === undefined ? [] : [params]);
  }

  /** Reconnects to Gonaki's node, which mobile browsers drop whenever the tab goes to the background. */
  async ensureConnected(): Promise<boolean> {
    const connected = async () =>
      (await this.rpc("list_peers", {})).peers.some((p: { pubkey: string }) => p.pubkey === this.gonakiPubkey);

    if (await connected()) return true;
    await this.rpc("connect_peer", { address: this.gonakiPeer }).catch(() => {});
    for (let i = 0; i < 15; i++) {
      await sleep(1000);
      if (await connected()) return true;
    }

    return false;
  }

  /** The channel with Gonaki: the one this tab opened, else any ready or still-opening one. */
  async channel(): Promise<ChannelView | null> {
    const channels: RawChannel[] = (await this.rpc("list_channels", { pubkey: this.gonakiPubkey, include_closed: true })).channels;
    const saved = stored(this.channelKey);
    const pick =
      channels.find((c) => c.channel_id === saved && c.state.state_name !== "Closed") ??
      channels.find((c) => c.state.state_name === "ChannelReady") ??
      channels.find((c) => c.state.state_name !== "Closed");

    if (!pick) return null;

    const state = pick.state.state_name;

    return {
      id: pick.channel_id,
      state,
      ready: state === "ChannelReady",
      opening: UNFUNDED.includes(state) || state === "AwaitingChannelReady",
      unfunded: UNFUNDED.includes(state),
      localCkb: toCkb(pick.local_balance),
      remoteCkb: toCkb(pick.remote_balance),
    };
  }

  /** Builds the funding transaction, has the wallet tab sign it unchanged, and submits it. */
  async openChannel(amountCkb: number, wallet: WalletInfo, bridge: WalletBridge, onSeen?: () => void): Promise<string> {
    if (!(await this.ensureConnected())) throw new Error("Gonaki payments can't be reached right now. Try again in a moment.");

    const opened = await this.rpc("open_channel_with_external_funding", {
      pubkey: this.gonakiPubkey,
      funding_amount: "0x" + (BigInt(Math.floor(amountCkb)) * BigInt(SHANNONS_PER_CKB)).toString(16),
      public: false,
      funding_lock_script: wallet.lock,
      shutdown_script: wallet.lock,
      funding_lock_script_cell_deps: wallet.cellDeps,
      funding_fee_rate: FUNDING_FEE_RATE,
    });
    store(this.channelKey, opened.channel_id);

    try {
      const signed = await bridge.sign(opened.unsigned_funding_tx, onSeen);
      await this.rpc("submit_signed_funding_tx", { channel_id: opened.channel_id, signed_funding_tx: signed });
    } catch (error) {
      await this.abandon(opened.channel_id);
      throw error;
    }

    return opened.channel_id;
  }

  /** Drops a channel whose funding was never submitted, so a new one can be opened. */
  async abandon(channelId: string) {
    await this.rpc("abandon_channel", { channel_id: channelId }).catch(() => {});
    if (stored(this.channelKey) === channelId) store(this.channelKey, null);
  }

  async payInvoice(invoice: string): Promise<PaymentResult> {
    await this.ensureConnected();

    const started = performance.now();
    let payment = await this.rpc("send_payment", { invoice });
    while (!["Success", "Failed"].includes(payment.status) && performance.now() - started < PAYMENT_WAIT_MS) {
      await sleep(20);
      payment = await this.rpc("get_payment", { payment_hash: payment.payment_hash }).catch(() => payment);
    }

    const status = ["Success", "Failed"].includes(payment.status) ? payment.status : "Pending";

    return { status, ms: Math.round(performance.now() - started), error: payment.failed_error ?? undefined };
  }

  /** Cooperative close: the unspent balance goes back to the wallet that funded the channel. */
  async close(channelId: string, closeScript?: object) {
    await this.ensureConnected();
    await this.rpc("shutdown_channel", { channel_id: channelId, close_script: closeScript, fee_rate: CLOSE_FEE_RATE });
  }
}
