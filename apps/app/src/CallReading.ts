import { runWritten } from "@kira/board/Approvals"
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
 * What a yes to a tool call would run or send, all of it, from its input as the server hands it over.
 * A character nobody sees is written out: some turn the words after them around.
 */
export const readingOf = (input: string): string =>
	runWritten(
		Option.match(Schema.decodeOption(Schema.fromJsonString(Schema.Json))(input), {
			onNone: () => input,
			onSome: inputSaid,
		}),
	)

/** What a card says where a part of what a yes is for is taken out: a machine's connector leaves this word for a key. */
export const hiddenIn = (...words: ReadonlyArray<string>): ReadonlyArray<string> =>
	words.some((each) => each.includes("[hidden]"))
		? [
				"A part that looks like a key is hidden, where it says [hidden]. Say no if you don't know what it is.",
			]
		: []
