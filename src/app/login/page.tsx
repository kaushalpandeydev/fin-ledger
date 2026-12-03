"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup" | "recover">("signin");
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryKeyInput, setRecoveryKeyInput] = useState("");
  const [generatedRecoveryKey, setGeneratedRecoveryKey] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ authenticated: boolean; hasSetup?: boolean }>("/api/auth/me")
      .then((data) => {
        if (data.authenticated) {
          router.replace("/overview");
        } else if (data.hasSetup === false) {
          setMode("signup");
        }
      })
      .catch(() => null);
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (mode === "signup" && password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        const res = await apiFetch<{ recoveryKey: string }>("/api/auth/signup", {
          method: "POST",
          body: JSON.stringify({ userId: userId.trim(), password }),
        });
        setGeneratedRecoveryKey(res.recoveryKey);
      } else if (mode === "signin") {
        await apiFetch("/api/auth/signin", {
          method: "POST",
          body: JSON.stringify({ userId: userId.trim(), password }),
        });
        router.replace("/overview");
      } else {
        await apiFetch("/api/auth/recover", {
          method: "POST",
          body: JSON.stringify({
            userId: userId.trim(),
            recoveryKey: recoveryKeyInput.trim(),
            newPassword: password,
          }),
        });
        router.replace("/overview");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  if (generatedRecoveryKey) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl bg-[var(--card)] border border-[var(--border)] p-6 space-y-4">
          <h1 className="text-lg font-semibold">Save Your One-Time Recovery Key</h1>
          <p className="text-xs text-[var(--muted)]">
            Your database is AES-256 encrypted. Keep this recovery key safe in your password manager—it is shown only once and lets you recover access if you forget your password.
          </p>
          <div className="p-3 rounded-lg bg-[var(--bg)] border border-[var(--border)] font-mono text-sm text-center select-all text-emerald-400">
            {generatedRecoveryKey}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(generatedRecoveryKey)}
              className="flex-1 py-2 rounded-md border border-[var(--border)] text-xs font-medium"
            >
              Copy Key
            </button>
            <button
              type="button"
              onClick={() => router.replace("/overview")}
              className="flex-1 py-2 rounded-md bg-[var(--primary)] text-white text-xs font-medium"
            >
              I Saved It → Enter App
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl bg-[var(--card)] border border-[var(--border)] p-6 space-y-5">
        <div className="text-center space-y-1">
          <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center font-bold text-base mx-auto">
            F
          </div>
          <h1 className="text-lg font-semibold pt-2">FinLedger</h1>
          <p className="text-xs text-[var(--muted)]">
            Encrypted local personal finance vault
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-lg border border-[var(--border)] p-0.5 bg-[var(--bg)] text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError("");
            }}
            className={`py-1.5 rounded-md font-medium ${
              mode === "signin" ? "bg-[var(--primary)] text-white" : "text-[var(--muted)]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError("");
            }}
            className={`py-1.5 rounded-md font-medium ${
              mode === "signup" ? "bg-[var(--primary)] text-white" : "text-[var(--muted)]"
            }`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[var(--muted)]">User ID</span>
            <input
              type="text"
              required
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="e.g. kaushal_01"
              className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            />
          </label>

          {mode === "recover" && (
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">Recovery Key</span>
              <input
                type="text"
                required
                value={recoveryKeyInput}
                onChange={(e) => setRecoveryKeyInput(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)] font-mono"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-[var(--muted)]">
              {mode === "recover" ? "New Password" : "Password"}
            </span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
            />
          </label>

          {mode === "signup" && (
            <label className="block space-y-1">
              <span className="text-[var(--muted)]">Confirm Password</span>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
          )}

          {error && <div className="text-red-400">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 rounded-md bg-[var(--primary)] text-white font-medium disabled:opacity-50"
          >
            {loading
              ? "Unlocking..."
              : mode === "signup"
              ? "Create Encrypted Vault"
              : mode === "recover"
              ? "Reset Password & Unlock"
              : "Sign In"}
          </button>
        </form>

        <div className="text-center text-xs">
          {mode !== "recover" ? (
            <button
              type="button"
              onClick={() => {
                setMode("recover");
                setError("");
              }}
              className="text-blue-400 hover:underline"
            >
              Forgot password? Use Recovery Key
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError("");
              }}
              className="text-blue-400 hover:underline"
            >
              Back to Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
