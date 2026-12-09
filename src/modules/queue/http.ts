import { NextResponse } from "next/server";
import type { ApiError } from "@/lib/contracts/common";

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function dataResponse(data: unknown, status = 200): NextResponse {
  return NextResponse.json({ data }, { status, headers: SECURITY_HEADERS });
}

export function errorResponse(
  code: ApiError["error"]["code"],
  status: number,
  message: string,
): NextResponse {
  return NextResponse.json(
    { error: { code, message, requestId: crypto.randomUUID() } },
    { status, headers: SECURITY_HEADERS },
  );
}
