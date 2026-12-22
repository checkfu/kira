// Checks what this branch changes, and what could break by it, before it is pushed:
//
//   bun run check:changed
//
// The changed files' format; the types of each part that holds one, and of every part that imports
// it, directly or through another; the changed tests; and for a minute, the tests of its own package
// that reach a changed source. What is left of those, the other packages' tests and the lint are
// CI's: this is meant to be done in two minutes.

import { execFileSync, spawn } from "node:child_process"
import { existsSync } from "node:fs"
const MOST_RELATED = 60_000
const git = (...words: ReadonlyArray<string>) => execFileSync("git", words, { encoding: "utf8" })
const paths = (command: string, ...words: ReadonlyArray<string>) =>
	git(command, "-z", ...words)
		.split("\0")
		.filter((file) => file !== "")

/** The parts as tools/parts.ts names them, and where each lives. */
const PARTS = new Map([
	["board", "packages/board"],
	["wire", "packages/wire"],
	["server", "apps/server"],
	["door", "apps/door"],
	["connector", "apps/connector"],
	["app", "apps/app"],
])
const ROOT = "root"
const partOf = (file: string) =>
	[...PARTS].find(([, dir]) => file.startsWith(`${dir}/`))?.[0] ?? ROOT

// what main lacks, and what is not committed yet
const base = git("merge-base", "origin/main", "HEAD").trimEnd()
const changed = [
	...new Set([
		...paths("diff", "--name-only", "--diff-filter=d", base),
		...paths("ls-files", "--others", "--exclude-standard"),
	]),
]
const removed = paths("diff", "--name-only", "--diff-filter=D", base)
const code = (files: ReadonlyArray<string>) => files.filter((file) => /\.tsx?$/u.test(file))

if (changed.length + removed.length === 0) {
	process.stdout.write("Nothing is changed against origin/main.\n")
	process.exit(0)
}

/** Every import that leaves its own part: the file, and the part it reaches. */
const IMPORT = String.raw`from "(@kira/[a-z]+|(\.\./)+(apps|packages)/[a-z]+)`
// git grep -z separates the path from the match with NUL. Only the match ends in a newline.
const matches = git("grep", "-zoE", IMPORT, "--", "*.ts").matchAll(/([^\0]+)\0(.+)\n/gu)
const crossings = Array.from(matches).flatMap(([, file = "", found = ""]) => {
	const from = partOf(file)
	const to = /[a-z]+$/u.exec(found)?.[0] ?? ""
	return to === from || !PARTS.has(to) ? [] : [{ from, to, ships: file.includes("/src/") }]
})

const isTest = (file: string) => file.endsWith(".test.ts")
// a changed test is its own part's alone: nothing imports one
const touched = new Set(code([...changed, ...removed]).map(partOf))
const spread = new Set(
	code([...changed, ...removed])
		.filter((file) => !isTest(file))
		.map(partOf),
)
// what ships passes a change on to whatever imports it, and so on until nothing is added
for (let before = -1; before !== spread.size;) {
	before = spread.size
	for (const { from, to, ships } of crossings) {
		if (ships && spread.has(to)) {
			spread.add(from)
		}
	}
}
// a test that imports another part is checked with it, and passes nothing on
for (const { from, to } of crossings) {
	if (spread.has(to)) {
		touched.add(from)
	}
}
for (const part of spread) {
	touched.add(part)
}

const took: Array<string> = []
let failed = false
/** Runs one check. One given `most` is stopped then, and says so: what it had not failed stands. */
const step = (name: string, [command = "", ...words]: ReadonlyArray<string>, cwd = ".", most = 0) =>
	new Promise<void>((resolve) => {
		const began = performance.now()
		const run = spawn(command, words, { cwd, stdio: ["ignore", "inherit", "inherit"] })
		let stopped = false
		const stop =
			most === 0
				? undefined
				: setTimeout(() => {
						stopped = true
						run.kill()
					}, most)
		run.on("close", (code) => {
			clearTimeout(stop)
			const bad = code !== 0 && !stopped
			failed ||= bad
			took.push(
				`${name}: ${Math.round((performance.now() - began) / 1000)} s${bad ? ", failed" : ""}${
					stopped ? ", stopped there with none failed: CI runs the rest" : ""
				}`,
			)
			resolve()
		})
	})

if (changed.length > 0) {
	await step("format", ["oxfmt", "--check", "--no-error-on-unmatched-pattern", ...changed])
}

const types = (parts: ReadonlyArray<string>) =>
	parts.length === 0
		? Promise.resolve()
		: step(`types of ${parts.join(", ")}`, ["bun", "tools/parts.ts", "types", ...parts])

const vitest = (how: string) => ["node_modules/.bin/vitest", how, "--bail=1", "--maxWorkers=2"]
/** Whether the part runs vitest at all: a part with none (wire) has no tests to reach with. */
const tested = (dir: string) => existsSync(`${dir}/node_modules/.bin/vitest`)

const tests = async () => {
	for (const [part, dir] of PARTS) {
		const own = code(changed)
			.filter((file) => partOf(file) === part)
			.map((file) => file.slice(dir.length + 1))
		const changedTests = own.filter(isTest)
		const sources = own.filter((file) => !isTest(file))
		if (changedTests.length > 0 && tested(dir)) {
			await step(`changed tests of ${part}`, [...vitest("run"), ...changedTests], dir)
		}
		if (sources.length > 0 && tested(dir)) {
			await step(
				`tests that reach them in ${part}`,
				[...vitest("related"), "--run", "--passWithNoTests", ...sources],
				dir,
				MOST_RELATED,
			)
		}
	}
}

// side by side: the app's type check is as long as all the others', and the tests as either. The
// three hold 10 GB at most
await Promise.all([
	types([...touched].filter((part) => part === "app")),
	types([...touched].filter((part) => part !== "app")),
	tests(),
])

process.stdout.write(`${took.join("\n")}\n`)
process.exit(failed ? 1 : 0)
