import { NextResponse } from "next/server";

import { loadCompany } from "@/lib/company-data";
import { buildWorkbookExportModel, workbookFilename } from "@/lib/export/workbook-model";
import { parseWorkbookExportRequest } from "@/lib/export/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  request: Request,
  context: { params: Promise<{ ticker: string }> },
): Promise<Response> {
  let parsed: ReturnType<typeof parseWorkbookExportRequest>;
  try {
    const { ticker } = await context.params;
    parsed = parseWorkbookExportRequest(request.url, ticker);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid export request." },
      { status: 400 },
    );
  }

  try {
    const generatedAt = new Date();
    const data = await loadCompany(parsed.ticker);
    const model = await buildWorkbookExportModel(data, { ...parsed.options, generatedAt });
    const { renderWorkbook } = await import("@/lib/export/xlsx");
    const workbook = await renderWorkbook(model);
    return new Response(new Uint8Array(workbook), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${workbookFilename(parsed.ticker, generatedAt)}"`,
        "Content-Length": String(workbook.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Workbook export failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "export_failed" }, { status: 502 });
  }
}
