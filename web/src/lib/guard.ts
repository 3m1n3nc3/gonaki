"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "./api";

/** Sends visitors without a session to the sign-in screen, then back here after signing in. */
export function useSignedIn() {
  const router = useRouter();

  useEffect(() => {
    if (!api.token) router.replace(`/welcome/?next=${encodeURIComponent(location.pathname + location.search)}`);
  }, [router]);
}
