"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { apiFetch } from "@/lib/client-api";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    apiFetch<{ authenticated: boolean }>("/api/auth/me")
      .then((res) => {
        if (res.authenticated) {
          router.replace(`/overview${hash}`);
        } else {
          router.replace(`/login${hash}`);
        }
      })
      .catch(() => router.replace(`/login${hash}`));
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center text-xs text-[var(--muted)]">
      Loading FinLedger...
    </div>
  );
}
