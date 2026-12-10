import cloudflare from "@cloudflare/oxlint-config"
import { strict as effectStrict } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "oxlint"

// Cloudflare's rules plus Effect's strict preset, with the changes below.
export default defineConfig({
	...cloudflare,
	extends: [effectStrict],
	rules: {
		...cloudflare.rules,

		// Effect rules the strict preset leaves out.
		"effecttsgo/any-unknown-in-error-context": "error",
		"effecttsgo/crypto-random-uuid-in-effect": "error",
		"effecttsgo/effect-try-without-catch": "error",
		"effecttsgo/global-console-in-effect": "error",
		"effecttsgo/global-date-in-effect": "error",
		"effecttsgo/global-fetch-in-effect": "error",
		"effecttsgo/global-random-in-effect": "error",
		"effecttsgo/global-timers-in-effect": "error",
		"effecttsgo/map-map-error-to-map-both": "error",
		"effecttsgo/nested-effect-gen-yield": "error",
		"effecttsgo/prefer-schema-type-property": "error",
		"effecttsgo/process-env-in-effect": "error",
		"effecttsgo/promise-all-in-effect": "error",
		"effecttsgo/promise-race-in-effect": "error",
		"effecttsgo/provide-merge-all-to-array": "error",
		"effecttsgo/schema-union-of-literals": "error",
		"effecttsgo/service-not-as-class": "error",
		"effecttsgo/unsafe-effect-type-assertion": "error",
		// Effect's unstable and experimental modules are allowed.
		"effecttsgo/experimental-api-usage": "off",
		"effecttsgo/unstable-api-usage": "off",

		// No escape hatches: no @ts-expect-error and no lint-disable comments.
		"@typescript-eslint/ban-ts-comment": ["error", { "ts-expect-error": true }],
		"no-warning-comments": [
			"error",
			{ terms: ["@nocommit", "oxlint-disable", "eslint-disable"], location: "anywhere" },
		],

		// Rules Cloudflare's preset leaves out.
		"import/no-cycle": "error",
		"import/no-duplicates": "error",
		"no-proto": "error",
		"no-sequences": "error",
		"promise/no-new-statics": "error",
		"promise/valid-params": "error",

		// Effect modules are imported as namespaces (import * as Effect), and
		// exactOptionalPropertyTypes needs conditional spreads to leave a key out.
		"import-x/no-namespace": "off",
		"quality/no-conditional-empty-object-spread": "off",
	},
})
