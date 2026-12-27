/**
 * A Bun plugin that neutralises the `server-only` guard.
 *
 * The `server-only` package throws when a module is imported outside a
 * React Server Component. That guard is right for the Next.js app and wrong
 * for the monitoring worker, which is a plain Node process and never reaches
 * a browser bundle.
 *
 * This shim is loaded with `--preload` so the worker can import the same
 * modules the web app does, without weakening the guard inside Next.js.
 */

import { plugin } from "bun";

plugin({
  name: "server-only",
  setup(build) {
    build.module("server-only", () => ({
      exports: {},
      loader: "object",
    }));
  },
});
