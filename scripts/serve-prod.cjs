/**
 * Standalone production runner for weibo-reader using Miniflare (no Vite dev server).
 *
 * CommonJS (.cjs) is used to avoid ESM/CJS interop issues inside miniflare bundles.
 *
 * Startup sequence:
 *   1. Run `cf d1 migrations apply <dbId> --local --persist-to <stateDir>` before
 *      starting Miniflare (official CLI tracks applied migrations in d1_migrations
 *      so non-idempotent ALTER TABLE statements are never re-run).
 *   2. Start Miniflare with the production bundle + Static Assets pointing at the
 *      same D1 database id and <stateDir>/v3 persistence root, then run scheduled
 *      ticks on an interval via Miniflare's /cdn-cgi/handler/scheduled endpoint.
 *
 * Environment variables:
 *   HOST              listen host (default: 0.0.0.0)
 *   PORT              listen port (default: 3100)
 *   WEIBO_STATE_DIR   D1 SQLite + cache persistence dir (default: ./data/weibo-reader)
 *   SESSION_SECRET    session signing secret (optional; app falls back to D1-stored secret)
 *   ACCESS_PASSWORD   optional env-locked login password
 *   CRON_INTERVAL_MS  scheduled sync interval in ms (default: 15 min, min 60s)
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const rootDir = path.resolve(__dirname, "..");
const buildRoot =
  process.env.WEIBO_BUILD_DIR ||
  path.join(rootDir, ".cloudflare/output/v1/workers/default");
const bundleDir = process.env.WEIBO_BUNDLE_DIR || path.join(buildRoot, "bundle");
const assetsDir = process.env.WEIBO_ASSETS_DIR || path.join(buildRoot, "assets");
const configPath =
  process.env.WEIBO_CONFIG_PATH || path.join(buildRoot, "worker.config.json");
const stateDir = path.resolve(
  process.env.WEIBO_STATE_DIR || path.join(rootDir, "data/weibo-reader")
);

const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 3100);
const cronIntervalMs = Math.max(
  60_000,
  Number(process.env.CRON_INTERVAL_MS || 15 * 60 * 1000)
);

const workerConfig = fs.existsSync(configPath)
  ? JSON.parse(fs.readFileSync(configPath, "utf8"))
  : {};
const databaseId = workerConfig.env?.DB?.id || "dd343138-9eea-4450-93db-44984ea01be9";
const runWorkerFirst = workerConfig.assets?.runWorkerFirst || [
  "/api/*",
  "/weibo/*",
  "/healthz",
];
const notFoundHandling =
  workerConfig.assets?.notFoundHandling || "single-page-application";

const bindings = {};
if (process.env.SESSION_SECRET) bindings.SESSION_SECRET = process.env.SESSION_SECRET;
if (process.env.ACCESS_PASSWORD) bindings.ACCESS_PASSWORD = process.env.ACCESS_PASSWORD;

function applyMigrationsCli() {
  fs.mkdirSync(stateDir, { recursive: true });
  const cfEntry = fs.realpathSync(path.join(rootDir, "node_modules/.bin/cf"));
  const res = spawnSync(
    process.execPath,
    [
      cfEntry,
      "d1",
      "migrations",
      "apply",
      databaseId,
      "--local",
      "--dir",
      path.join(rootDir, "migrations"),
      "--persist-to",
      stateDir,
    ],
    {
      cwd: rootDir,
      input: "y\n",
      encoding: "utf8",
      timeout: 120_000,
      env: { ...process.env, CI: "1" },
    }
  );
  if (res.status !== 0) {
    throw new Error(
      `cf d1 migrations apply failed (exit ${res.status}): ${(res.stderr || res.stdout || "").slice(-1500)}`
    );
  }
  console.log(`[weibo-reader] local D1 migrations up to date (persist=${stateDir})`);
}

let mf = null;
let cronRunning = false;
async function runScheduledTick() {
  if (cronRunning) return;
  cronRunning = true;
  try {
    const worker = await mf.getWorker("weibo-reader");
    const res = await worker.scheduled({
      cron: "*/15 * * * *",
      scheduledTime: Date.now(),
      noRetry: true,
    });
    if (res && res.outcome && res.outcome !== "ok") {
      console.error("[weibo-reader] scheduled tick outcome:", res.outcome);
    }
  } catch (err) {
    console.error("[weibo-reader] scheduled tick failed:", err?.message || err);
  } finally {
    cronRunning = false;
  }
}

async function main() {
  applyMigrationsCli();

  const mfOptions = convertV4MiniflareOptions({
    name: "weibo-reader",
    scriptPath: path.join(bundleDir, "index.js"),
    modules: true,
    modulesRoot: bundleDir,
    compatibilityDate: workerConfig.compatibilityDate || "2026-12-20",
    compatibilityFlags: workerConfig.compatibilityFlags || ["nodejs_compat"],
    d1Databases: { DB: databaseId },
    bindings,
    assets: {
      directory: assetsDir,
      binding: "ASSETS",
      run_worker_first: runWorkerFirst,
      assetConfig: {
        not_found_handling: notFoundHandling,
      },
    },
    host,
    port,
  });
  mfOptions.resourcePersistencePath = path.join(stateDir, "v3");
  mfOptions.workers[0].config.assets.hasUserWorker = true;

  mf = new Miniflare(mfOptions);
  await mf.ready;

  const cronStartupDelayMs = Math.max(
    1000,
    Number(process.env.CRON_STARTUP_DELAY_MS || 15_000)
  );
  const cronTimer = setInterval(runScheduledTick, cronIntervalMs);
  const startupTimer = setTimeout(runScheduledTick, cronStartupDelayMs);

  console.log(
    `[weibo-reader] serving on http://${host}:${port} (interval=${cronIntervalMs}ms, stateDir=${stateDir})`
  );

  async function shutdown(signal) {
    console.log(`[weibo-reader] received ${signal}, shutting down`);
    clearInterval(cronTimer);
    clearTimeout(startupTimer);
    setTimeout(() => process.exit(0), 3000);
    await mf.dispose().catch(() => {});
    process.exit(0);
  }
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[weibo-reader] fatal startup error:", err?.message || err);
  process.exit(1);
});
