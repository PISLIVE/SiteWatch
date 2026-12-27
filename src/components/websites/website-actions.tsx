"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

/**
 * The controls for one website in the list.
 *
 * Monitoring is toggled and deletion happens through the REST API so the
 * server stays the only place that writes. The screen is refreshed from the
 * response rather than reloaded from scratch.
 */
export function WebsiteActions({
  id,
  name,
  monitoringEnabled,
  showDelete = true,
}: {
  id: string;
  name: string;
  monitoringEnabled: boolean;
  showDelete?: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(monitoringEnabled);
  const [toggling, startToggle] = useTransition();
  const [deleting, startDelete] = useTransition();

  function toggleMonitoring(next: boolean) {
    setEnabled(next);
    startToggle(async () => {
      try {
        const response = await fetch(`/api/websites/${id}/toggle`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ monitoringEnabled: next }),
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw new Error(
            payload?.error?.message ??
              "Monitoring could not be updated. Try again.",
          );
        }

        toast.success(
          next
            ? `Monitoring is on for ${name}.`
            : `Monitoring is paused for ${name}.`,
        );
        router.refresh();
      } catch (error) {
        setEnabled(!next);
        toast.error(
          error instanceof Error
            ? error.message
            : "Monitoring could not be updated. Try again.",
        );
      }
    });
  }

  function removeWebsite() {
    startDelete(async () => {
      try {
        const response = await fetch(`/api/websites/${id}`, {
          method: "DELETE",
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw new Error(
            payload?.error?.message ??
              "The website could not be removed. Try again.",
          );
        }

        toast.success(`${name} was removed.`);
        router.refresh();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "The website could not be removed. Try again.",
        );
      }
    });
  }

  return (
    <div className="flex items-center gap-3">
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch
          checked={enabled}
          disabled={toggling}
          onCheckedChange={toggleMonitoring}
          aria-label={`${enabled ? "Pause" : "Resume"} monitoring for ${name}`}
        />
        {toggling ? <Spinner className="size-3" /> : null}
        <span>{enabled ? "Monitoring" : "Paused"}</span>
      </label>

      {showDelete ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${name}`}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
              <AlertDialogDescription>
                SiteWatch stops checking this website and deletes its history.
                You can add the URL again later, but the old checks and
                incidents are gone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  removeWebsite();
                }}
                disabled={deleting}
              >
                {deleting ? <Spinner /> : null}
                {deleting ? "Removing…" : "Remove website"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  );
}
