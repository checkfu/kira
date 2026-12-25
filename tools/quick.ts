// Says in seconds whether what stands here can run at all, before it is merged and after main is
// brought in:
//
//   bun run check:quick
//
// It is for the faults a merge leaves: a name used and never defined, an import of what its file
// no longer exports, files that wait for each other as they load, an edited migration, a board that
// throws at its first row. It is no full pass, and its answer says what it left out.

import { existsSync } from "node:fs"

// The little of the runtime this uses, named here: the root has no types for Bun.
interface Resolving {
	readonly path: string
	readonly importer: string
}
interface Building {
	readonly onResolve: (
		of: { readonly filter: RegExp },
		answer: (asked: Resolving) =>
			| {
					readonly path: string
					readonly namespace?: string
					readonly external?: boolean
			  }
			| undefined,
	) => void
	readonly onLoad: (
		of: { readonly filter: RegExp; readonly namespace: string },
		answer: () => { readonly contents: string; readonly loader: "js" },
	) => void
}
declare const Bun: {
	readonly spawn: (
		command: ReadonlyArray<string>,
		options: {
			readonly cwd: string
			readonly stdio: readonly ["ignore", "pipe", "pipe"]
			readonly timeout: number
		},
	) => {
		readonly stdout: ReadableStream<Uint8Array<ArrayBuffer>>
		readonly stderr: ReadableStream<Uint8Array<ArrayBuffer>>
		readonly exited: Promise<number>
		readonly signalCode: string | null
	}
	readonly resolveSync: (name: string, from: string) => string
	readonly build: (options: {
		readonly entrypoints: ReadonlyArray<string>
		readonly target: "bun"
		readonly throw: false
		readonly plugins: ReadonlyArray<{
			readonly name: string
			readonly setup: (build: Building) => void
		}>
	}) => Promise<{
		readonly success: boolean
		readonly logs: ReadonlyArray<{
			readonly message: string
			readonly position: { readonly file: string; readonly line: number } | null
		}>
	}>
}

const NOT_CHECKED =
	"Not checked: types, the whole lint, the test suites, and anything in a browser or on a stage."
/** A part takes a few seconds. One that takes this long hangs, or the machine has no room for it. */
const MOST = 90_000
/** What a part prints is for one screen: the first lines name what is wrong. */
const LINES = 25

/** One part: what it looks for, what to do when it finds it, and its findings, empty when all is well. */
interface Part {
	readonly name: string
	readonly mend: string
	readonly find: () => Promise<string>
}

/** What a command says and whether it ended well. */
const ran = async (command: ReadonlyArray<string>, cwd = ".") => {
	const run = Bun.spawn(command, { cwd, stdio: ["ignore", "pipe", "pipe"], timeout: MOST })
	const [out, err, code] = await Promise.all([
		new Response(run.stdout).text(),
		new Response(run.stderr).text(),
		run.exited,
	])
	const late = run.signalCode === null ? "" : `Stopped by ${run.signalCode}: it did not finish.\n`
	return { ok: code === 0, said: `${late}${out}${err}`.trim() }
}
/** What it says when it did not end well: a command that fails in silence is a finding too. */
const faults = async (command: ReadonlyArray<string>) => {
	const { ok, said } = await ran(command)
	return ok ? "" : said || `${command.join(" ")} failed and said nothing.`
}

/**
 * Bundles every file in memory and writes nothing: the bundler follows each import, so it names a file
 * that does not parse, one that is not there, and a name its file does not export. It stops at the
 * first of the last kind. Other packages stay out of it. A missing type is the type check's to find.
 */
const imports = async () => {
	const { ok, said } = await ran([
		"git",
		"ls-files",
		"-z",
		"--cached",
		"--others",
		"--exclude-standard",
		"--deduplicate",
		"apps/*.ts",
		"apps/*.tsx",
		"packages/*.ts",
		"tools/*.ts",
	])
	const files = said.split("\0").filter((file) => /\.tsx?$/u.test(file) && existsSync(file))
	if (!ok || files.length === 0) {
		return said || "git names no file to read."
	}
	const here = `${process.cwd()}/`
	const EVERY = "every-file"
	const built = await Bun.build({
		entrypoints: [EVERY],
		target: "bun",
		throw: false,
		plugins: [
			{
				name: "kira's own files",
				setup: (build) => {
					build.onLoad({ filter: /./u, namespace: EVERY }, () => ({
						contents: files.map((file) => `import ${JSON.stringify(here + file)}`).join("\n"),
						loader: "js",
					}))
					build.onResolve({ filter: /^[^./]/u }, ({ path, importer }) => {
						if (path === EVERY) {
							return { path, namespace: EVERY }
						}
						if (!path.startsWith("@kira/")) {
							return { path, external: true }
						}
						try {
							return { path: Bun.resolveSync(path, importer.slice(0, importer.lastIndexOf("/"))) }
						} catch {
							// the bundler says itself that it is not there, and where it is asked for
							return undefined
						}
					})
				},
			},
		],
	})
	const found = built.logs.map(({ message, position }) =>
		`${position === null ? "" : `${position.file}:${position.line}: `}${message}`.replaceAll(
			here,
			"",
		),
	)
	return built.success ? "" : found.join("\n") || "The bundler failed and said nothing."
}

/** The tests of the board that are quick and say the most, by their names. */
const FIRST = "the first use of a workspace"
const MERGED = "never change once merged"
const board = async () => {
	const { ok, said } = await ran(
		[
			"node_modules/.bin/vitest",
			"run",
			"test/FirstUse.test.ts",
			"test/Migrations.test.ts",
			"--maxWorkers=1",
			"--reporter=verbose",
			"-t",
			`${FIRST}|${MERGED}`,
		],
		"packages/board",
	)
	// a name that fits no test skips it, and vitest calls that well
	const lost = [FIRST, MERGED].filter((name) => !said.includes(name))
	if (ok && lost.length > 0) {
		return `No test is called "${lost.join('" or "')}" any more: name it anew in tools/quick.ts.`
	}
	const from = said.search(/ FAIL |Error/u)
	return ok ? "" : said.slice(Math.max(from, 0)) || "vitest failed and said nothing."
}

const PARTS: ReadonlyArray<Part> = [
	{
		name: "format",
		mend: "bun run format",
		find: () => faults(["node_modules/.bin/oxfmt", "--check"]),
	},
	{
		name: "names and circles",
		mend: "define or import the name; for a circle, move what both files need into a third",
		find: () =>
			faults([
				"node_modules/.bin/oxlint",
				"--config=tools/quick-lint.json",
				"--disable-nested-config",
				"--threads=2",
				"--format=unix",
			]),
	},
	{
		name: "imports",
		mend: "import it from where it is now, or export it again",
		find: imports,
	},
	{
		name: "unused exports",
		mend: "drop the export, or the code",
		find: () => faults(["bun", "tools/exports.ts"]),
	},
	{
		name: "the board's first use and its migrations",
		mend: "read the first error; a merged migration is never edited, and a new one's digest goes at the end of MERGED (packages/board/test/Migrations.test.ts)",
		find: board,
	},
]

const began = performance.now()
if (!existsSync("node_modules/.bin/oxlint") || !existsSync("packages/board/node_modules")) {
	process.stderr.write("Nothing is installed here, so nothing was checked: run bun install.\n")
	process.exit(1)
}
const answers = await Promise.all(
	PARTS.map(async ({ name, mend, find }) => {
		// a part that cannot even start has found something
		const found = await find().catch((error: unknown) => String(error))
		return { name, mend, found }
	}),
)
const wrong = answers.filter(({ found }) => found !== "")
for (const { name, mend, found } of wrong) {
	const lines = found.split("\n")
	const more = lines.length > LINES ? `\n… and ${lines.length - LINES} lines more` : ""
	process.stdout.write(
		`WRONG, ${name}:\n${lines.slice(0, LINES).join("\n")}${more}\nWhat to do: ${mend}.\n\n`,
	)
}
const seconds = Math.round((performance.now() - began) / 1000)
const names = (parts: ReadonlyArray<{ readonly name: string }>) =>
	parts.map(({ name }) => name).join(", ")
process.stdout.write(
	wrong.length === 0
		? `Quick check well in ${seconds} s: ${names(PARTS)}. ${NOT_CHECKED}\n`
		: `Quick check failed in ${seconds} s: ${names(wrong)}. ${NOT_CHECKED}\n`,
)
process.exit(wrong.length === 0 ? 0 : 1)
