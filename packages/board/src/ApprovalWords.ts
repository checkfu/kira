import { HOLDABLE, isTheirsAlone, personsOwn } from "./Approvals.ts"
import type { Approval, Holdable } from "./Approvals.ts"
import type { Actor } from "./Values.ts"

// What a bot asks a yes for, in words, read from the card the board wrote. The inbox's row, the open
// card and what an automation is given of it all read it here.

/**
 * What each command the board can hold does, in plain words. A title names a held command only
 * through this; ApprovalWords.test.ts pins that every command the board can hold has words here.
 */
export const HELD_WORDS: Readonly<Record<Holdable, string>> = {
	UndoSession: "undo its changes from today",
	CodeStart: "start a coding session",
	CodeSay: "say more to a coding session",
	CodeRun: "run a project's script in a coding session",
	Handoff: "hand work to another of your bots",
	HelpersStart: "split work among helpers that run at once",
	Propose: "propose a note for its own memory",
	InstructionsSet: "change what it should do",
	PictureMake: "make a picture",
	MachineRead: "read a file on your computer",
	MachineWrite: "write a file on your computer",
	MachineRun: "run a command on your computer",
	TaskAdd: "do something on a schedule",
	TaskChange: "change what it does on a schedule",
	WatchAdd: "set itself a watch",
	DesignShare: "make a public link to a design",
	SelfSet: "change its own settings",
	BotMake: "make a new bot",
	BotChange: "change another of your bots",
	BotRetire: "retire another of your bots",
	TableRemoveColumn: "take a column off a table",
	TableChangeColumn: "take choices off a table's column",
	automation_step: "run an automation's step",
}

export const isHoldable = (command: string): command is Holdable =>
	HOLDABLE.some((each) => each === command)

/**
 * A held command's lines, as the board writes them on its card (Approvals.ts `cardOf`):
 * `name: value` fields, then after an empty line, words given
 * whole (a prompt). A value that ran over several lines keeps its first.
 */
export const linesOf = (shown: string) => {
	const lines = shown.split("\n")
	const blank = lines.indexOf("")
	const head = blank < 0 ? lines : lines.slice(0, blank)
	const fields = new Map<string, string>()
	for (const line of head) {
		const at = line.indexOf(": ")
		if (at > 0 && !fields.has(line.slice(0, at))) {
			fields.set(line.slice(0, at), line.slice(at + 2))
		}
	}
	return { head, fields, said: blank < 0 ? "" : lines.slice(blank + 1).join("\n") }
}

/** The card's line that says why it asks, where the bot would have gone ahead on another day. */
export const WHY_IT_ASKS = "Why it asks"

/** How long a prompt's first line is quoted in a title before it is cut. */
export const ASKED_QUOTE = 140

/** How a card says a long stretch of empty lines (Approvals.ts `cardOf`). */
const SAID_EMPTY = /^⟨\d+ empty lines⟩$/u

/**
 * What a session is asked, quoted in the title: its first line, as written, in curly quotes, cut
 * with an ellipsis. Quoted, it reads as what the bot will tell the session, never as an instruction
 * to the person reading the card. Empty when nothing was asked.
 */
const askedQuote = (text: string) => {
	const line = (
		text.split("\n").find((each) => each.trim() !== "" && !SAID_EMPTY.test(each)) ?? ""
	).trim()
	const cut = line.length > ASKED_QUOTE ? `${line.slice(0, ASKED_QUOTE - 1).trimEnd()}…` : line
	return cut === "" ? "" : `: \u201c${cut}\u201d`
}

/**
 * A field's value among a command's lines. Undefined when they give it twice: a text of several
 * lines may hold one that reads like a field, and a title never picks between them.
 */
const onlyField = (field: string, lines: ReadonlyArray<string>): string | undefined => {
	const found = lines.filter((line) => line.startsWith(`${field}: `))
	return found.length === 1 ? found[0]?.slice(`${field}: `.length) : undefined
}

export const sentence = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`

/** What a held command asks for, beginning with what it does: "Make a new bot: Notes". */
export const askedFor = ({ command, shown }: Pick<Approval, "command" | "shown">): string => {
	if (!isHoldable(command)) {
		// from a board newer than this page: its words aren't known here, its details are
		return "Do something that waits for your answer: see Details"
	}
	const does = HELD_WORDS[command]
	const { head, said } = linesOf(shown)
	switch (command) {
		case "TableRemoveColumn":
		case "TableChangeColumn": {
			const [takes, table] = [onlyField("Takes", head), onlyField("Table", head)]
			return sentence(
				takes === undefined || table === undefined ? does : `take ${takes} in ${table}`,
			)
		}
		case "DesignShare": {
			const design = onlyField("Design", head)
			return sentence(design === undefined ? does : `make a public link to ${design}`)
		}
		case "UndoSession": {
			const count = /^Undo (\d+) /u.exec(head[0] ?? "")?.[1]
			return sentence(count === undefined ? does : `undo its ${count} changes from today`)
		}
		case "CodeStart":
		case "CodeSay":
			return sentence(`${does}${askedQuote(said)}`)
		case "CodeRun":
			return sentence(
				onlyField("Run", head) === "stop" ? "stop a project's script in a coding session" : does,
			)
		case "BotMake":
		case "BotChange":
		case "BotRetire": {
			const name = onlyField(command === "BotMake" ? "Name" : "Bot", head)
			return sentence(name === undefined ? does : `${does}: ${name}`)
		}
		case "Handoff": {
			const to = onlyField("To", head)
			return sentence(`${to === undefined ? does : `hand work to ${to}`}${askedQuote(said)}`)
		}
		case "HelpersStart": {
			const many = onlyField("Helpers", head)
			return sentence(
				many === undefined ? does : `split work among ${many} helpers that run at once`,
			)
		}
		case "MachineRead":
		case "MachineWrite": {
			const file = onlyField("File", head)
			return sentence(file === undefined ? does : `${does}: ${file}`)
		}
		case "MachineRun":
		case "PictureMake":
			return sentence(`${does}${askedQuote(said)}`)
		case "WatchAdd":
			return sentence(onlyField("Page", head) === undefined ? does : "watch a page")
		case "TaskAdd":
		case "TaskChange":
			return sentence(`${does}${askedQuote(said)}`)
		case "InstructionsSet":
		case "SelfSet":
		case "Propose":
			return sentence(does)
		case "automation_step":
			// what it asks, in the automation's own words, comes before which run asks it
			return said.trim() === ""
				? sentence(`${does}: ${head[0] ?? ""}`)
				: `Answer an automation${askedQuote(said)}`
	}
}

/** An open ask as a reader who isn't at the inbox is told of it. */
interface AskTold {
	readonly asked: string
	readonly may_answer: string
}

/**
 * What a reader who isn't at the inbox is told of an open ask: what it asks for and who may answer.
 * One that only its person may answer says what it is and no more to anybody else, as their inbox
 * alone shows its words.
 */
export const askTold = (
	approval: Approval,
	reader: Pick<Actor, "by" | "for">,
	nameOf: (person: string) => string,
): AskTold => ({
	asked: personsOwn(approval, reader)
		? askedFor(approval)
		: isHoldable(approval.command)
			? sentence(HELD_WORDS[approval.command])
			: askedFor({ command: approval.command, shown: "" }),
	may_answer: isTheirsAlone(approval) ? `Only ${nameOf(approval.for)}` : "Any member",
})
