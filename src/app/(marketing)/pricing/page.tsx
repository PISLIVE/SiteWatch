import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPricingTiers } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "SiteWatch plans and limits. Every account starts on the free tier during the beta.",
};

export default function PricingPage() {
  const tiers = getPricingTiers();

  return (
    <>
      <section className="py-16 sm:py-20">
        <p className="text-sm font-medium text-muted-foreground">Pricing</p>
        <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight">
          Start free. Pay only when it earns its place.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted-foreground">
          Every new account starts on the Free plan during the beta. Paid tiers
          arrive later — no card is needed to monitor your sites today.
        </p>
      </section>

      <section className="grid gap-6 border-t py-16 md:grid-cols-3">
        {tiers.map((tier) => {
          const isAvailable = tier.availability === "available";

          return (
            <Card
              key={tier.name}
              className={tier.isDefault ? "border-foreground/20" : undefined}
            >
              <CardHeader className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{tier.label}</CardTitle>
                  {tier.isDefault ? (
                    <Badge>Current plan</Badge>
                  ) : (
                    <Badge variant="secondary">Planned</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">{tier.summary}</p>
                <p className="text-2xl font-semibold tracking-tight">
                  {tier.priceLabel}
                </p>
              </CardHeader>

              <CardContent className="space-y-4">
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Websites</dt>
                    <dd className="text-right font-medium">
                      {tier.websiteLimitLabel}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Check interval</dt>
                    <dd className="text-right font-medium">
                      {tier.intervalLabel}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">History</dt>
                    <dd className="text-right font-medium">
                      {tier.retentionLabel}
                    </dd>
                  </div>
                </dl>

                <ul className="space-y-2 text-sm">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex gap-2">
                      <Check
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                {isAvailable ? (
                  <Button asChild className="w-full">
                    <Link href="/sign-up">Start free</Link>
                  </Button>
                ) : (
                  <Button variant="outline" className="w-full" disabled>
                    Not available yet
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>
    </>
  );
}
