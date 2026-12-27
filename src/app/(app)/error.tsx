"use client";

import { useEffect } from "react";
import { AlertCircle, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[50svh] flex-col items-center justify-center gap-6 text-center">
      <span
        aria-hidden
        className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive"
      >
        <AlertCircle className="size-5" />
      </span>

      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">
          We could not load this page
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          The request to the database failed. Try again — if it keeps failing,
          check that the database is reachable.
        </p>
      </div>

      <Button onClick={() => reset()}>
        <RotateCw className="size-4" />
        Try again
      </Button>
    </div>
  );
}
