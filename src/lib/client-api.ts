"use client";

import { useEffect, useState } from "react";

let figuresMasked = false;
const maskListeners = new Set<() => void>();

export function setFiguresMasked(next: boolean): void {
  figuresMasked = next;
  for (const listener of maskListeners) {
    listener();
  }
}

export function usePrivacyMask(): boolean {
  const [masked, setMasked] = useState(figuresMasked);
  useEffect(() => {
    const onChange = () => setMasked(figuresMasked);
    maskListeners.add(onChange);
    setMasked(figuresMasked);
    return () => {
      maskListeners.delete(onChange);
    };
  }, []);
  return masked;
}

export class ApiClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 401 || res.status === 423) {
    const isAuthAttempt =
      url.startsWith("/api/auth/signin") ||
      url.startsWith("/api/auth/signup") ||
      url.startsWith("/api/auth/recover");
    if (isAuthAttempt) {
      throw new ApiClientError(data?.error || "Invalid credentials", res.status);
    }
    if (typeof window !== "undefined" && !window.location.pathname.endsWith("/login")) {
      const hash = window.location.hash || "";
      window.location.href = `/login${hash}`;
    }
    throw new ApiClientError(data?.error || "Session locked or expired", res.status);
  }

  if (!res.ok) {
    throw new ApiClientError(data?.error || "Request failed", res.status);
  }
  return data as T;
}

export async function apiDownload(url: string, body: unknown, fallbackFilename: string): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiClientError(d?.error || "Download failed", res.status);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  const cd = res.headers.get("content-disposition");
  const match = cd?.match(/filename="([^"]+)"/);
  a.download = match?.[1] || fallbackFilename;
  a.click();
  URL.revokeObjectURL(objectUrl);
}

export function fmtInr(minor: number): string {
  if (figuresMasked) return "₹••••";
  const val = minor / 100;
  const abs = Math.abs(val).toLocaleString("en-IN", {
    maximumFractionDigits: Math.abs(val % 1) > 0.001 ? 2 : 0,
  });
  return `${minor < 0 ? "-" : ""}₹${abs}`;
}

export function fmtNative(minor: number, currency: string): string {
  const sym = currency === "USD" ? "$" : "₹";
  if (figuresMasked) return `${sym}••••`;
  const val = minor / 100;
  const locale = currency === "USD" ? "en-US" : "en-IN";
  const abs = Math.abs(val).toLocaleString(locale, {
    maximumFractionDigits: Math.abs(val % 1) > 0.001 ? 2 : 0,
  });
  return `${minor < 0 ? "-" : ""}${sym}${abs}`;
}
