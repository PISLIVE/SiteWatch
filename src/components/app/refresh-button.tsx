"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Reloads the current view in place.
 *
 * The router cache is invalidated so the server component re-runs its query,
 * and the control shows its own in-progress state while that happens.
 */
export function RefreshButton({ label = "Refresh" }: { label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      aria-label={label}
    >
      <RefreshCw
        aria-hidden
        className={cn("size-4", pending && "animate-spin")}
      />
      {pending ? "Refreshing…" : label}
    </Button>
  );
}
