"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { WalletBridge, type WalletInfo } from "./fiber/bridge";
import { InAppFiber, type ChannelView } from "./fiber/node";
import type { AppConfig, User } from "./types";
import { errorText } from "./util";

interface AppState {
  config: AppConfig | null;
  user: User | null;
  setUser: (user: User | null) => void;
  /** Signs out and reloads, which stops this user's Fiber node. */
  signOut: () => void;
  fiber: InAppFiber | null;
  fiberError: string | null;
  channel: ChannelView | null;
  refreshChannel: () => Promise<void>;
  wallet: WalletInfo | null;
  bridge: WalletBridge | null;
  toNaira: (ckb: number) => number;
}

const Context = createContext<AppState | null>(null);

/**
 * Loads the signed-in user and app config, and starts the in-app Fiber node once there is a user.
 * The node's public key is saved as the user's wallet so refunds and bonuses reach their channel.
 * Pages that take no payments, such as the admin, pass node={false}.
 */
export function AppProvider({ children, node = true }: { children: ReactNode; node?: boolean }) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [fiber, setFiber] = useState<InAppFiber | null>(null);
  const [fiberError, setFiberError] = useState<string | null>(null);
  const [channel, setChannel] = useState<ChannelView | null>(null);
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [bridge, setBridge] = useState<WalletBridge | null>(null);

  useEffect(() => {
    api.config().then(setConfig, () => setConfig(null));
    if (api.token) api.me().then(setUser, () => setUser(null));
    const walletBridge = new WalletBridge(setWallet);
    setBridge(walletBridge);

    return () => walletBridge.close();
  }, []);

  useEffect(() => {
    if (!node || !user || !config || fiber) return;
    if (!config.payment.pubkey) {
      setFiberError("Gonaki payments are down at the moment. Try again later.");
      return;
    }

    InAppFiber.get(user.id, config.payment.pubkey, config.payment.peer).then(setFiber, (error) => setFiberError(errorText(error)));
  }, [node, user, config, fiber]);

  useEffect(() => {
    if (!fiber || !user || user.fiber_pubkey === fiber.pubkey) return;

    api.updateMe({ fiber_pubkey: fiber.pubkey }).then(setUser, (error) => setFiberError(errorText(error)));
  }, [fiber, user]);

  const refreshChannel = useCallback(async () => {
    if (fiber) setChannel(await fiber.channel().catch(() => null));
  }, [fiber]);

  useEffect(() => {
    if (!fiber) return;
    refreshChannel();
    const timer = setInterval(refreshChannel, 5000);

    return () => clearInterval(timer);
  }, [fiber, refreshChannel]);

  const signOut = useCallback(() => {
    api.token = null;
    location.replace("/welcome/");
  }, []);

  const toNaira = useCallback((ckb: number) => Math.floor(ckb * (config?.naira_per_ckb ?? 0)), [config]);

  return (
    <Context.Provider
      value={{ config, user, setUser, signOut, fiber, fiberError, channel, refreshChannel, wallet, bridge, toNaira }}
    >
      {children}
    </Context.Provider>
  );
}

export function useApp(): AppState {
  const context = useContext(Context);
  if (!context) throw new Error("useApp needs AppProvider");

  return context;
}
