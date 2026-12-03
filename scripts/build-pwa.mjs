import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const legacyTmp = path.join(root, ".pwa-tmp-api");
if (fs.existsSync(legacyTmp)) {
  fs.rmSync(legacyTmp, { recursive: true, force: true });
}

execSync("npx next build", {
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_APP_MODE: "pwa",
  },
});
