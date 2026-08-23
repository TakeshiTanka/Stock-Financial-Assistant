import { NextResponse } from "next/server";

import {
  createPresentationSnapshot,
  reconstructPresentationSnapshot,
} from "@/lib/presentation-snapshot-server";
import {
  PRESENTATION_SNAPSHOT_MAX_BYTES,
  PRESENTATION_SNAPSHOT_MIME,
  PRESENTATION_SNAPSHOT_REQUEST_MAX_BYTES,
  PresentationSnapshotValidationError,
  parsePresentationSnapshotText,
  presentationSnapshotFilename,
  serializePresentationSnapshot,
} from "@/lib/presentation-snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function readBoundedBody(request: Request, maximumBytes: number): Promise<string> {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maximumBytes)) {
    throw new PresentationSnapshotValidationError(
      `Request exceeds the ${maximumBytes}-byte limit.`,
      "oversized_snapshot",
    );
  }
  if (!request.body) {
    throw new PresentationSnapshotValidationError("Request body is required.", "invalid_snapshot");
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maximumBytes) {
      await reader.cancel();
      throw new PresentationSnapshotValidationError(
        `Request exceeds the ${maximumBytes}-byte limit.`,
        "oversized_snapshot",
      );
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function validationResponse(error: PresentationSnapshotValidationError): Response {
  return NextResponse.json(
    { error: error.message, code: error.code },
    {
      status: error.code === "oversized_snapshot" ? 413 : 400,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    },
  );
}

function mediaType(request: Request): string {
  return request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() ?? "";
}

function unsupportedMediaTypeResponse(): Response {
  return NextResponse.json(
    { error: "Snapshot request content type is not supported.", code: "unsupported_media_type" },
    {
      status: 415,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    },
  );
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const action = url.searchParams.get("action");
  try {
    if (action === "create") {
      if (mediaType(request) !== "application/json") return unsupportedMediaTypeResponse();
      const text = await readBoundedBody(request, PRESENTATION_SNAPSHOT_REQUEST_MAX_BYTES);
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new PresentationSnapshotValidationError("Snapshot creation request is not valid JSON.", "invalid_json");
      }
      const artifact = await createPresentationSnapshot(raw);
      const serialized = serializePresentationSnapshot(artifact.snapshot);
      return NextResponse.json({
        serializedSnapshot: serialized,
        filename: presentationSnapshotFilename(artifact.snapshot.ticker),
        mimeType: PRESENTATION_SNAPSHOT_MIME,
        sizeBytes: new TextEncoder().encode(serialized).byteLength,
        modelFingerprint: artifact.modelFingerprint,
        peerFailures: artifact.peerFailures,
      }, {
        headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
      });
    }

    if (action === "reconstruct") {
      if (!["application/json", PRESENTATION_SNAPSHOT_MIME].includes(mediaType(request))) {
        return unsupportedMediaTypeResponse();
      }
      const text = await readBoundedBody(request, PRESENTATION_SNAPSHOT_MAX_BYTES);
      const snapshot = parsePresentationSnapshotText(text);
      const expectedTicker = url.searchParams.get("ticker");
      if (expectedTicker && snapshot.ticker !== expectedTicker.trim().toUpperCase()) {
        throw new PresentationSnapshotValidationError(
          `This snapshot is for ${snapshot.ticker}, not ${expectedTicker.trim().toUpperCase()}.`,
          "invalid_snapshot",
        );
      }
      const reconstruction = await reconstructPresentationSnapshot(snapshot);
      return NextResponse.json(reconstruction, {
        headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
      });
    }

    throw new PresentationSnapshotValidationError(
      "Snapshot action must be create or reconstruct.",
      "invalid_snapshot",
    );
  } catch (error) {
    if (error instanceof PresentationSnapshotValidationError) return validationResponse(error);
    console.error("Presentation snapshot request failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json(
      { error: "Presentation snapshot could not be reconstructed.", code: "reconstruction_failed" },
      { status: 502, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } },
    );
  }
}
