// `bun tools/exports.ts`: an export that no other file names is dead weight or a private thing made
// public. Each is listed with its line; the fix is to drop the `export`, or the code if nothing in its
// own file uses it either. A name is looked for in every source and test file but its own, so a
// test that imports it, or a file that names it only in a comment, keeps it: the check never calls a
// used export unused. Not looked at: the vendored kit (apps/app/src/ui/uicontext), which is a library's
// surface, and a worker's entry module, whose exports the platform reads by name.

export {}

// The little of the runtime this uses, named here: the root has no types for Bun or Node.
declare const process: {
	readonly stderr: { readonly write: (text: string) => void }
	readonly exit: (code: number) => never
}
declare const Bun: {
	readonly spawnSync: (command: ReadonlyArray<string>) => {
		readonly stdout: { readonly toString: () => string }
	}
	readonly file: (path: string) => { readonly text: () => Promise<string> }
}

const listed = (...which: ReadonlyArray<string>) =>
	Bun.spawnSync(["git", "ls-files", ...which, "*.ts", "*.tsx", "*.mjs"])
		.stdout.toString()
		.split("\n")
		.filter((path) => path !== "")
// as the files stand, committed or not: one just written may be what uses an export, one just
// deleted has nothing to read
const gone = new Set(listed("--deleted"))
const tracked = listed("--cached", "--others", "--exclude-standard").filter(
	(path) => !gone.has(path),
)

const WATCHED = /^(?:apps|packages)\/[^/]+\/src\/.*\.tsx?$/u
const isWatched = (path: string) =>
	WATCHED.test(path) && !path.includes("/ui/uicontext/") && !path.endsWith(".worker.ts")

/** A top-level declaration that is exported, and the names an `export { … }` list makes public. */
const DECLARED =
	/^export (?:declare )?(?:abstract )?(?:async )?(?:const|let|function\*?|class|interface|type|enum) ([A-Za-z_$][\w$]*)/gmu
const LISTED = /^export (?:type )?\{([^}]*)\}(?! from)/gmu

/** Every word of a file, once. */
const wordsOf = (text: string) => new Set(text.match(/[A-Za-z_$][\w$]*/gu) ?? [])

const texts = new Map<string, string>()
const namedIn = new Map<string, Set<string>>()
for (const path of tracked) {
	const text = await Bun.file(path).text()
	texts.set(path, text)
	for (const word of wordsOf(text)) {
		const files = namedIn.get(word) ?? new Set<string>()
		files.add(path)
		namedIn.set(word, files)
	}
}

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length

const dead: Array<string> = []
for (const path of tracked.filter(isWatched)) {
	const text = texts.get(path) ?? ""
	const exported = [
		...[...text.matchAll(DECLARED)].map(
			(found) => [found[1] ?? "", lineOf(text, found.index)] as const,
		),
		...[...text.matchAll(LISTED)].flatMap((found) =>
			(found[1] ?? "").split(",").flatMap((part) => {
				const name =
					part
						.trim()
						.split(/\s+as\s+/u)
						.pop() ?? ""
				return name === "" ? [] : [[name, lineOf(text, found.index)] as const]
			}),
		),
	]
	for (const [name, line] of exported) {
		if (![...(namedIn.get(name) ?? [])].some((other) => other !== path)) {
			dead.push(`${path}:${line} ${name}`)
		}
	}
}

if (dead.length > 0) {
	process.stderr.write(
		`${dead.join("\n")}\n\n${dead.length} export(s) no other file names: drop the export, or the code if nothing here uses it.\n`,
	)
	process.exit(1)
}
