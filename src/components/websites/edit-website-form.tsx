"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { updateWebsiteSchema } from "@/lib/validation/website";

type IntervalOption = {
  seconds: number;
  label: string;
};

/**
 * Edits a website's name, URL and check interval.
 *
 * The server validates again; this is only for immediate feedback.
 */
export function EditWebsiteForm({
  id,
  name,
  url,
  intervalSeconds,
  intervals,
}: {
  id: string;
  name: string;
  url: string;
  intervalSeconds: number;
  intervals: IntervalOption[];
}) {
  const router = useRouter();

  const [currentName, setCurrentName] = useState(name);
  const [currentUrl, setCurrentUrl] = useState(url);
  const [currentInterval, setCurrentInterval] = useState(String(intervalSeconds));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = updateWebsiteSchema.safeParse({
      name: currentName,
      url: currentUrl,
      intervalSeconds: currentInterval,
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        errors[key] ??= issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setPending(true);

    try {
      const response = await fetch(`/api/websites/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setFormError(
          payload?.error?.message ??
            "The website could not be saved. Try again.",
        );
        setPending(false);
        return;
      }

      toast.success("Website updated.");
      setPending(false);
      router.refresh();
    } catch {
      setFormError(
        "The website could not be saved. Check your connection and try again.",
      );
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {formError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="edit-name">Name</FieldLabel>
          <Input
            id="edit-name"
            name="name"
            type="text"
            autoComplete="off"
            value={currentName}
            onChange={(e) => setCurrentName(e.target.value)}
            aria-invalid={Boolean(fieldErrors.name)}
            required
          />
          {fieldErrors.name ? (
            <FieldError>{fieldErrors.name}</FieldError>
          ) : null}
        </Field>

        <Field>
          <FieldLabel htmlFor="edit-url">URL</FieldLabel>
          <Input
            id="edit-url"
            name="url"
            type="url"
            autoComplete="url"
            inputMode="url"
            value={currentUrl}
            onChange={(e) => setCurrentUrl(e.target.value)}
            aria-invalid={Boolean(fieldErrors.url)}
            required
          />
          {fieldErrors.url ? (
            <FieldError>{fieldErrors.url}</FieldError>
          ) : (
            <p className="text-xs text-muted-foreground">
              Private and internal addresses are refused.
            </p>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="edit-interval">Check interval</FieldLabel>
          <div className="flex flex-wrap gap-2" id="edit-interval">
            {intervals.map((interval) => {
              const isSelected = currentInterval === String(interval.seconds);
              return (
                <Button
                  key={interval.seconds}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "outline"}
                  aria-pressed={isSelected}
                  onClick={() => setCurrentInterval(String(interval.seconds))}
                >
                  {interval.label}
                </Button>
              );
            })}
          </div>
          {fieldErrors.intervalSeconds ? (
            <FieldError>{fieldErrors.intervalSeconds}</FieldError>
          ) : null}
        </Field>
      </FieldGroup>

      <Button type="submit" disabled={pending}>
        {pending ? <Spinner /> : null}
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
