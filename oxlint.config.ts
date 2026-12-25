import cloudflare from "@cloudflare/oxlint-config"
import { strict as effectStrict } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "oxlint"

// The board is the bottom of the repo: it imports no other kira package, by name or by path.
const boardStandsAlone = [
	{ group: ["@kira/**"], message: "The board imports no other kira package." },
	{ group: ["**/apps/**"], message: "The board imports nothing from an app." },
]

export default defineConfig({
	...cloudflare,
	extends: [effectStrict],
	ignorePatterns: ["apps/www/.astro/**", "apps/www/dist/**", "apps/www/public/demo/**"],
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
			// what the interface kit still breaks. Every other rule holds there. A rule leaves this list
			// once the kit keeps it, and none is added. Why each stays:
			files: ["apps/app/src/ui/uicontext/**"],
			rules: {
				// Html.Element's type parameters are invariant (Truncated.ts), the shell's slots are checked as
				// one inferred object (AppShell.ts mountShell) and the root's mount leaves the pages' needs
				// open (createApp.ts): none can be said without `any`
				"@typescript-eslint/no-explicit-any": "off",
				// what follows from those `any`s: mountShell's value and ContextMenu.ts's trigger
				"@typescript-eslint/no-unsafe-assignment": "off",
				"@typescript-eslint/no-unsafe-call": "off",
				"@typescript-eslint/no-unsafe-return": "off",
				// the one place open requirements are closed (app/closed.ts), and the layer that stands them up
				// (app/Connection.ts, app/createApp.ts)
				"effecttsgo/any-unknown-in-error-context": "off",
				"effecttsgo/unsafe-effect-type-assertion": "off",
			},
		},
		{
			// where the kit asserts a type the checker cannot follow, each for a reason no guard can state;
			// none is added
			files: [
				// the root closes the pages' open requirements and stands up the layer that meets them
				"apps/app/src/ui/uicontext/components/app/closed.ts",
				"apps/app/src/ui/uicontext/components/app/Connection.ts",
				"apps/app/src/ui/uicontext/components/app/createApp.ts",
				// the shell's slots are one inferred object, and its CSS variables stand for display keywords
				"apps/app/src/ui/uicontext/components/AppShell.ts",
				// a task's or action's Schema is kept as any Schema and read back as a codec for its JSON
				// Schema, and a decoded message goes to checks that each name their own case
				"apps/app/src/ui/uicontext/components/agent/Agent.ts",
				"apps/app/src/ui/uicontext/components/agent/AgentPage.ts",
				// WebMCP is a draft: a tool and its answer are taken as the draft's types give them
				"apps/app/src/ui/uicontext/components/agent/WebMcp.ts",
				// StyleX types name cursor keywords only, so the rotate cursor's url passes as one
				"apps/app/src/ui/uicontext/components/canvas/Viewport.ts",
				// Html.Element's type parameters are invariant: a builder given back is the builder taken
				"apps/app/src/ui/uicontext/components/ContextMenu.ts",
				"apps/app/src/ui/uicontext/components/Truncated.ts",
				// a handler picked by an event's tag is that tag's handler, a link no union carries
				"apps/app/src/ui/uicontext/components/Emit.ts",
				// the provider's view, the filled props it hands back the same, and a key made into a field
				"apps/app/src/ui/uicontext/components/Locale.ts",
				// one value or two, as the caller's generic said
				"apps/app/src/ui/uicontext/components/Slider.ts",
				// a Style and StyleX's input differ only in how themes are written
				"apps/app/src/ui/uicontext/components/Sx.ts",
			],
			rules: {
				"@typescript-eslint/no-unsafe-type-assertion": "off",
			},
		},
		{
			// the dev stand-in for the agent service (never deployed): it reads outside JSON and the process's
			// own arguments, so what the types cannot know of them is said here rather than coded around
			files: ["apps/server/tools/**"],
			rules: {
				"@typescript-eslint/no-unnecessary-type-assertion": "off",
				"@typescript-eslint/no-unsafe-argument": "off",
				"@typescript-eslint/no-unsafe-assignment": "off",
				"@typescript-eslint/no-unsafe-call": "off",
				"@typescript-eslint/no-unsafe-member-access": "off",
				"@typescript-eslint/no-unsafe-return": "off",
				"@typescript-eslint/no-unsafe-type-assertion": "off",
				"effecttsgo/prefer-typed-schema-decoder": "off",
				"quality/no-chained-type-assertions": "off",
				"quality/no-object-parameters": "off",
			},
		},
		{
			// a test's small helper stays beside the checks that use it, where it is read
			files: ["**/test/**"],
			rules: { "unicorn/consistent-function-scoping": "off" },
		},
		{
			// a page runs these two functions from their own text alone, so what they use stands inside them
			files: ["apps/connector/src/PickScript.ts"],
			rules: { "unicorn/consistent-function-scoping": "off" },
		},
		{
			// a test's database holds the platform's limits and takes back what a refused write began:
			// one opened by hand does neither, and passes what fails once deployed
			files: ["apps/*/test/**", "packages/board/test/**/*.test.ts"],
			rules: {
				"no-restricted-imports": [
					"error",
					{
						paths: [
							{
								name: "node:sqlite",
								message:
									"Take `memory` from packages/board/test/sqlite.ts, which is as strict as a Durable Object.",
							},
						],
					},
				],
			},
		},
		{
			// the test that draws the whole app, and the one scene helper: a page's needs are open in
			// its type, and they say the world meets them through the kit's `closed` (components/app/closed.ts)
			files: ["apps/app/test/Outsider.test.ts", "apps/app/test/scene.ts"],
			rules: { "effecttsgo/any-unknown-in-error-context": "off" },
		},
		{
			// a failed read keeps its last answer, and a page would go on showing what its reader may not
			// have any more. The one helper that says when it may be shown is StillOpen.ts
			files: ["apps/app/src/**"],
			rules: {
				"no-restricted-properties": [
					"error",
					...["value", "getOrElse"].map((property) => ({
						object: "AsyncResult",
						property,
						message: "Take what a read gave with `stillOpen` (apps/app/src/StillOpen.ts).",
					})),
				],
			},
		},
		{
			// the helper itself, and the kit, which knows none of kira's refusals
			files: ["apps/app/src/StillOpen.ts", "apps/app/src/ui/uicontext/**"],
			rules: { "no-restricted-properties": "off" },
		},
		{
			files: ["packages/board/src/**"],
			rules: {
				"no-restricted-imports": ["error", { patterns: boardStandsAlone }],
				// the board is given the time, its ids and its log by whoever runs it. `new Date(at)` reads no
				// clock, and effecttsgo/global-date flags it too: the clock is named here, and `new Date()`
				// in Boundaries.test.ts.
				"no-restricted-properties": [
					"error",
					{
						object: "Date",
						property: "now",
						message: "The board is given the time: take it as `at` or `now`.",
					},
				],
				"effecttsgo/crypto-random-uuid": "error",
				"effecttsgo/global-console": "error",
				"effecttsgo/global-fetch": "error",
				"effecttsgo/global-random": "error",
				"effecttsgo/global-timers": "error",
			},
		},
		{
			files: ["apps/server/src/**", "apps/door/src/**", "packages/wire/src/**"],
			rules: {
				"effecttsgo/crypto-random-uuid": "error",
				"effecttsgo/deterministic-keys": "error",
				"effecttsgo/effect-fn-opportunity": "error",
				"effecttsgo/global-console": "error",
				"effecttsgo/global-date": "error",
				"effecttsgo/global-fetch": "error",
				"effecttsgo/global-random": "error",
				"effecttsgo/global-timers": "error",
				"effecttsgo/process-env": "error",
			},
		},
		{
			// Astro injects the `Astro` global in component frontmatter
			files: ["apps/www/**/*.astro"],
			globals: { Astro: "readonly" },
		},
		{
			// an app imports the core and the shared contract, never another app (Boundaries.test.ts)
			files: ["apps/*/src/**"],
			rules: {
				"no-restricted-imports": [
					"error",
					{
						patterns: [
							{
								group: [
									"@kira/app",
									"@kira/app/**",
									"@kira/server",
									"@kira/server/**",
									"@kira/door",
									"@kira/door/**",
									"@kira/connector",
									"@kira/connector/**",
								],
								message: "An app imports the board and wire, never another app.",
							},
						],
					},
				],
			},
		},
	],
})
