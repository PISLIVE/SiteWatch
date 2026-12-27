import type { NextRequest } from "next/server";

import { apiData, apiError, apiErrorFromWriteError } from "@/lib/api/responses";
import {
  internalErrorResponse,
  readJsonBody,
  requireApiUser,
} from "@/lib/api/handlers";
import {
  setWebsiteMonitoringEnabled,
} from "@/lib/db/queries/websites";
import { toggleWebsiteSchema, websiteIdSchema } from "@/lib/validation/website";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Enables or disables monitoring for a website.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parsedId = websiteIdSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError("not_found", "That website was not found.", 404);
  }

  const body = await readJsonBody(request, toggleWebsiteSchema);
  if (body.response) return body.response;

  try {
    const website = await setWebsiteMonitoringEnabled(
      auth.user.id,
      parsedId.data,
      body.data.monitoringEnabled,
    );
    return apiData(website);
  } catch (error) {
    const mapped = apiErrorFromWriteError(error);
    if (mapped) return mapped;

    console.error("[api/websites/:id/toggle] failed", error);
    return internalErrorResponse(error);
  }
}
