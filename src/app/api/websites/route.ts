import type { NextRequest } from "next/server";

import { apiData, apiErrorFromWriteError } from "@/lib/api/responses";
import {
  internalErrorResponse,
  readJsonBody,
  requireApiUser,
} from "@/lib/api/handlers";
import {
  createWebsite,
  listWebsitesWithConfig,
} from "@/lib/db/queries/websites";
import { createWebsiteSchema } from "@/lib/validation/website";

export const dynamic = "force-dynamic";

/**
 * Lists the caller's websites.
 *
 * `status` filters the list; `page` and `pageSize` paginate it.
 */
export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(params.get("pageSize") ?? "20", 10) || 20),
  );

  try {
    const all = await listWebsitesWithConfig(auth.user.id);

    const filtered =
      status === null
        ? all
        : all.filter((website) => website.status === status);

    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return apiData({
      items,
      total: filtered.length,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("[api/websites] list failed", error);
    return internalErrorResponse(error);
  }
}

/**
 * Creates a monitored website.
 */
export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJsonBody(request, createWebsiteSchema);
  if (body.response) return body.response;

  try {
    const website = await createWebsite(auth.user.id, body.data);
    return apiData(website, 201);
  } catch (error) {
    const mapped = apiErrorFromWriteError(error);
    if (mapped) return mapped;

    console.error("[api/websites] create failed", error);
    return internalErrorResponse(error);
  }
}
