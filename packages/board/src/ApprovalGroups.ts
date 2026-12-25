import type { Approval, Holdable } from "./Approvals.ts"
import {
	askedFor,
	batchOf,
	HELD_WORDS,
	isHoldable,
	nameIn,
	onlyField,
	sentence,
} from "./ApprovalWords.ts"

// What one agent asks for in many requests, as one. An agent that files 88 issues sends them a few
// to a call, and each call waits on its own: read apart they are fourteen rows that say the same.
// What belongs together is worked out from the open requests as they are read, and kept nowhere.

/** The commands asked for many at a time: each makes or archives one record. */
const TOGETHER = ["IssueFile", "IssueArchive", "ProjectCreate", "ProjectArchive"] as const
type Together = (typeof TOGETHER)[number]

/** What each does once it is done, for saying what came of a yes. */
const DONE: Readonly<Record<Together, string>> = {
	IssueFile: "filed",
	IssueArchive: "archived",
	ProjectCreate: "created",
	ProjectArchive: "archived",
}

const isTogether = (command: string): command is Together =>
	TOGETHER.some((each) => each === command)

/**
 * The commands read as one row when a bot asks for several, and answered one by one: each costs,
 * reaches or shows something of its own, so there is no yes to all of them. Only those whose words
 * for many stay true whatever the requests name.
 */
const LISTED: ReadonlyArray<string> = [
	"PictureMake",
	"Handoff",
	"Propose",
	"WatchAdd",
	"TaskAdd",
	"DesignShare",
	"BotMake",
	"BotRetire",
]

/** One record a request would make or archive: its name, and the project it would be in. */
interface AskedOne {
	readonly name: string | undefined
	readonly project: string | undefined
}

/** What a request asks for when it is all of one kind; undefined for any other. */
const askedOf = (
	approval: Pick<Approval, "command" | "shown">,
): { readonly command: Together; readonly asks: ReadonlyArray<AskedOne> } | undefined => {
	const { command, shown } = approval
	const blocks =
		command === "act_many" ? batchOf(shown) : [{ command, lines: shown.split("\n").slice(1) }]
	const kind = blocks[0]?.command
	if (kind === undefined || !isTogether(kind) || blocks.some((each) => each.command !== kind)) {
		return undefined
	}
	return {
		command: kind,
		asks: blocks.map(({ lines }) => ({
			name: nameIn(kind, lines),
			project: kind === "IssueFile" ? onlyField("project", lines) : undefined,
		})),
	}
}

/** The records a request names, when it asks for more than one of a kind; none for any other. */
export const namesIn = (approval: Pick<Approval, "command" | "shown">): ReadonlyArray<string> => {
	const asks = askedOf(approval)?.asks ?? []
	return asks.length < 2 ? [] : asks.map(({ name }) => name ?? "(no name)")
}

/** How many records a request is about: one, unless it is a batch of a kind. */
export const countIn = (approval: Pick<Approval, "command" | "shown">): number =>
	askedOf(approval)?.asks.length ?? 1

/** Begins the id of requests read as one, which no request's own id does. */
const GROUP = "group-"
export const isGroup = (id: string): boolean => id.startsWith(GROUP)

/** A short name for what is the same of a group's requests: the same as long as any is open. */
const hashed = (text: string): string => {
	let hash = 5381
	for (const each of text) {
		hash = (Math.imul(hash, 33) ^ (each.codePointAt(0) ?? 0)) >>> 0
	}
	return hash.toString(36)
}

/** Whether requests like this one may be answered with one yes; if not, each has its own. */
export const isOneAnswer = (approval: Pick<Approval, "command" | "shown">): boolean =>
	askedOf(approval) !== undefined

/**
 * Which group a request is in: the same agent, for the same person, asked in the same message if
 * in one, for the same kind of thing. Undefined for one that stands alone whatever else waits: a
 * coding session, an undo, a batch of several kinds.
 */
export const groupOf = (approval: Approval): string | undefined => {
	const kind = askedOf(approval)?.command ?? LISTED.find((command) => command === approval.command)
	return kind === undefined
		? undefined
		: `${GROUP}${hashed([approval.bot, approval.for, approval.askedIn ?? "", kind].join("\n"))}`
}

/** Open requests as a list shows them: one by itself, or several of a kind together. */
export interface Waiting {
	/** a lone request's own id, or its group's */
	readonly id: string
	/** oldest first, never empty */
	readonly approvals: readonly [Approval, ...ReadonlyArray<Approval>]
}

/** The open requests, those that belong together as one, each where its oldest stood. */
export const waitingIn = (approvals: ReadonlyArray<Approval>): ReadonlyArray<Waiting> => {
	const found = new Map<string, [Approval, ...Array<Approval>]>()
	for (const approval of approvals) {
		if (approval.state === "asked") {
			const key = groupOf(approval) ?? approval.id
			const before = found.get(key)
			if (before === undefined) {
				found.set(key, [approval])
			} else {
				before.push(approval)
			}
		}
	}
	return [...found].map(([key, held]) => ({
		id: held.length === 1 ? held[0].id : key,
		approvals: held,
	}))
}

/** What requests of one kind ask for together: "File 88 issues in Alpha Launch", "Make 5 pictures". */
export const askedTogether = (approvals: ReadonlyArray<Approval>): string => {
	const [first] = approvals
	if (first !== undefined && isHoldable(first.command) && !isOneAnswer(first)) {
		return approvals.length === 1
			? askedFor(first)
			: sentence(HELD_WORDS[first.command].many(approvals.length))
	}
	const all = approvals.flatMap((approval) => askedOf(approval) ?? [])
	const asks = all.flatMap((each) => each.asks)
	const command: Holdable = all[0]?.command ?? "act_many"
	const projects = new Set(asks.map((ask) => ask.project))
	const [project] = projects
	const where =
		projects.has(undefined) || project === undefined
			? ""
			: projects.size === 1
				? ` in ${project}`
				: ` in ${projects.size} projects`
	const { does, many } = HELD_WORDS[command]
	return sentence(`${asks.length === 1 ? does : many(asks.length)}${where}`)
}

const WOULD = /(?<=this would make or archive )\d+(?= more)/u

/** Why requests of one kind wait, each reason once: one that counts says the count of them all. */
export const whyTogether = (approvals: ReadonlyArray<Approval>): ReadonlyArray<string> => {
	const all = approvals.reduce((sum, approval) => sum + countIn(approval), 0)
	return [...new Set(approvals.map(({ why }) => why.replace(WOULD, `${all}`)))]
}

// ---- What came of a batch ---------------------------------------------------------------------

/** What a batch that was let run says of itself: how many ran, and why the rest did not. */
export const batchRan = (ran: number, refused: ReadonlyArray<string>): string =>
	`Ran ${ran} of ${ran + refused.length} commands.${
		refused.length === 0 ? "" : ` ${refused.length} refused: ${[...new Set(refused)].join(" ")}`
	}`

const RAN = /^Ran (\d+) of (\d+) commands\.(?: \d+ refused: (.+))?$/su

/** The same read back: undefined for what is no batch's answer. */
const ranOf = (result: string) => {
	const found = RAN.exec(result)
	return found === null
		? undefined
		: { ran: Number(found[1]), refused: Number(found[2]) - Number(found[1]), why: found[3] }
}

/** One request's answer: how many records it was about, and what it became, or why it was not taken. */
export interface Came {
	readonly count: number
	readonly state: Approval["state"] | "not answered"
	readonly result: string | null
}

/** What came of answering requests of one kind: "87 filed, 1 refused: why". */
export const cameOf = (command: string | undefined, came: ReadonlyArray<Came>): string => {
	const done = command !== undefined && isTogether(command) ? DONE[command] : "done"
	const total = { ran: 0, refused: 0, denied: 0, open: 0 }
	const whys = new Set<string>()
	for (const { count, state, result } of came) {
		const batch = result === null ? undefined : ranOf(result)
		if (state === "used") {
			total.ran += batch?.ran ?? count
			total.refused += batch?.refused ?? 0
			if (batch?.why !== undefined) {
				whys.add(batch.why)
			}
		} else if (state === "denied") {
			total.denied += count
		} else if (state === "not answered") {
			total.open += count
			whys.add(result ?? "try again.")
		} else {
			total.refused += count
			whys.add(result ?? "nobody answered in time.")
		}
	}
	const parts = [
		...(total.ran > 0 ? [`${total.ran} ${done}`] : []),
		...(total.denied > 0 ? [`${total.denied} denied`] : []),
		...(total.refused > 0 ? [`${total.refused} refused`] : []),
		...(total.open > 0 ? [`${total.open} not answered`] : []),
	].join(", ")
	return whys.size === 0 ? `${parts}.` : `${parts}: ${[...whys].join(" ")}`
}

/** The kind of thing a group's requests ask for. */
export const kindOf = (approval: Approval): string | undefined =>
	isHoldable(approval.command) ? askedOf(approval)?.command : undefined
