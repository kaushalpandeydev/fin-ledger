import { jsonNoStore } from "@/lib/security/guards";

export async function GET() {
  return jsonNoStore({ status: "ok" });
}
