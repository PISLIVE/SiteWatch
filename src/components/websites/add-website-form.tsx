"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2 } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { createWebsiteSchema } from "@/lib/validation/website";

type IntervalOption = {
  seconds: number;
  label: string;
};

export function AddWebsiteForm({
  intervals,
  defaultIntervalSeconds,
}: {
  intervals: IntervalOption[];
  defaultIntervalSeconds: number;
}) {
  const router = useRouter();

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [intervalSeconds, setIntervalSeconds] = useState(
    String(defaultIntervalSeconds),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = createWebsiteSchema.safeParse({
      name,
      url,
      intervalSeconds,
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
      const response = await fetch("/api/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        const message =
          payload?.error?.message ??
          "The website could not be added. Try again.";
        setFormError(message);
        setPending(false);
        return;
      }

      router.push("/websites");
      router.refresh();
    } catch {
      setFormError("The website could not be added. Check your connection and try again.");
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
          <FieldLabel htmlFor="name">Name</FieldLabel>
          <Input
            id="name"
            name="name"
            type="text"
            autoComplete="off"
            placeholder="My blog"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={Boolean(fieldErrors.name)}
            required
          />
          {fieldErrors.name ? (
            <FieldError>{fieldErrors.name}</FieldError>
          ) : (
            <p className="text-xs text-muted-foreground">
              A name you will recognise in the list.
            </p>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="url">URL</FieldLabel>
          <Input
            id="url"
            name="url"
            type="url"
            autoComplete="url"
            inputMode="url"
            placeholder="https://example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-invalid={Boolean(fieldErrors.url)}
            required
          />
          {fieldErrors.url ? (
            <FieldError>{fieldErrors.url}</FieldError>
          ) : (
            <p className="text-xs text-muted-foreground">
              The address SiteWatch checks. Private and internal addresses are
              refused.
            </p>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="intervalSeconds">Check interval</FieldLabel>
          <div className="flex flex-wrap gap-2" id="intervalSeconds">
            {intervals.map((interval) => {
              const isSelected = intervalSeconds === String(interval.seconds);
              return (
                <Button
                  key={interval.seconds}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "outline"}
                  aria-pressed={isSelected}
                  onClick={() => setIntervalSeconds(String(interval.seconds))}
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

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner /> : null}
          {pending ? "Adding…" : "Add website"}
        </Button>

        {pending ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="size-3.5" />
            Checking the URL…
          </span>
        ) : null}
      </div>
    </form>
  );
}
