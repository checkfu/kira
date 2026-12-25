import { HOLDABLE, isTheirsAlone, personsOwn } from "./Approvals.ts"
import type { Approval, Holdable } from "./Approvals.ts"
import { COMMANDS } from "./DoorSchemas.ts"
import type { Actor } from "./Values.ts"

// What a bot asks a yes for, in words, read from the card the board wrote. The inbox's row, the open
// card and what an automation is given of it all read it here.

/**
 * What each command the board can hold does, in plain words: `does` for one, `many` for a count
 * of them in a batch. A title names a held command only through this; ApprovalWords.test.ts pins
 * that every command the board can hold has words here.
 */
export const HELD_WORDS: Readonly<
	Record<Holdable, { readonly does: string; readonly many: (n: number) => string }>
> = {
	IssueFile: { does: "file an issue", many: (n) => `file ${n} issues` },
	IssueArchive: { does: "archive an issue", many: (n) => `archive ${n} issues` },
	ProjectCreate: { does: "create a project", many: (n) => `create ${n} projects` },
	ProjectArchive: { does: "archive a project", many: (n) => `archive ${n} projects` },
	UndoSession: { does: "undo its changes from today", many: () => "undo its changes from today" },
	CodeStart: { does: "start a coding session", many: (n) => `start ${n} coding sessions` },
	CodeSay: {
		does: "say more to a coding session",
		many: (n) => `say more to ${n} coding sessions`,
	},
	CodeRun: {
		does: "run a project's script in a coding session",
		many: (n) => `start or stop ${n} runs of a project's script`,
	},
	Handoff: {
		does: "hand work to another of your bots",
		many: (n) => `hand work to your bots ${n} times`,
	},
	HelpersStart: {
		does: "split work among helpers that run at once",
		many: (n) => `split work among helpers ${n} times`,
	},
	Propose: {
		does: "propose a note for its own memory",
		many: (n) => `propose ${n} notes for its own memory`,
	},
	InstructionsSet: {
		does: "change what it should do",
		many: () => "change what it should do",
	},
	PictureMake: { does: "make a picture", many: (n) => `make ${n} pictures` },
	MachineRead: {
		does: "read a file on your computer",
		many: (n) => `read ${n} files on your computer`,
	},
	MachineWrite: {
		does: "write a file on your computer",
		many: (n) => `write ${n} files on your computer`,
	},
	MachineRun: {
		does: "run a command on your computer",
		many: (n) => `run ${n} commands on your computer`,
	},
	TaskAdd: { does: "do something on a schedule", many: (n) => `do ${n} things on a schedule` },
	TaskChange: {
		does: "change what it does on a schedule",
		many: (n) => `change ${n} things it does on a schedule`,
	},
	WatchAdd: { does: "set itself a watch", many: (n) => `set itself ${n} watches` },
	DesignShare: {
		does: "make a public link to a design",
		many: (n) => `make ${n} public links to designs`,
	},
	SelfSet: { does: "change its own settings", many: () => "change its own settings" },
	BotMake: { does: "make a new bot", many: (n) => `make ${n} new bots` },
	BotChange: { does: "change another of your bots", many: (n) => `change ${n} of your bots` },
	BotRetire: { does: "retire another of your bots", many: (n) => `retire ${n} of your bots` },
	TableRemoveColumn: {
		does: "take a column off a table",
		many: (n) => `take ${n} columns off tables`,
	},
	TableChangeColumn: {
		does: "take choices off a table's column",
		many: (n) => `take choices off ${n} columns`,
	},
	act_many: { does: "do several things at once", many: () => "do several things at once" },
	automation_step: { does: "run an automation's step", many: (n) => `run ${n} automation steps` },
}

export const isHoldable = (command: string): command is Holdable =>
	HOLDABLE.some((each) => each === command)

/**
 * A held command's lines, as the board writes them on its card (Approvals.ts `shownOf`, and the
 * door's own for a coding session): `name: value` fields, then after an empty line, words given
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

/** What each command acts on is told by: the field that names it. */
const NAMED_BY: Partial<Record<Holdable, string>> = {
	IssueFile: "title",
	IssueArchive: "issue",
	ProjectCreate: "name",
	ProjectArchive: "project",
}

/**
 * A field's value among a command's lines. Undefined when they give it twice: a text of several
 * lines may hold one that reads like a field, and a title never picks between them.
 */
export const onlyField = (field: string, lines: ReadonlyArray<string>): string | undefined => {
	const found = lines.filter((line) => line.startsWith(`${field}: `))
	return found.length === 1 ? found[0]?.slice(`${field}: `.length) : undefined
}

/** What a held command acts on, by name. */
export const nameIn = (command: Holdable, lines: ReadonlyArray<string>): string | undefined => {
	const field = NAMED_BY[command]
	return field === undefined ? undefined : onlyField(field, lines)
}

const isCommand = (line: string) => COMMANDS.some((each) => each === line)

/** A held batch's commands in order, each with its lines: a command's own name heads each block. */
export const batchOf = (shown: string) => {
	const blocks: Array<{ readonly command: string; readonly lines: Array<string> }> = []
	let begins = true
	for (const line of shown.split("\n")) {
		if (begins && isCommand(line)) {
			blocks.push({ command: line, lines: [] })
		} else {
			blocks.at(-1)?.lines.push(line)
		}
		begins = line === ""
	}
	return blocks
}

/**
 * What a held batch would do, by kind: how many of each, and the first one's name. What else it
 * would do, which needs no yes of its own, is counted too: the yes lets it run.
 */
const batchWords = (shown: string) => {
	const kinds = new Map<Holdable, { readonly name: string | undefined; readonly count: number }>()
	let others = 0
	for (const { command, lines } of batchOf(shown)) {
		if (isHoldable(command)) {
			const before = kinds.get(command)
			kinds.set(command, {
				name: before === undefined ? nameIn(command, lines) : before.name,
				count: (before?.count ?? 0) + 1,
			})
		} else {
			others += 1
		}
	}
	const parts = [...kinds].map(([command, { name, count }]) => {
		const { does, many } = HELD_WORDS[command]
		const what = count === 1 ? does : many(count)
		return name === undefined ? what : `${what}: ${name}${count === 1 ? "" : ", …"}`
	})
	return parts.length === 0
		? HELD_WORDS.act_many.does
		: [
				...parts,
				...(others === 0
					? []
					: [others === 1 ? "make 1 other change" : `make ${others} other changes`]),
			].join("; ")
}

export const sentence = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`

/** What a held command asks for, beginning with what it does: "File 6 issues: Whiteboard keys, …". */
export const askedFor = ({ command, shown }: Pick<Approval, "command" | "shown">): string => {
	if (!isHoldable(command)) {
		// from a board newer than this page: its words aren't known here, its details are
		return "Do something that waits for your answer: see Details"
	}
	const { does } = HELD_WORDS[command]
	const { head, said } = linesOf(shown)
	switch (command) {
		case "IssueFile":
		case "IssueArchive":
		case "ProjectCreate":
		case "ProjectArchive": {
			const name = nameIn(command, shown.split("\n"))
			return sentence(name === undefined ? does : `${does}: ${name}`)
		}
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
		case "act_many":
			return sentence(batchWords(shown))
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
			? sentence(HELD_WORDS[approval.command].does)
			: askedFor({ command: approval.command, shown: "" }),
	may_answer: isTheirsAlone(approval) ? `Only ${nameOf(approval.for)}` : "Any member",
})
