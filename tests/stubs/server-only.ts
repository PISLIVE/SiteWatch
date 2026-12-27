/**
 * Stub for the `server-only` package.
 *
 * The real package throws when imported outside a React Server Component,
 * which is exactly the protection we want in the app. In tests we import
 * server modules directly, so the guard is replaced by this no-op.
 */
export {};
