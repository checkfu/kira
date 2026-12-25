import { Option, Schema } from "effect"

/** The fields that say in a word what a call acts on, the first that is there first. */
const NAMED = ["command", "cmd", "path", "file_path", "pattern", "query", "url"]

/** The fields that say how a command is run, not what it does. Beside anything else they may be what is sent. */
const BESIDE_COMMAND = new Set(["description", "timeout"])

/** Whether a call names no folder but the one its session is in, by its whole path or as where it is. */
const isOwnFolder = (named: unknown, own: string | undefined): boolean =>
	named === null ||
	(typeof named === "string" &&
		(/^(\.?|\.\/+)$/u.test(named) ||
			(own !== undefined && named.replace(/(?<!\/)\/+$/u, "") === own.replace(/(?<!\/)\/+$/u, ""))))

/**
 * A file's path from the top of the session's own folder, where it is under it; any other as it was given.
 * Slashes said twice go with the folder: "/etc/x" left of "/w//etc/x" would read as another file.
 */
export const fromOwn = (path: string, own: string | undefined): string => {
	const top = own === undefined ? undefined : `${own.replace(/\/+$/u, "")}/`
	const under =
		top !== undefined && path.startsWith(top) ? path.slice(top.length).replace(/^\/+/u, "") : ""
	return under === "" ? path : under
}

const readFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))
const isParts = Schema.is(Schema.Array(Schema.String))

/** The folder a call names for itself, where that isn't its session's own; null where it names none. */
export const folderIn = (input: unknown, own?: string): string | null => {
	const named = Array.isArray(input) ? undefined : Option.getOrUndefined(readFields(input))?.["cwd"]
	return typeof named !== "string" || isOwnFolder(named, own) ? null : named
}

/** A part of a command as a shell would need it written, so where it ends is seen. */
const quoted = (part: string): string =>
	/^[\w@%+=:,./-]+$/u.test(part) ? part : `'${part.replaceAll("'", String.raw`'\''`)}'`

const wordOf = (value: unknown): string =>
	typeof value === "string" ? value : isParts(value) ? value.map(quoted).join(" ") : ""

/**
 * All a tool call was given, as short as it can be said: the command or the path alone where that is
 * the whole of it, and whatever else it was given after it. A person allows a call by this line, so
 * nothing that changes what the call does is left out: a command in a folder that isn't `own`, the
 * session's, says which, and a file under `own` is said from its top. Where the session's isn't known, any it names is said. After a script the rest
 * has a line of its own, or it would read as the end of the script's last command.
 */
export const inputSaid = (input: unknown, own?: string): string => {
	if (typeof input === "string") {
		return input
	}
	const fields = Array.isArray(input) ? undefined : Option.getOrUndefined(readFields(input))
	if (fields === undefined) {
		return input === undefined || input === null ? "" : JSON.stringify(input)
	}
	const named = NAMED.find((name) => wordOf(fields[name]).trim() !== "")
	const isCommand = named === "command" || named === "cmd"
	const rest = Object.entries(fields).filter(
		([name, value]) =>
			name !== named &&
			!(isCommand && (BESIDE_COMMAND.has(name) || (name === "cwd" && isOwnFolder(value, own)))),
	)
	const word = named === undefined ? "" : wordOf(fields[named])
	const said = named === "path" || named === "file_path" ? fromOwn(word, own) : word
	return [
		...(named === undefined ? [] : [said]),
		...(rest.length === 0 ? [] : [JSON.stringify(Object.fromEntries(rest))]),
	].join(said.includes("\n") ? "\n" : " ")
}
