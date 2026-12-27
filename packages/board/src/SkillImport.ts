import { Effect, Schema } from "effect"
import { webAddress } from "./FromWeb.ts"
import { SKILL_FILES_BYTES, SKILL_FILES_MOST, skillWrong } from "./Skills.ts"
import type { SkillFile, SkillFileHeld, SkillWords } from "./Skills.ts"
import { Id } from "./Values.ts"

// Skills from outside kira: a folder with a SKILL.md, from a public repository's archive or a zip a
// person has. What is read here is words and paths alone; the server fetches (SkillImportRoutes.ts),
// and each folder becomes a draft its person reads before any bot is given it.

/** Where a page sends an address, or the bytes of a zip. */
export const SKILL_IMPORT_PATH = "/api/skills/import"

/** A repository's address, and the one folder of it to read when it is asked for a newer version. */
export const SkillImportAsked = Schema.Struct({
	address: Schema.String.check(Schema.isMaxLength(2000)),
	folder: Schema.optional(Schema.String.check(Schema.isMaxLength(1000))),
})
export type SkillImportAsked = typeof SkillImportAsked.Type

/** What came of each folder with a SKILL.md: the draft it became, or why it is none. */
export const SkillsImported = Schema.Struct({
	skills: Schema.Array(
		Schema.Union([
			Schema.TaggedStruct("Drafted", { folder: Schema.String, id: Id, name: Schema.String }),
			Schema.TaggedStruct("Refused", { folder: Schema.String, why: Schema.String }),
		]),
	),
	/** more were found than one import reads */
	more: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type SkillsImported = typeof SkillsImported.Type

/** The file that makes a folder a skill. */
const SKILL_FILE = "SKILL.md"
/** How many skills one import reads. */
export const IMPORT_MOST = 50

/** Where an archive is fetched from, and the folder of it that was named. */
export interface Archive {
	readonly url: string
	readonly folder: string
}

const unslashed = (path: string) => path.replaceAll(/^\/+|\/+$/gu, "")

/** A path as an address writes it, or undefined where a % in it stands for nothing. */
const decodedPath = (path: string): string | undefined => {
	try {
		return decodeURIComponent(path)
	} catch {
		return undefined
	}
}

/**
 * The archive of the repository a page's address names, at the branch or commit it names or else its
 * newest: a branch with a slash in its name is not told from a folder. An address that ends in .zip
 * is an archive already.
 */
export const archiveOf = (address: string): Archive | undefined => {
	const url = webAddress(address.trim())
	if (url === undefined) {
		return undefined
	}
	if (url.pathname.toLowerCase().endsWith(".zip")) {
		return { url: url.href, folder: "" }
	}
	const full = unslashed(url.pathname)
	const tree = /^([^/]+\/.+?)\/(?:-\/)?tree\/(.*)$/u.exec(full)
	const path = tree?.[1] ?? full
	const inside = tree?.[2] ?? ""
	const repository = path.replace(/\/-$/u, "").replace(/\.git$/u, "")
	if (!repository.includes("/")) {
		return undefined
	}
	const [ref = "", ...parts] = inside.split("/")
	const folder = decodedPath(parts.join("/"))
	if (folder === undefined) {
		return undefined
	}
	const at = ref === "" ? "HEAD" : ref
	const archive = url.hostname.startsWith("gitlab.") ? "-/archive" : "archive"
	const file = url.hostname.startsWith("gitlab.") ? `${at}/skills.zip` : `${at}.zip`
	return {
		url: `${url.origin}/${repository}/${archive}/${file}`,
		folder,
	}
}

/** The folder everything in an archive is in, as a repository's is; "" when there is none. */
const topOf = (paths: ReadonlyArray<string>): string => {
	const top = `${paths[0]?.split("/")[0] ?? ""}/`
	return paths.every((path) => path.startsWith(top)) ? top : ""
}

/** A folder of an archive that is a skill, by its place in the repository, and the files it holds. */
export interface SkillFolder {
	readonly folder: string
	readonly about: string
	readonly files: ReadonlyArray<{ readonly path: string; readonly at: string }>
}

/**
 * The folders with a SKILL.md, by path, each with the other files in it. A skill inside another's
 * folder is its own, and what a system or a repository hides (a name that starts with a dot) is left.
 */
export const foldersIn = (
	paths: ReadonlyArray<string>,
	within = "",
): ReadonlyArray<SkillFolder> => {
	const top = topOf(paths)
	const under = within === "" ? "" : `${unslashed(within)}/`
	const folders = new Map<string, { about: string; files: Array<{ at: string; path: string }> }>()
	for (const at of paths) {
		const path = at.slice(top.length)
		if (path.startsWith(under) && (path === SKILL_FILE || path.endsWith(`/${SKILL_FILE}`))) {
			folders.set(path.slice(0, -SKILL_FILE.length), { about: at, files: [] })
		}
	}
	for (const at of paths) {
		const path = at.slice(top.length)
		if (!path.startsWith(under)) {
			continue
		}
		// The nearest skill owns the file, even when a parent is a skill too.
		let end = path.lastIndexOf("/") + 1
		while (end >= under.length) {
			const owner = folders.get(path.slice(0, end))
			if (owner !== undefined) {
				const inside = path.slice(end)
				if (at !== owner.about && !inside.split("/").some((part) => part.startsWith("."))) {
					owner.files.push({ at, path: inside })
				}
				break
			}
			if (end === 0) {
				break
			}
			end = path.slice(0, end - 1).lastIndexOf("/") + 1
		}
	}
	return Array.from(folders)
		.toSorted(([a], [b]) => a.localeCompare(b))
		.map(([root, contents]) => ({ folder: unslashed(root), ...contents }))
}

// Keep issue references such as "Review #52" in plain descriptions.
const uncommented = (line: string) => line.replace(/(?:^#|\s#(?!\d)).*$/u, "").trim()

/** One value of front matter: plain, quoted, or a block that goes on over the lines after it. */
const valueOf = (first: string, after: ReadonlyArray<string>): string => {
	const text = [first.trim(), ...after.map((line) => line.trim())].join(" ").trim()
	if (text.startsWith('"')) {
		const quoted = /^"(?:[^"\\]|\\.)*"/u.exec(text)?.[0] ?? text
		const read = Schema.decodeOption(Schema.fromJsonString(Schema.String))(quoted)
		return read._tag === "Some" ? read.value : quoted.replaceAll(/^"|"$/gu, "")
	}
	if (text.startsWith("'")) {
		const quoted = /^'(?:[^']|'')*'/u.exec(text)?.[0] ?? text
		return quoted.replaceAll(/^'|'$/gu, "").replaceAll("''", "'")
	}
	return /^[|>][+-]?$/u.test(uncommented(first))
		? after.join(" ")
		: [first, ...after].map(uncommented).join(" ")
}

/** A SKILL.md's words: its name and when to use it from between the dashes, and what comes after them. */
export const wordsOfFile = (
	file: string,
): { readonly words: SkillWords } | { readonly why: string } => {
	const found = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/u.exec(file)
	if (found === null) {
		return {
			why: "Its SKILL.md has no name and description between two lines of dashes at its top.",
		}
	}
	const lines = (found[1] ?? "").split(/\r?\n/u)
	const said = (key: string): string => {
		const at = lines.findIndex((line) => line.startsWith(`${key}:`))
		if (at < 0) {
			return ""
		}
		const rest = lines.slice(at + 1)
		const end = rest.findIndex((line) => line.trim() !== "" && !/^[ \t]/u.test(line))
		return valueOf((lines[at] ?? "").slice(key.length + 1), end < 0 ? rest : rest.slice(0, end))
			.replaceAll(/\s+/gu, " ")
			.trim()
	}
	const words = { name: said("name"), when: said("description"), text: (found[2] ?? "").trim() }
	const missing = words.name === "" ? "name" : words.when === "" ? "description" : undefined
	const wrong =
		missing === undefined ? skillWrong(words) : `Its SKILL.md says no ${missing} at its top`
	return wrong === undefined ? { words } : { why: `${wrong}.` }
}

/** Why a skill's other files can't come with it: too many, or too much. */
export const filesWrong = (files: ReadonlyArray<{ readonly size: number }>): string | undefined =>
	files.length > SKILL_FILES_MOST
		? `It holds ${files.length} files beside its SKILL.md: a skill keeps at most ${SKILL_FILES_MOST}.`
		: files.reduce((sum, { size }) => sum + size, 0) > SKILL_FILES_BYTES
			? "Its files are more than 1 MB together, the most a skill keeps."
			: undefined

/** What in a text a person should look at before a bot does as it says. */
export const cautionsIn = (text: string): ReadonlyArray<string> => [
	...(/(?<=\b(?:curl|wget)\b[^\n|]*)\|\s*(?:sudo\s+)?(?:(?:ba|z|da)?sh|python3?|node)\b|\b(?:ba|z)?sh\s+<\(\s*(?:curl|wget)\b/u.test(
		text,
	)
		? ["runs what it downloads"]
		: []),
	...(/(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/=_-]{400,}/u.test(text)
		? ["holds a long run of encoded text"]
		: []),
	// not the joiner emoji are made with, nor the mark some editors begin a file with
	...(/[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u{E0000}-\u{E007F}]/u.test(
		text,
	)
		? ["holds characters that can't be seen"]
		: []),
]

/** What to look at first in a skill brought in, and in which of its files. */
export const cautionsOf = (
	skill: Pick<SkillWords, "when" | "text"> & { readonly files: ReadonlyArray<SkillFile> },
	held: ReadonlyArray<SkillFileHeld>,
): ReadonlyArray<{ readonly path: string; readonly what: string }> => [
	...cautionsIn(`${skill.when}\n${skill.text}`).map((what) => ({ path: SKILL_FILE, what })),
	...skill.files.flatMap(({ path, digest }) => {
		const file = held.find((each) => each.digest === digest)
		const content =
			file === undefined
				? ["is missing"]
				: file.encoding === "utf8"
					? cautionsIn(file.content)
					: ["is not text, so it can't be read here"]
		return [...new Set([...cautionsIn(path), ...content])].map((what) => ({ path, what }))
	}),
]
