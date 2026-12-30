import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
	worker: {
		name: "weibo-reader",
		compatibilityDate: "2026-12-20",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint: "./src/worker/index.ts",
		observability: {
			enabled: true,
			logs: {
				enabled: true,
				invocationLogs: true,
				headSamplingRate: 1,
			},
			traces: {
				enabled: true,
				headSamplingRate: 0.1,
			},
		},
		assets: {
			notFoundHandling: "single-page-application",
			runWorkerFirst: ["/api/*", "/weibo/*", "/healthz"],
		},
		triggers: [
			triggers.scheduled({
				schedule: "*/15 * * * *",
			}),
		],
		env: {
			DB: bindings.d1({
				name: "weibo-reader-db",
				id: "dd343138-9eea-4450-93db-44984ea01be9",
			}),
			ASSETS: bindings.assets(),
		},
	},
});
