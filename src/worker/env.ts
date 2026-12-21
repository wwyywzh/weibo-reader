/**
 * Runtime bindings type extending wrangler-generated `Env` with optional secrets
 * injected via `wrangler secret put` or Cloudflare Secrets API.
 */
export interface AppEnv extends Env {
  ACCESS_PASSWORD?: string;
  SESSION_SECRET?: string;
}
