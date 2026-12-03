# FinLedger

Open-source, local-first personal finance tracker with **AES-256 encrypted storage (SQLCipher + Key-Wrapped Login)**, Docker support, expense & self-transfer accounting, Indian/US/RSU investments, multi-account financial goals, and AI-ready monthly/custom exports.

## Quick Start with Docker (Recommended)

```bash
docker compose up -d --build
```

Open `http://127.0.0.1:3000` in your browser.
- Bound strictly to `127.0.0.1:3000` (loopback only).
- Encrypted database (`finledger.db`) and wrapped keyring (`keyring.json`) are stored in `./data` (git-ignored).
- Save the one-time **Recovery Key** shown during Sign Up.

## Local Development (Node 20 LTS)

```bash
nvm use
npm install
npm test
npm run dev
```

## Security Model
- **Zero plaintext keys on disk:** Your password (`Argon2id`) wraps/unwraps the 256-bit SQLCipher vault key in server RAM only.
- **Double-entry transfer safety:** Self-transfers between your banks and contributions to RD/FD/Debt MF/SIP accounts do not inflate Expense totals.
- **Strict API boundaries:** HttpOnly SameSite cookies, CSRF origin validation, Zod `.strict()` payload validation, rate-limited auth routes, and `Cache-Control: no-store` on all financial APIs.
