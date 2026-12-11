import cloudflare from "@cloudflare/oxlint-config"
import { strict as effectStrict } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "oxlint"

// Kira's packages may import only the ones listed, and only by package name: an app imports
// only core and the kit, and core imports only the kit. A file path into another package
// ("../../tasks/src/...") or into an app is refused too. An app may also import another
// app's published contract (its *.contract.ts files); AppsImportOnlyTheCore in
// packages/domain/test checks that only types come through, and covers every app.
const onlyFrom = (allowed: ReadonlyArray<string>, contracts = false) => [
	{
		group: [
			"@kira/**",
			...allowed.map((name) => `!@kira/${name}/**`),
			...(contracts ? ["!@kira/*/*.contract"] : []),
		],
		message: "An app imports only @kira/core and @kira/kit; core imports only @kira/kit.",
	},
	{
		group: [
			...["kit", "core", "tasks", "code", "domain", "apps"].map((name) => `**/${name}/**`),
			"!@alchemy.run/**",
		],
		message: "Import another package by its name, never by a file path into it.",
	},
]

export default defineConfig({
	...cloudflare,
	extends: [effectStrict],
	// tools/from-domain: run once at the switch from the old storage, then deleted.
	ignorePatterns: ["apps/app/src/ui/uicontext/**", "tools/from-domain/**"],
	rules: {
		...cloudflare.rules,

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
		"effecttsgo/experimental-api-usage": "off",
		"effecttsgo/unstable-api-usage": "off",

		// No escape hatches: no @ts-expect-error and no lint-disable comments.
		"@typescript-eslint/ban-ts-comment": ["error", { "ts-expect-error": true }],
		"no-warning-comments": [
			"error",
			{ terms: ["@nocommit", "oxlint-disable", "eslint-disable"], location: "anywhere" },
		],

		"import/no-cycle": "error",
		"import/no-duplicates": "error",
		"no-proto": "error",
		"no-sequences": "error",
		"promise/no-new-statics": "error",
		"promise/valid-params": "error",

		"import-x/no-namespace": "off",
		"quality/no-conditional-empty-object-spread": "off",
	},
	overrides: [
		...(cloudflare.overrides ?? []),
		{
			files: ["packages/kit/**"],
			rules: { "no-restricted-imports": ["error", { patterns: onlyFrom([]) }] },
		},
		{
			files: ["packages/core/**"],
			rules: { "no-restricted-imports": ["error", { patterns: onlyFrom(["kit"]) }] },
		},
		{
			files: ["packages/tasks/**", "packages/code/**"],
			rules: {
				"no-restricted-imports": ["error", { patterns: onlyFrom(["kit", "core"], true) }],
			},
		},
	],
})
