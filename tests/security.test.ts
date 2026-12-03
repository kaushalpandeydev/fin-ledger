import { describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/client-api";
import { checkRateLimit, verifyCsrfOrigin } from "@/lib/security/guards";
import { canAccessResource } from "@/lib/security/permissions";
import { createTransactionSchema, signupSchema } from "@/lib/validation";

describe("Security Guards & Input Validation", () => {
  it("blocks cross-origin state-mutating requests and allows same-origin", () => {
    const evilPost = new Request("http://127.0.0.1:3000/api/transactions", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "https://evil.example.com",
      },
    });
    expect(verifyCsrfOrigin(evilPost)).toBe(false);

    const validPost = new Request("http://127.0.0.1:3000/api/transactions", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
      },
    });
    expect(verifyCsrfOrigin(validPost)).toBe(true);
  });

  it("rejects extra/spoofed fields like ownerId via strict Zod schemas", () => {
    const parsed = createTransactionSchema.safeParse({
      entryType: "expense",
      amount: 500,
      currency: "INR",
      occurredAt: "2026-11-01",
      sourceAccountId: "550e8400-e29b-41d4-a716-446655440000",
      note: "Lunch",
      ownerId: "victim-user-id",
    });
    expect(parsed.success).toBe(false);

    const badUser = signupSchema.safeParse({ userId: "ab", password: "123" });
    expect(badUser.success).toBe(false);
  });

  it("enforces rate limiting and resource ownership", () => {
    const key = `test-rate-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).ok).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).ok).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).ok).toBe(false);

    expect(canAccessResource("u1", { ownerId: "u1" }, "write")).toBe(true);
    expect(canAccessResource("u1", { ownerId: "u2" }, "read")).toBe(false);
  });

  it("preserves server auth error message on signin 401 instead of session-expired text", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "Invalid credentials" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(
        apiFetch("/api/auth/signin", { method: "POST", body: JSON.stringify({ userId: "a", password: "b" }) })
      ).rejects.toThrow("Invalid credentials");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
