"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/lib/api";

export default function Start() {
  const router = useRouter();

  useEffect(() => {
    router.replace(api.token ? "/fields/" : "/welcome/");
  }, [router]);

  return null;
}
