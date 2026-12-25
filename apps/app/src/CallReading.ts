import { unseenWritten } from "@kira/board/Approvals"
import { inputSaid } from "@kira/wire/ToolInput"
import { Option, Schema } from "effect"

/**
 * What a call to one of the host's tools does, in words: what the agent wants to do, and the label
 * of the line under it. A tool not named here is said by its name.
 */
interface Doing {
	readonly wants: string
	readonly label: string
}

export const doingOf = (tool: string): Doing => {
	switch (tool) {
		case "bash": {
			return { wants: "run a command", label: "Runs" }
		}
		case "write": {
			return { wants: "write a file", label: "Writes" }
		}
		case "edit": {
			return { wants: "edit a file", label: "Edits" }
		}
		case "delete": {
			return { wants: "delete a file", label: "Deletes" }
		}
		case "copy_file": {
			return { wants: "copy a file", label: "Copies" }
		}
		case "browser": {
			return { wants: "take a step in its browser", label: "Does" }
		}
		case "process_start": {
			return { wants: "start a program", label: "Runs" }
		}
		case "process_write": {
			return { wants: "type into a program it runs", label: "Types" }
		}
		case "codemode": {
			return { wants: "run code", label: "Runs" }
		}
		default: {
			return { wants: `use ${tool}`, label: "With" }
		}
	}
}

/**
 * What a card warns of where its machine left something out of what a yes would run: what looks like a
 * secret, by names the agent picks, or the end of a long call. A yes is for that part too.
 */
export const leftOutOf = (shown: string): ReadonlyArray<string> => [
	...(shown.includes("[hidden]")
		? [
				"Part of this looks like a secret, so it is not shown. Allow it only if you know what is there.",
			]
		: []),
	...(/\([\d,]+ more characters are not shown\)/u.test(shown)
		? ["This is too long to show whole. Allow it only if you know how it ends."]
		: []),
]

/**
 * What a yes to a tool call would run or send, all of it, from its input as the server hands it over.
 * A character nobody sees is written out: some turn the words after them around.
 */
export const readingOf = (input: string): string =>
	unseenWritten(
		Option.match(Schema.decodeOption(Schema.fromJsonString(Schema.Json))(input), {
			onNone: () => input,
			onSome: inputSaid,
		}),
	)
