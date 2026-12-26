// Runs the type check or the lint a part at a time, and says what each took:
//
//   bun tools/parts.ts types                 every part, one after another
//   bun tools/parts.ts types app server      these alone
//   bun tools/parts.ts lint                  the same for the lint
//   bun tools/parts.ts types --budget        and fails when a part takes more than it may
//   bun tools/parts.ts lint --except app     every part but these, so a part added later is still run
//
// A machine an agent works on has 4 cores and 15 GB. A check that doesn't fit there is killed
// before it answers, and work is pushed unread. CI passes --budget, so a part that outgrows such a
// machine fails by name on the push that did it.

// The little of the runtime this uses, named here: the root has no types for Bun or Node, and
// adding them would hand every package their globals.
declare const process: {
	readonly argv: ReadonlyArray<string>
	readonly env: Readonly<Record<string, string | undefined>>
	readonly stdout: { readonly write: (text: string) => void }
	readonly stderr: { readonly write: (text: string) => void }
	readonly exit: (code: number) => never
}
declare const Bun: {
	readonly spawn: (
		command: ReadonlyArray<string>,
		options: {
			readonly stdio: readonly ["ignore", "inherit", "inherit"]
			readonly env: Readonly<Record<string, string | undefined>>
		},
	) => {
		readonly exited: Promise<number>
		/** the most memory it or anything it ran held at once, in bytes, once it ended */
		readonly resourceUsage: () => { readonly maxRSS: number } | undefined
	}
}

const MOST_MEGABYTES = 8 * 1024
// 6 minutes: shared runners took 161 to 269 s over the same files, by the clock and by the processor
// alike, so a limit near the usual time fails on a slow runner and not on what was pushed
const MOST_SECONDS = 6 * 60

// Both tools are Go programs: near this they give memory back rather than ask for more. It is under
// the budget, so one that can't work in it is seen to go over.
const MEMORY = { GOMEMLIMIT: "6GiB" }

// The lint's type reader keeps a set of types for each core it is given, worked out again for each.
// On one core the app's tests take 5 GB and 75 seconds; on four, 15 GB and four and a half minutes.
const LINT = { ...MEMORY, GOGC: "40", GOMAXPROCS: "1" }

// Each of the compiler's checkers works out for itself the types its files share, and nearly all of
// kira's types are shared. Four, its usual number, take twice the memory of two and longer. The app
// is checked by one: two of them hold 10 GB.
const types = (project: string, checkers = 2) => [
	"effect-tsgo",
	"tsc",
	"--noEmit",
	"--checkers",
	String(checkers),
	"-p",
	project,
]

const lint = (paths: ReadonlyArray<string>, without: ReadonlyArray<string> = []) => [
	"effect-tsgo",
	"oxlint",
	"--type-aware",
	"--deny-warnings",
	"--threads=1",
	...without.map((path) => `--ignore-pattern=${path.endsWith("*") ? path : `${path}/**`}`),
	...paths,
]

const KIT = "apps/app/src/ui/uicontext"
const TESTS = "apps/app/test"
const LINTED: ReadonlyMap<string, string> = new Map([
	["packages", "packages"],
	["server", "apps/server"],
	["door", "apps/door"],
	["connector", "apps/connector"],
	["app", "apps/app/src"],
])

const PARTS = new Map<string, ReadonlyMap<string, ReadonlyArray<string>>>([
	[
		"types",
		new Map([
			["root", types(".")],
			["board", types("packages/board")],
			["wire", types("packages/wire")],
			["server", types("apps/server")],
			["door", types("apps/door")],
			["connector", types("apps/connector")],
			["app", types("apps/app", 1)],
		]),
	],
	[
		"lint",
		new Map([
			...Array.from(LINTED, ([name, path]) => [name, lint([path], [KIT])] as const),
			// by their first letter, about half in each: together they came within half a gigabyte of the budget
			["tests-a-d", lint([TESTS], [`${TESTS}/[!A-Da-d]*`])],
			["tests-e-z", lint([TESTS], [`${TESTS}/[A-Da-d]*`])],
			["kit", lint([KIT])],
			// whatever no part above names, so a new folder is linted from its first day
			["rest", lint(["."], [...LINTED.values(), TESTS])],
		]),
	],
])

const [kind = "", ...asked] = process.argv.slice(2)
const budgeted = asked.includes("--budget")
const words = asked.filter((word) => word !== "--budget")
const split = words.indexOf("--except")
const names = split < 0 ? words : words.slice(0, split)
const except = split < 0 ? [] : words.slice(split + 1)
const parts = PARTS.get(kind)
if (parts === undefined) {
	process.stderr.write(`Say which check: ${[...PARTS.keys()].join(" or ")}.\n`)
	process.exit(2)
}
const unknown = [...names, ...except].filter((name) => !parts.has(name))
if (unknown.length > 0) {
	process.stderr.write(
		`No part of ${kind} is called ${unknown.join(" or ")}: there are ${[...parts.keys()].join(", ")}.\n`,
	)
	process.exit(2)
}

const took: Array<string> = []
let failed = false
for (const [name, command] of parts) {
	if ((names.length > 0 && !names.includes(name)) || except.includes(name)) {
		continue
	}
	const began = performance.now()
	const run = Bun.spawn(command, {
		stdio: ["ignore", "inherit", "inherit"],
		env: { ...process.env, ...(kind === "lint" ? LINT : MEMORY) },
	})
	const code = await run.exited
	const seconds = Math.round((performance.now() - began) / 1000)
	const megabytes = Math.round((run.resourceUsage()?.maxRSS ?? 0) / 1024 / 1024)
	const over = budgeted && (megabytes > MOST_MEGABYTES || seconds > MOST_SECONDS)
	failed ||= code !== 0 || over
	took.push(
		`${kind} ${name}: ${megabytes} MB, ${seconds} s${code === 0 ? "" : ", failed"}${
			over ? `, over its budget of ${MOST_MEGABYTES} MB and ${MOST_SECONDS} s` : ""
		}`,
	)
}
process.stdout.write(`${took.join("\n")}\n`)
process.exit(failed ? 1 : 0)

export {}
