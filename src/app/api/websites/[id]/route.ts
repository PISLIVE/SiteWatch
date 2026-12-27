import type { NextRequest } from "next/server";

import {
  apiData,
  apiError,
  apiErrorFromWriteError,
} from "@/lib/api/responses";
import {
  internalErrorResponse,
  readJsonBody,
  requireApiUser,
} from "@/lib/api/handlers";
import {
  deleteWebsite,
  getWebsite,
  updateWebsite,
} from "@/lib/db/queries/websites";
import { updateWebsiteSchema, websiteIdSchema } from "@/lib/validation/website";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Returns one website owned by the caller.
 *
 * A website owned by another user is reported as not found, so ownership
 * cannot be probed.
 */
export async function GET(_request: NextRequest, context: RouteContext) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parsedId = websiteIdSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError("not_found", "That website was not found.", 404);
  }

  try {
    const website = await getWebsite(auth.user.id, parsedId.data);
    if (!website) {
      return apiError("not_found", "That website was not found.", 404);
    }
    return apiData(website);
  } catch (error) {
    console.error("[api/websites/:id] read failed", error);
    return internalErrorResponse(error);
  }
}

/**
 * Updates a website and/or its monitoring config.
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parsedId = websiteIdSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError("not_found", "That website was not found.", 404);
  }

  const body = await readJsonBody(request, updateWebsiteSchema);
  if (body.response) return body.response;

  try {
    const website = await updateWebsite(auth.user.id, parsedId.data, body.data);
    return apiData(website);
  } catch (error) {
    const mapped = apiErrorFromWriteError(error);
    if (mapped) return mapped;

    console.error("[api/websites/:id] update failed", error);
    return internalErrorResponse(error);
  }
}

/**
 * Removes a website and its dependent rows.
 */
export async function DELETE(_request: NextRequest, context: RouteContext) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parsedId = websiteIdSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError("not_found", "That website was not found.", 404);
  }

  try {
    const deleted = await deleteWebsite(auth.user.id, parsedId.data);
    return apiData(deleted);
  } catch (error) {
    const mapped = apiErrorFromWriteError(error);
    if (mapped) return mapped;

    console.error("[api/websites/:id] delete failed", error);
    return internalErrorResponse(error);
  }
}
