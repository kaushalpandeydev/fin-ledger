import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { handleApiError, parseBody } from "@/lib/api-helpers";
import { requireAuthenticatedContext } from "@/lib/security/guards";
import { exportRequestSchema } from "@/lib/validation";
import { buildFinancialSnapshot, snapshotToCsv, snapshotToPdfBytes } from "@/services/export.service";

export async function POST(req: Request) {
  const auth = await requireAuthenticatedContext(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await parseBody(req, exportRequestSchema);
    if (body.fromDate > body.toDate) {
      return NextResponse.json({ error: "fromDate cannot be after toDate" }, { status: 400 });
    }
    const db = getDb();
    const snapshot = buildFinancialSnapshot(db, auth.session.uid, body.fromDate, body.toDate);
    const stem = `finledger_${body.fromDate}_to_${body.toDate}`;

    if (body.format === "json") {
      return new NextResponse(JSON.stringify(snapshot, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${stem}.json"`,
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      });
    }

    if (body.format === "csv") {
      const csv = snapshotToCsv(snapshot);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${stem}.csv"`,
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      });
    }

    const pdfBytes = await snapshotToPdfBytes(snapshot);
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${stem}.pdf"`,
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
