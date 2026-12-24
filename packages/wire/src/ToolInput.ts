import { Option, Schema } from "effect"

/** The fields that say in a word what a call acts on, the first that is there first. */
const NAMED = ["command", "cmd", "path", "file_path", "pattern", "query", "url"]

/** The fields that say how a command is run, not what it does. Beside anything else they may be what is sent. */
const BESIDE_COMMAND = new Set(["cwd", "description", "timeout"])

const readFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))
const isParts = Schema.is(Schema.Array(Schema.String))

/** A part of a command as a shell would need it written, so where it ends is seen. */
const quoted = (part: string): string =>
	/^[\w@%+=:,./-]+$/u.test(part) ? part : `'${part.replaceAll("'", String.raw`'\''`)}'`

const wordOf = (value: unknown): string =>
	typeof value === "string" ? value : isParts(value) ? value.map(quoted).join(" ") : ""

/**
 * All a tool call was given, as short as it can be said: the command or the path alone where that is
 * the whole of it, and whatever else it was given after it. A person allows a call by this line, so
 * nothing that changes what the call does is left out.
 */
export const inputSaid = (input: unknown): string => {
	if (typeof input === "string") {
		return input
	}
	const fields = Array.isArray(input) ? undefined : Option.getOrUndefined(readFields(input))
	if (fields === undefined) {
		return input === undefined || input === null ? "" : JSON.stringify(input)
	}
	const named = NAMED.find((name) => wordOf(fields[name]).trim() !== "")
	const rest = Object.entries(fields).filter(
		([name]) =>
			name !== named && !((named === "command" || named === "cmd") && BESIDE_COMMAND.has(name)),
	)
	return [
		...(named === undefined ? [] : [wordOf(fields[named])]),
		...(rest.length === 0 ? [] : [JSON.stringify(Object.fromEntries(rest))]),
	].join(" ")
}
