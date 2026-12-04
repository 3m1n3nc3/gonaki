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

export function TabBar() {
  const path = usePathname();
  const { t } = useLang();

  return (
    <nav aria-label="Main" className="sticky bottom-0 flex border-t border-line bg-white px-2 pt-1 pb-[max(12px,env(safe-area-inset-bottom))]">
      {TABS.map(({ href, key, Icon }) => {
        const on = path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined}
            className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-xs font-semibold no-underline ${on ? "text-brand" : "text-muted"}`}>
            <Icon />
            {t(key)}
          </Link>
        );
      })}
    </nav>
  );
}
