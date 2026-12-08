"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorNote } from "@/components/Screen";
import { WalletTab, type TxJson, type WalletInfo } from "@/lib/fiber/bridge";
import { useLang } from "@/lib/i18n";
import { useAction } from "@/lib/useAction";
import { CKB_RPC_URL, errorText } from "@/lib/util";

const FAUCET = "https://faucet.nervos.org/";

type Ccc = (typeof import("@ckb-ccc/core"))["ccc"];
type Signer = InstanceType<(typeof import("@ckb-ccc/joy-id"))["JoyId"]["CkbSigner"]>;

interface Wallet {
  ccc: Ccc;
  transformers: (typeof import("@ckb-ccc/core/advanced"))["JsonRpcTransformers"];
  signer: Signer;
}

/** Loads CCC and the JoyID signer in the browser only. */
async function loadWallet(): Promise<Wallet> {
  const [{ ccc }, { JsonRpcTransformers }, { JoyId }] = await Promise.all([
    import("@ckb-ccc/core"),
    import("@ckb-ccc/core/advanced"),
    import("@ckb-ccc/joy-id"),
  ]);
  const client = new ccc.ClientPublicTestnet({ url: CKB_RPC_URL });
  const signer = new JoyId.CkbSigner(client, "Gonaki", `${location.origin}/icon-192.png`);

  return { ccc, transformers: JsonRpcTransformers, signer };
}

async function walletInfo({ ccc, signer }: Wallet): Promise<WalletInfo> {
  const address = await signer.getAddressObj();
  const known = await signer.client.getKnownScript(ccc.KnownScript.JoyId);
  const balance = ccc.fixedPointToString(await signer.getBalance());

  return {
    type: "wallet",
    address: address.toString(),
    balance,
    lock: { code_hash: address.script.codeHash, hash_type: address.script.hashType, args: address.script.args },
    cellDeps: known.cellDeps.map(({ cellDep }) => ({
      dep_type: cellDep.depType === "depGroup" ? "dep_group" : "code",
      out_point: { tx_hash: cellDep.outPoint.txHash, index: ccc.numToHex(cellDep.outPoint.index) },
    })),
  };
}

/**
 * The wallet tab. JoyID signs in a popup, which the isolated app tab can't open, so the app sends
 * channel funding transactions here to be signed without changing them.
 */
export default function JoyIdTab() {
  const { t } = useLang();
  const wallet = useRef<Wallet | null>(null);
  const tab = useRef<WalletTab | null>(null);
  const [info, setInfo] = useState<WalletInfo | null>(null);
  const [request, setRequest] = useState<{ id: string; tx: TxJson } | null>(null);
  const [ready, setReady] = useState(false);
  const { busy, error, note: status, setNote: setStatus, setError, run } = useAction();

  const announce = async () => {
    const loaded = wallet.current!;
    if (!(await loaded.signer.isConnected())) return;

    const next = await walletInfo(loaded);
    setInfo(next);
    tab.current?.announce(next);
  };

  useEffect(() => {
    tab.current = new WalletTab((id, tx) => {
      setRequest({ id, tx });
      setStatus(null);
    });
    loadWallet()
      .then((loaded) => {
        wallet.current = loaded;
        setReady(true);

        return announce();
      })
      .catch((e) => setError(errorText(e)));

    const onVisible = () => {
      if (!document.hidden && tab.current?.info) tab.current.announce(tab.current.info);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const connect = () => run(async () => {
    if (!info) await wallet.current!.signer.connect();
    await announce();
  });

  const sign = () => run(async () => {
    const { ccc, transformers, signer } = wallet.current!;
    const current = request!;
    setRequest(null);

    try {
      const tx = ccc.Transaction.from(transformers.transactionTo(current.tx));
      const hash = tx.hash();
      const signed = await signer.signOnlyTransaction(tx);
      if (signed.hash() !== hash) throw new Error("Your wallet changed the payment while signing it, so it can't be used. Try again.");

      tab.current!.signed(current.id, transformers.transactionFrom(signed));
      setStatus(t("signedGoBack"));
    } catch (e) {
      tab.current!.failed(current.id, errorText(e));
      throw e;
    }
  });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col gap-4 px-5 py-6">
      <h1 className="m-0 text-xl font-extrabold tracking-tight">{t("walletTabTitle")}</h1>
      <p className="m-0 text-[15px] leading-relaxed text-muted">{t("walletTabNote")}</p>

      <div className="panel">
        {info ? (
          <>
            <span className="truncate font-mono text-xs text-muted">{info.address}</span>
            <span className="text-2xl font-extrabold">{Number(info.balance).toLocaleString("en-NG", { maximumFractionDigits: 2 })} CKB</span>
            <a href={FAUCET} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold">{t("testnetFaucet")}</a>
          </>
        ) : (
          <span className="text-[13px] text-muted">{t("connectWalletNote")}</span>
        )}
        <button className="btn-ghost bg-page" disabled={busy || !ready} onClick={connect}>
          {info ? t("refresh") : t("connectJoyId")}
        </button>
      </div>

      {request && (
        <div className="panel bg-weakening-soft">
          <span className="font-bold">{t("signRequest")}</span>
          <span className="text-sm">{t("signRequestNote")}</span>
          <button className="btn" disabled={busy} onClick={sign}>{t("signWithJoyId")}</button>
        </div>
      )}
      {!request && info && !status && <p className="m-0 text-sm text-muted">{t("nothingToSign")}</p>}
      {status && <p role="status" className="m-0 rounded-xl bg-healthy-soft px-3.5 py-3 text-sm text-[#1A4D2C]">{status}</p>}
      <ErrorNote message={error} />
    </div>
  );
}
