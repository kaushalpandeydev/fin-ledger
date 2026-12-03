# FinLedger — Offline Phone PWA & Weekly Encrypted Sync Plan

## Goal Description

Add a **\$0 Offline Mobile Companion PWA** to `/Users/kaushalpandey/Projects/Workspace/finledger` without duplicating the UI:
- **Mac (Docker Mode):** Continues running Next.js + **SQLCipher** (`finledger.db`) as your Master Vault.
- **Phone (Static PWA Mode on GitHub Pages):** Compiles the **exact same 6 UI pages** (`Overview`, `Expenses & Transfers`, `All Savings & Banks`, `Investments`, `Financial Goals`, `Settings`) into a static offline PWA backed by **WebCrypto (`AES-256-GCM`) encrypted `IndexedDB`** + **Service Worker** offline cache.
- **Zero Internet Data Transmission:** GitHub Pages serves only empty static HTML/JS/CSS; financial data never leaves your phone except inside an **AES-256-GCM encrypted `.flsync` file** that you transfer locally (e.g., via AirDrop).
- **Weekly Sync (`Export → Verify & Preview → Final Submit`):** Decrypts `.flsync`, checks integrity, shows a row-by-row diff (new items, updated market prices, duplicates skipped, projected bank balance changes), and commits only checked items atomically.

```mermaid
flowchart LR
    subgraph Phone["Phone (Offline PWA — GitHub Pages Static Shell)"]
        PUI["Same 6 React Pages\n(Auto-Lock on Background)"] --> PAD["client-api.ts\n(PWA Adapter)"]
        PAD --> IDB[("Encrypted IndexedDB\nAES-256-GCM + PBKDF2")]
    end

    Phone -->|"Weekly: Export .flsync\n(AES-256-GCM Encrypted)\nvia AirDrop / Files"| SyncUI

    subgraph Mac["Mac (Docker Master Vault)"]
        SyncUI["Sync & Import Page\nVerify & Preview -> Final Submit"] --> API["/api/sync/preview & commit"]
        API --> DB[("SQLCipher finledger.db\n(AES-256)")]
    end

    Mac -.->|"Optional Refresh .flsync\nBack to Phone"| Phone
```

---

## Phone Privacy & Isolation Guardrails

1. **PWA App Sandbox:** Installed via **Add to Home Screen** (iOS Safari / Android Chrome) over HTTPS (`GitHub Pages`), giving the app an isolated origin storage container.
2. **In-Memory Key Only + Auto-Lock:** Decrypted vault key stays in RAM only (never `localStorage`, sessionStorage, or URLs). Clears automatically when backgrounded (`visibilitychange` timeout) or after inactivity, plus a 1-tap **Lock** button.
3. **Zero Network Leaks:** No external fonts, trackers, or APIs (`Content-Security-Policy: connect-src 'self'`).
4. **Encrypted Sync File (`.flsync`):** Even if other apps can browse `Downloads`/`Files`, `.flsync` is encrypted with `PBKDF2-SHA256` (600,000 iterations) + `AES-256-GCM` authenticated ciphertext.

---

## Proposed Changes

### 1. Shared Domain Core (`src/lib/core/`)
Extract DB-agnostic pure TypeScript functions so both the Mac SQLite backend and Phone IndexedDB engine run identical calculations:
- **NEW** `src/lib/core/accounting.ts`: Pure functions for ledger balance deltas (`expense`, `salary_credit`, `saving`, `transfer`), goal progress (`computeGoalProgress`), dashboard overview metrics (`computeOverviewMetrics`), and snapshot building (`buildFinancialSnapshotFromRecords`).
- **NEW** `src/lib/core/sync-crypto.ts`: Cross-platform `.flsync` envelope (`{ version: 1, kdf: "PBKDF2-SHA256", iterations: 600000, saltBase64, ivBase64, ciphertextBase64 }`) implemented identically using WebCrypto in the browser and `node:crypto` on the server.

### 2. Schema Timestamps & Tombstones (`src/db/`)
- **MODIFY** `src/db/schema.ts` & `src/db/migrate.ts`:
  - Add `updatedAt` columns (with idempotent `ALTER TABLE` migrations).
  - Add `sync_tombstones` table (`id`, `ownerId`, `entityType`, `entityId`, `deletedAt`).

### 3. Phone Offline Engine & Dual-Mode `client-api.ts` (`src/lib/pwa/`, `src/lib/client-api.ts`)
- **NEW** `src/lib/pwa/vault-idb.ts`: Manages encrypted `IndexedDB` persistence (`PBKDF2-SHA256` + `AES-256-GCM`), sign-up/unlock, recovery key, and Auto-Lock (`visibilitychange` + idle timer).
- **NEW** `src/lib/pwa/local-api.ts`: Implements in-browser handlers matching every `/api/*` endpoint using `src/lib/core/accounting.ts` + Zod schemas from `src/lib/validation.ts`.
- **MODIFY** `src/lib/client-api.ts`: Route `apiFetch` to `localApiFetch` when `process.env.NEXT_PUBLIC_APP_MODE === "pwa"`.

### 4. Sync Engine, APIs & `Sync & Import` UI (`src/services/sync.service.ts`, `src/app/`)
- **NEW** `src/services/sync.service.ts`:
  - `exportSyncBundle(db, uid, passphrase)`
  - `previewSyncImport(db, uid, encryptedBytes, passphrase)` (decrypts, verifies GCM auth tag, diffs `ADD` / `UPDATE` / `SKIP` duplicates, computes projected bank balance deltas)
  - `commitSyncSelection(db, uid, verifiedPayload, selectedIds)` (atomic `db.transaction(...)` preserving Mac-only entries)
- **NEW** `src/app/api/sync/export/route.ts`, `src/app/api/sync/preview/route.ts`, `src/app/api/sync/commit/route.ts`
- **NEW** `src/app/(dashboard)/sync/page.tsx` & **MODIFY** `src/components/AppShell.tsx` (add **Sync & Import** nav tab + Export / Verify & Preview / Final Submit UI).

### 5. Static PWA Packaging & GitHub Pages Workflow
- **MODIFY** `next.config.ts`: Support `NEXT_PUBLIC_APP_MODE=pwa` (`output: "export"`, `images: { unoptimized: true }`, optional `NEXT_PUBLIC_BASE_PATH`).
- **NEW** `public/manifest.webmanifest`, `public/sw.js`, `public/icon-192.png`, `public/icon-512.png`.
- **NEW** `.github/workflows/deploy-pwa.yml`: Automated static build & deploy to GitHub Pages.

### 6. UPI / Bank SMS `#hash` Quick-Add Prefill & Mobile PWA Polish (No Apple Pay)
- **MODIFY** `src/components/QuickEntryModal.tsx` & `src/components/AppShell.tsx`:
  - Parse `#quick=<base64url-json>` (`{ amount, entryType, note, occurredAt, bankHint }`), match `bankHint` (`HDFC`, `SBI`, `ICICI`, etc.) to a bank account, hold in RAM while unlocking if locked, open Quick Entry pre-filled, and immediately clear the `#hash` (`history.replaceState`).
  - Add mobile bottom tab bar, safe-area inset padding, and `16px` inputs (prevents iOS auto-zoom).
- **MODIFY** `src/app/(dashboard)/settings/page.tsx`: Include a copyable **Phone SMS Automation Guide** (Indian Bank/UPI SMS patterns for iOS Shortcuts & Android MacroDroid).

---

## Verification Plan

### Automated Tests
1. Cross-runtime `.flsync` encryption & tamper tests (`tests/sync.test.ts`).
2. Smart ID-based merge, duplicate skipping, partial checkbox commit, and combined Mac+Phone balance accuracy (`tests/sync.test.ts`).
3. Both builds passing:
   - `npm test && npm run typecheck && npm run build`
   - `NEXT_PUBLIC_APP_MODE=pwa npm run build`

### Manual Verification
1. Open GitHub Pages URL on phone → **Add to Home Screen** → bootstrap with Mac `.flsync` → turn on **Airplane Mode** → log expenses & SIPs.
2. Trigger a test Bank/UPI SMS automation → verify the PWA opens pre-filled and clears `#quick=` from the URL immediately.
3. Export `.flsync` → AirDrop to Mac → **Sync & Import** → **Verify & Preview** → confirm diff & balance deltas → **Final Submit**.
