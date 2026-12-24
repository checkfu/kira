import { Option, Schema } from "effect"

/** The fields of a tool call's input that say, in a line, what it did. */
const ToolInput = Schema.Struct({
	command: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
	cmd: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
	path: Schema.optional(Schema.String),
	file_path: Schema.optional(Schema.String),
	pattern: Schema.optional(Schema.String),
	query: Schema.optional(Schema.String),
	url: Schema.optional(Schema.String),
})
const decodeToolInput = Schema.decodeUnknownOption(ToolInput)

/** What a tool call's input says, in a line: the command it ran or the file it opened, else all of it. */
export const inputLine = (input: unknown): string =>
	Option.match(decodeToolInput(input), {
		onNone: () => (input === undefined || input === null ? "" : JSON.stringify(input)),
		onSome: (i) => {
			const command = i.command ?? i.cmd
			const line =
				(typeof command === "string" ? command : command?.join(" ")) ??
				i.path ??
				i.file_path ??
				i.pattern ??
				i.query ??
				i.url
			return line ?? JSON.stringify(input)
		},
	})
