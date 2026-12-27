import { z } from "zod";

import { applyUrlPolicy } from "@/lib/security/url-policy";

/**
 * Website input validation.
 *
 * Zod is the single source of truth for the shape of a request. The URL
 * itself is checked by the shared URL policy, which applies the SSRF rules
 * from `SECURITY.md` §4 — the same module the monitoring engine uses.
 */

const MAX_NAME_LENGTH = 100;
const MAX_URL_LENGTH = 2048;

export const websiteIdSchema = z
  .string()
  .uuid("That website id is not valid.");

export const createWebsiteSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the website a name.")
    .max(MAX_NAME_LENGTH, `Name must be ${MAX_NAME_LENGTH} characters or fewer.`),
  url: z
    .string()
    .trim()
    .min(1, "Enter the URL to monitor.")
    .max(MAX_URL_LENGTH, "That URL is too long."),
  intervalSeconds: z.coerce
    .number()
    .int("The check interval must be a whole number of seconds.")
    .min(30, "The fastest check interval is 30 seconds.")
    .max(86400, "The slowest check interval is 24 hours.")
    .optional(),
});

export const updateWebsiteSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Give the website a name.")
      .max(
        MAX_NAME_LENGTH,
        `Name must be ${MAX_NAME_LENGTH} characters or fewer.`,
      )
      .optional(),
    url: z
      .string()
      .trim()
      .min(1, "Enter the URL to monitor.")
      .max(MAX_URL_LENGTH, "That URL is too long.")
      .optional(),
    monitoringEnabled: z.boolean().optional(),
    intervalSeconds: z.coerce
      .number()
      .int("The check interval must be a whole number of seconds.")
      .min(30, "The fastest check interval is 30 seconds.")
      .max(86400, "The slowest check interval is 24 hours.")
      .optional(),
    timeoutMs: z.coerce
      .number()
      .int("The timeout must be a whole number of milliseconds.")
      .min(1000, "The timeout must be at least 1 second.")
      .max(60000, "The timeout must be at most 60 seconds.")
      .optional(),
    failureThreshold: z.coerce
      .number()
      .int("The failure threshold must be a whole number.")
      .min(1, "At least one failure is needed to open an incident.")
      .max(10, "The failure threshold can be at most 10.")
      .optional(),
    recoveryThreshold: z.coerce
      .number()
      .int("The recovery threshold must be a whole number.")
      .min(1, "At least one success is needed to close an incident.")
      .max(10, "The recovery threshold can be at most 10.")
      .optional(),
    sslEnabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const toggleWebsiteSchema = z.object({
  monitoringEnabled: z.boolean(),
});

/**
 * The result of validating a website URL.
 */
export type UrlCheck =
  | { ok: true; url: string; host: string }
  | { ok: false; reason: string };

/**
 * Applies the URL policy to a raw user input.
 *
 * Kept separate from the Zod schema so the same check can run on the client
 * for immediate feedback and again on the server as the real check.
 */
export function checkWebsiteUrl(raw: string): UrlCheck {
  const result = applyUrlPolicy(raw);
  if (result.ok) return result;
  return { ok: false, reason: result.reason };
}

export type CreateWebsiteInput = z.infer<typeof createWebsiteSchema>;
export type UpdateWebsiteInput = z.infer<typeof updateWebsiteSchema>;
export type ToggleWebsiteInput = z.infer<typeof toggleWebsiteSchema>;
