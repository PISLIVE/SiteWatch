import type { Metadata } from "next";
import Link from "next/link";
import { Activity, BellRing, Clock, History, ShieldCheck, Webhook } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Uptime checks, response times, SSL expiry warnings and outage alerts for the sites you depend on.",
};

const CHECKS = [
  {
    icon: Activity,
    title: "Availability checks",
    body: "Each site is requested on a schedule and classified as up, degraded or down from the response status and latency.",
  },
  {
    icon: Clock,
    title: "Response time",
    body: "Every check records how long the site took to answer, so you can see a site getting slower before it fails outright.",
  },
  {
    icon: ShieldCheck,
    title: "SSL expiry tracking",
    body: "Certificate validity, issuer and expiry date are tracked, with warning thresholds that leave you time to renew.",
  },
  {
    icon: BellRing,
    title: "Outage and recovery alerts",
    body: "An alert is sent when a site goes down and again when it recovers, so you are not left guessing whether a fix worked.",
  },
  {
    icon: History,
    title: "Incident history",
    body: "Every outage is recorded with its duration, so you can review patterns instead of scrolling back through email.",
  },
  {
    icon: Webhook,
    title: "Safe by design",
    body: "Checks resolve the host and refuse private or reserved addresses, so monitoring a URL can never reach into your internal network.",
  },
];

const STATES = [
  {
    title: "Failure confirmation",
    body: "A single failed check is not an outage. A site is only marked down after it fails repeatedly, which keeps one slow response from waking you up.",
  },
  {
    title: "Recovery confirmation",
    body: "A site is marked healthy again only after it answers consistently, so a flapping site does not produce a stream of good and bad news.",
  },
  {
    title: "One alert per event",
    body: "Repeated failures for the same incident are folded into a single notification, so a long outage does not flood your inbox.",
  },
];

export default function FeaturesPage() {
  return (
    <>
      <section className="py-16 sm:py-20">
        <p className="text-sm font-medium text-muted-foreground">Features</p>
        <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight">
          Everything SiteWatch checks for you.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted-foreground">
          Monitoring runs on its own schedule, so it keeps working when your
          browser is closed and alerts reach you by email.
        </p>
        <div className="mt-8">
          <Button asChild size="lg">
            <Link href="/sign-up">Monitor your first site</Link>
          </Button>
        </div>
      </section>

      <section className="grid gap-8 border-t py-16 sm:grid-cols-2 lg:grid-cols-3">
        {CHECKS.map((check) => (
          <div key={check.title} className="space-y-2">
            <check.icon className="size-5 text-muted-foreground" />
            <h2 className="text-base font-medium">{check.title}</h2>
            <p className="text-sm text-muted-foreground">{check.body}</p>
          </div>
        ))}
      </section>

      <section className="border-t py-16">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold tracking-tight">
            Fewer, quieter alerts
          </h2>
          <p className="max-w-xl text-sm text-muted-foreground">
            The point of monitoring is to know, not to be interrupted. SiteWatch
            confirms a problem before it tells you about it.
          </p>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {STATES.map((state) => (
            <Card key={state.title}>
              <CardContent className="space-y-1">
                <h3 className="text-sm font-medium">{state.title}</h3>
                <p className="text-sm text-muted-foreground">{state.body}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
