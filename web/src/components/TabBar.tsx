"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";
import { BellIcon, BoltIcon, HomeIcon, MapIcon } from "./icons";

const TABS = [
  { href: "/fields/", key: "fields", Icon: HomeIcon },
  { href: "/map/", key: "map", Icon: MapIcon },
  { href: "/alerts/", key: "alerts", Icon: BellIcon },
  { href: "/wallet/", key: "wallet", Icon: BoltIcon },
] as const;

/** Space a screen leaves at its foot so the floating tab bar never covers its last item. */
export const TAB_BAR_SPACE = "pb-28";

/** The floating main menu; the open tab shows its name in an amber pill. */
export function TabBar() {
  const path = usePathname();
  const { t } = useLang();

  return (
    <nav aria-label="Main"
      className="fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 mx-auto flex h-16 max-w-[448px] items-center justify-between rounded-full bg-brand-dark px-2 shadow-float">
      {TABS.map(({ href, key, Icon }) => {
        const on = path.startsWith(href);

        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined} aria-label={on ? undefined : t(key)}
            className={`flex h-12 items-center justify-center gap-2 rounded-full text-sm font-bold no-underline transition ${
              on ? "bg-amber px-4 text-brand-dark" : "w-14 text-white/70 hover:text-white"}`}>
            <Icon size={on ? 20 : 22} />
            {on && t(key)}
          </Link>
        );
      })}
    </nav>
  );
}
