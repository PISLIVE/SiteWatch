import Link from "next/link";
import { Activity, BellRing, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";

const FEATURES = [
  {
    icon: Activity,
    title: "Availability and response time",
    body: "Every site is checked on a schedule. You see whether it is up, degraded or down, and how fast it answered.",
  },
  {
    icon: BellRing,
    title: "Alerts while you sleep",
    body: "SiteWatch keeps checking after you close the laptop, and emails you the moment something breaks or recovers.",
  },
  {
    icon: ShieldCheck,
    title: "SSL expiry warnings",
    body: "Certificate expiry is tracked for you, with enough notice to renew before a site goes dark.",
  },
];

export default function Home() {
  return (
    <>
      <section className="py-16 sm:py-24">
        <p className="text-sm font-medium text-muted-foreground">
          Website health monitoring
        </p>
        <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Know when your website needs attention.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted-foreground">
          Add the sites you depend on. SiteWatch checks them around the
          clock and tells you when one goes down, slows down or is about to
          lose its SSL certificate.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button asChild size="lg">
            <Link href="/sign-up">Monitor your first site</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/features">See what it checks</Link>
          </Button>
        </div>
      </section>

      <section className="grid gap-8 border-t py-16 sm:grid-cols-3">
        {FEATURES.map((feature) => (
          <div key={feature.title} className="space-y-2">
            <feature.icon className="size-5 text-muted-foreground" />
            <h2 className="text-base font-medium">{feature.title}</h2>
            <p className="text-sm text-muted-foreground">{feature.body}</p>
          </div>
        ))}
      </section>
    </>
  );
}
