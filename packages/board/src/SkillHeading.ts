import { Predicate, Schema } from "effect"
import { parse } from "yaml"
import { skillWrong } from "./Skills.ts"
import type { SkillWords } from "./Skills.ts"

// The host distinguishes the boolean true from the string "true". Check before rewriting
// the heading and losing that distinction. Keep accepting plain descriptions like "Use when: ...".
const invocationProblem = (heading: string): string | undefined => {
	if (!heading.includes("disable-model-invocation")) {
		return undefined
	}
	const yaml = heading.replaceAll(
		/^description:[ \t]+([^\s"'|>[{&*!].*:[ \t].*)$/gmu,
		(_, text: string) => `description: ${JSON.stringify(text)}`,
	)
	try {
		const parsed: unknown = parse(yaml, {
			logLevel: "error",
			prettyErrors: false,
			maxAliasCount: 100,
		})
		return Predicate.hasProperty(parsed, "disable-model-invocation") &&
			parsed["disable-model-invocation"] === true
			? "Its SKILL.md sets disable-model-invocation to true. Only the model can invoke skills in a bot conversation."
			: undefined
	} catch {
		return "Its SKILL.md has invalid YAML. Check disable-model-invocation before importing."
	}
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
	const heading = found[1] ?? ""
	const lines = heading.split(/\r?\n/u)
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
	const problem = invocationProblem(heading)
	if (problem !== undefined) {
		return { why: problem }
	}
	const words = { name: said("name"), when: said("description"), text: (found[2] ?? "").trim() }
	const missing = words.name === "" ? "name" : words.when === "" ? "description" : undefined
	const wrong =
		missing === undefined ? skillWrong(words) : `Its SKILL.md says no ${missing} at its top`
	return wrong === undefined ? { words } : { why: `${wrong}.` }
}
