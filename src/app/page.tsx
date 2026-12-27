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
    <div className="flex min-h-svh flex-col bg-background">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-6">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span
            aria-hidden
            className="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground"
          >
            SW
          </span>
          SiteWatch
        </Link>
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/sign-in">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/sign-up">Get started</Link>
          </Button>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4">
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
              <Link href="/sign-in">Sign in</Link>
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
      </main>

      <footer className="border-t">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 text-sm text-muted-foreground">
          SiteWatch — website health monitoring.
        </div>
      </footer>
    </div>
  );
}
