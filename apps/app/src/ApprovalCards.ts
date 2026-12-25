import { APPROVAL_LASTS, isTheirsAlone } from "@kira/board/Approvals"
import type { Approval as HeldCommand, Holdable } from "@kira/board/Approvals"
import {
	askedTogether,
	cameOf,
	countIn,
	groupOf,
	isGroup,
	isOneAnswer,
	kindOf,
	namesIn,
	waitingIn,
	whyTogether,
} from "@kira/board/ApprovalGroups"
import { askedFor, batchOf, isHoldable, linesOf, WHY_IT_ASKS } from "@kira/board/ApprovalWords"
import { LEEWAY_WORDS, SENT_TO_HOST } from "@kira/board/CodeSessions"
import { Priority } from "@kira/board/Values"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	nameOf,
	actorsOf,
	Bots,
	BotNames,
	AnswerApproval,
	AnswerApprovals,
	ApprovalsOf,
	ConnectionOffersOf,
	failureText,
	GetMe,
	People,
	RefreshAll,
	SecretAsksOf,
} from "./Kira.ts"
import type { ApprovalAnswered } from "./Kira.ts"
import { linksMade } from "./LinkMade.ts"
import { nowOf, nowSource } from "./Now.ts"
import type { Actor } from "./Issue.ts"
import { priorityLabel } from "./Issue.ts"
import { changesSinceHref } from "./routes.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { stillOpen } from "./StillOpen.ts"

const styles = stylex.create({
	none: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: font.base,
		color: color.muted,
	},
	list: { display: "flex", flexDirection: "column", gap: 8, paddingBlockEnd: 8 },
	// a chat's stand over the box its person writes in, and grow upward from it: the first asked is
	// nearest the thumb and stays where it is as others come in (what they stand in scrolls: AsksRoom.ts)
	docked: { flexDirection: "column-reverse" },
	count: { margin: 0, paddingBlockEnd: 8, fontSize: font.sm, color: color.muted },
	// the inbox's: rows of the list the notices under them are, a hairline between
	rows: { gap: 0, minWidth: 0 },
	// several asked for together: their card, and under it what opens each with its own answer
	together: {
		display: "flex",
		flexDirection: "column",
		alignItems: "stretch",
		gap: 4,
		minWidth: 0,
	},
	each: { alignSelf: "flex-start" },
	sent: { margin: 0, fontSize: font.base, color: color.fg },
})

const CHOICES = [
	{ id: "yes", label: "Approve", answered: "Approved", primary: true },
	{ id: "no", label: "Deny", answered: "Denied", dismiss: true },
] as const
const CHOICES_FOR_ALL = [
	{ id: "yes", label: "Approve all", answered: "Approved", primary: true },
	{ id: "no", label: "Deny all", answered: "Denied", dismiss: true },
] as const

/** One fact a card gives to decide by: "Project: Launch". */
interface Fact {
	readonly label: string
	readonly value: string
	readonly href?: string
}

/**
 * What a held command says wherever it is listed or opened: what is asked, the facts, and what to
 * watch for. Who asks is said beside it, never in the title: a list of one bot's asks would read
 * alike from its first word.
 */
interface Said {
	readonly title: string
	readonly facts: ReadonlyArray<Fact>
	readonly warnings: ReadonlyArray<string>
	/** The words a yes would send, write or run, every line of them, for the card alone. */
	readonly whole?: Whole
}

interface Whole {
	readonly label: string
	readonly value: string
	/** the card's title beside it: in a list, the title may quote how it begins */
	readonly title: string
}

const facts = (
	...pairs: ReadonlyArray<readonly [string, string | undefined]>
): ReadonlyArray<Fact> =>
	pairs.flatMap(([label, value]) => (value === undefined || value === "" ? [] : [{ label, value }]))

/** A step's id as its name: "file_issue" is "File issue". */
const inWords = (id: string | undefined) => {
	const words = id?.replaceAll("_", " ")
	return words === undefined ? undefined : words.charAt(0).toUpperCase() + words.slice(1)
}

const decodePriority = Schema.decodeUnknownOption(Priority)
const priorityOf = (value: string | undefined) =>
	Option.getOrUndefined(Option.map(decodePriority(value), (priority) => priorityLabel[priority]))

/** The repositories a session on the agent service works on, from the card's lines that say it may push there. */
const PUSHES = /^It works on a copy of (\S+?),/u
const repositoriesOf = (head: ReadonlyArray<string>) =>
	head.flatMap((line) => PUSHES.exec(line)?.[1] ?? [])

/** Asked for by older boards, with a line for each of the command's fields and no words given whole. */
const FIELDS_ALONE: ReadonlySet<string> = new Set([
	"IssueFile",
	"IssueArchive",
	"ProjectCreate",
	"ProjectArchive",
	"act_many",
])

/** What the words a card gives whole are called; those of any command not here stand under "In full". */
const WORDS_ARE: Partial<Record<Holdable, string>> = {
	CodeStart: "Prompt",
	CodeSay: "Message",
	CodeRun: "Script",
	Handoff: "Work",
	HelpersStart: "What each does",
	Propose: "Note",
	// the card's own line above the changes, which says how to read them
	InstructionsSet: "What it should do: - goes, + comes",
	BotMake: "What it should do",
	BotChange: "What it should do, line by line",
	TaskAdd: "What to do",
	TaskChange: "What to do",
	WatchAdd: "What to do",
	PictureMake: "Prompt",
	MachineWrite: "Text",
	MachineRun: "Command",
	automation_step: "Question",
}

/**
 * The words a card gives whole, for its face: whoever says yes reads all of them before the press,
 * whatever the command. An automation's question that its title holds is not said twice.
 */
const wholeOf = (approval: HeldCommand): Whole | undefined => {
	const { command, shown } = approval
	const { head, said } = linesOf(shown)
	const step = command === "automation_step"
	return !isHoldable(command) ||
		FIELDS_ALONE.has(command) ||
		said === "" ||
		(step && askedFor(approval).endsWith(`\u201c${said.trim()}\u201d`))
		? undefined
		: {
				label: WORDS_ARE[command] ?? "In full",
				value: said,
				title: step ? "Answer an automation" : askedFor({ command, shown: head.join("\n") }),
			}
}

/**
 * What a held command is, as a title that begins with what is asked and the facts a person needs to
 * decide, read from the card the board wrote. The inbox's row and the card, at any width, both read
 * it here; its title is the board's own (ApprovalWords.ts).
 */
export const saidOf = (approval: HeldCommand): Said => {
	const { head, fields, said } = linesOf(approval.shown)
	const title = askedFor(approval)
	const whole = wholeOf(approval)
	const told = (more: ReadonlyArray<Fact> = [], warnings: ReadonlyArray<string> = []): Said => ({
		title,
		// last: what is asked comes before why it waits at all
		facts: [...more, ...facts([WHY_IT_ASKS, fields.get(WHY_IT_ASKS)])],
		warnings,
		...(whole === undefined ? {} : { whole }),
	})
	const { command } = approval
	if (!isHoldable(command)) {
		return told()
	}
	switch (command) {
		case "IssueFile":
			return told(
				facts(["Project", fields.get("project")], ["Priority", priorityOf(fields.get("priority"))]),
			)
		case "IssueArchive":
		case "ProjectCreate":
		case "ProjectArchive":
		case "InstructionsSet":
		case "Handoff":
		case "act_many":
			return told()
		case "HelpersStart":
			return told(facts(["Price", fields.get("Price")]))
		case "Propose":
			return told(facts(["Path", fields.get("Path")], ["Read by", fields.get("Read by")]))
		case "PictureMake":
			return told(facts(["Costs", fields.get("Costs")], ["Sent to", fields.get("Sent to")]))
		// which file it is, is the title's
		case "MachineRead":
			return told(facts(["Folder", fields.get("Folder")], ["From line", fields.get("From line")]))
		case "MachineWrite":
			return told(
				facts(
					["Folder", fields.get("Folder")],
					["Text", said === "" ? "None: the file is left with nothing in it" : undefined],
				),
			)
		case "MachineRun":
			return told(facts(["Folder", fields.get("Folder")]), [
				"It runs as you on that computer, and can reach all that you can there. It can't be undone.",
			])
		case "WatchAdd":
			return told(
				facts(
					["Page", fields.get("Page")],
					["Read", fields.get("Read")],
					["Only", fields.get("Only")],
					["Starts when", fields.get("Starts when")],
					["Only when", fields.get("Only when")],
				),
			)
		case "TaskAdd":
		case "TaskChange":
			return told(
				facts(
					...["Automation", "Runs", "Time zone", "Last day", "If missed", "Model", "Paused"].map(
						(label) => [label, fields.get(label)] as const,
					),
				),
			)
		case "SelfSet":
			return told(
				facts(
					...["Name", "Look", "Model", "Backup models", "Price", "Thinking"].map(
						(label) => [label, fields.get(label)] as const,
					),
				),
			)
		case "BotMake":
		case "BotChange":
		case "BotRetire":
			// which bot it is, or is to be called, is the title's
			return told(
				facts(
					...(command === "BotChange" ? ["Name"] : []).map(
						(label) => [label, fields.get(label)] as const,
					),
					...[
						"Look",
						"Model",
						"Price",
						"Limit",
						"Shared",
						"Starts with",
						"What it should do",
						"Then",
					].map((label) => [label, fields.get(label)] as const),
				),
			)
		case "TableRemoveColumn":
		case "TableChangeColumn":
			return told(facts(["Affects", fields.get("Affects")]))
		case "DesignShare":
			return told(
				facts(["Shows", fields.get("Shows")], ["Stops working", fields.get("Stops working")]),
				["Anyone with the link sees it, without signing in."],
			)
		case "UndoSession":
			return told([
				{
					label: "Changes",
					value: "Every one it made that day until it asked, and still stands",
					href: changesSinceHref(approval.bot, Date.parse(approval.day)),
				},
			])
		case "CodeStart": {
			const machine = fields.get("Machine")
			const project = facts(["Project", fields.get("Project")], ["Issue", fields.get("Issue")])
			if (machine !== undefined) {
				return told([
					...facts(["Machine", machine], ["Started by", fields.get("Started by")]),
					...project,
					...facts(
						// it may be someone else's code: a fork's pull request says so
						["Starts from", fields.get("Starts from")],
						["Repositories", fields.get("Repositories")],
						["Tool", fields.get("Tool")],
						["Works as", fields.get("Works as")],
					),
				])
			}
			const model = fields.get("Model")
			const repositories = repositoriesOf(head)
			return told(
				[
					...facts(["Runs on", fields.get("Runs on")]),
					...project,
					...facts(
						["Starts from", fields.get("Starts from")],
						[repositories.length > 1 ? "Repositories" : "Repository", repositories.join(", ")],
						// whether it asks before it does a thing, by its own name
						...Object.values(LEEWAY_WORDS).map(({ label }) => [label, fields.get(label)] as const),
						// the service's own first model is no fact to decide by; one named is
						["Model", model === undefined || model.endsWith("'s first") ? undefined : model],
						["Spends", "Model time on this workspace's key"],
					),
				],
				// secrets handed to it are worth a look before the yes
				head.filter((line) => line.startsWith("It gets the secrets")),
			)
		}
		case "CodeSay":
			return told(
				facts(
					["Session", fields.get("Session")],
					["Said by", fields.get("Said by")],
					["Machine", fields.get("Machine")],
				),
			)
		case "CodeRun":
			return told(
				facts(
					["Session", fields.get("Session")],
					["Machine", fields.get("Machine")],
					["Project", fields.get("Project")],
				),
			)
		case "automation_step":
			return told(
				facts(["Automation", head[0]], ["Step", inWords(fields.get("step"))]),
				fields.get("for")?.endsWith("(marked outside)") === true
					? ["Its run holds words from outside."]
					: [],
			)
	}
}

/**
 * What a card's Details holds below why it waits: the fields of what will run, word for word. The
 * board heads them with the command's own name ("IssueFile"), which says nothing to a person and
 * is left off. A batch's blocks keep theirs: its first line is not its own name but its first
 * command's, and the names are what tell the blocks apart.
 */
export const detailsOf = (approval: HeldCommand) => {
	const [first, ...rest] = approval.shown.split("\n")
	return first === approval.command ? rest.join("\n") : approval.shown
}

/** The fields each command's title gives in full (askedFor). */
const IN_TITLE = new Map([
	["IssueFile", ["title"]],
	["IssueArchive", ["issue"]],
	["ProjectCreate", ["name"]],
	["ProjectArchive", ["project"]],
	["TableRemoveColumn", ["Takes", "Table"]],
	["TableChangeColumn", ["Takes", "Table"]],
	["DesignShare", ["Design"]],
	["BotMake", ["Name"]],
	["BotChange", ["Bot"]],
	["BotRetire", ["Bot"]],
	["Handoff", ["To"]],
	["HelpersStart", ["Helpers"]],
	["MachineRead", ["File"]],
	["MachineWrite", ["File"]],
])

/** A line of a card's head that its face does not say, by name; undefined for one it does. */
const nameOfLine = (
	approval: HeldCommand,
	line: string,
	{ title, facts: told, warnings, whole }: Said,
) => {
	const { command, shown } = approval
	// the command's own name is no part of what it says
	if (
		line === command ||
		line === whole?.label ||
		warnings.includes(line) ||
		(command === "UndoSession" && /^Undo \d+ /u.test(line)) ||
		(command === "CodeRun" && line.startsWith("Run: "))
	) {
		return undefined
	}
	if (line === SENT_TO_HOST) {
		return "what is sent to the agent service"
	}
	if (PUSHES.test(line)) {
		return "what it may push"
	}
	const at = line.indexOf(": ")
	if (at <= 0 || at > 30) {
		return "other lines"
	}
	const label = line.slice(0, at)
	const value = line.slice(at + 2)
	// a second line of the same name is not the one the face gives
	const said =
		linesOf(shown).fields.get(label) === value &&
		(told.some((fact) => fact.label.toLowerCase() === label.toLowerCase()) ||
			(IN_TITLE.get(command)?.includes(label) === true && title.includes(value)))
	return said ? undefined : label.charAt(0).toUpperCase() + label.slice(1)
}

/**
 * What a card holds that neither its title nor its facts say, by name: the yes is for all of it, so
 * the card says what else is behind Details. Undefined where it says everything, as an automation's
 * step does.
 */
export const leftToDetails = (approval: HeldCommand): string | undefined => {
	const { command, shown } = approval
	if (command === "automation_step") {
		return undefined
	}
	const count = command === "act_many" ? batchOf(shown).length : 0
	if (count > 0) {
		return count === 1 ? "its one change in full" : `each of its ${count} changes`
	}
	const face = saidOf(approval)
	const { head, said } = linesOf(shown)
	const left = new Set(head.flatMap((line) => nameOfLine(approval, line, face) ?? []))
	if (said.trim() !== "" && face.whole === undefined) {
		left.add("the words in full")
	}
	return left.size === 0 ? undefined : [...left].join(", ")
}

interface More {
	readonly details?: string
}

/**
 * What a card shows beside its title and facts: why it waits and what will run, word for word. An
 * automation's step has no more: its face says what it asks, and which run and step ask it.
 * SEEN: the run's page said each of the three twice.
 */
export const moreOf = (approval: HeldCommand): More =>
	approval.command === "automation_step"
		? {}
		: { details: `${approval.why}\n\n${detailsOf(approval)}` }

/**
 * Who asks, to who is reading: their own bot by its name alone ("Claude"), as a narrow row that
 * began with the reader's name cut the bot's; another's as "Ada via Claude".
 */
export const askerOf = (
	approval: Pick<HeldCommand, "for" | "client" | "bot">,
	actors: ReadonlyArray<Actor>,
	me: string | null | undefined,
) =>
	approval.for === me
		? (approval.client ?? nameOf(actors, approval.bot))
		: `${nameOf(actors, approval.for)} via ${approval.client ?? "a bot"}`

/** How long before an ask runs out its card says so. */
const SOON = 6 * 3_600_000

/** That an ask runs out soon, in whole hours, so what reads it aloud is not told every minute. */
export const expiresWords = (askedAt: number, now: number | null): string | undefined => {
	const left = now === null ? SOON : askedAt + APPROVAL_LASTS - now
	const hours = Math.floor(left / 3_600_000)
	return left >= SOON
		? undefined
		: hours < 1
			? "Expires within the hour"
			: `Expires in ${hours === 1 ? "an hour" : `${hours} hours`}`
}

/** Who asked the bot for it, read from their message as the card is read. */
const promptedBy = ({ asked }: Pick<HeldCommand, "asked">): ReadonlyArray<Fact> =>
	asked === undefined
		? []
		: [
				{
					label: "Prompted by",
					value: asked.words,
					...(asked.path === null ? {} : { href: asked.path }),
				},
			]

/** What came of a settled approval, as its bot is told it: with the ids it goes on by. */
export const settledFor = (approval: HeldCommand) =>
	approval.state === "used"
		? (approval.result ?? "Done.")
		: approval.state === "failed"
			? `It didn't run: ${approval.result ?? "the board refused it."}`
			: approval.state === "withdrawn"
				? `Withdrawn. ${approval.result ?? "The bot was disconnected."}`
				: approval.state === "expired"
					? "It expired before anyone answered: nothing ran."
					: "Denied: nothing ran."

/** What a settled approval tells the person who answered: the same, without the ids. */
export const settledText = (approval: HeldCommand) =>
	settledFor(approval).replaceAll(/ \([a-z]+_[a-z0-9]{16,}\)/gu, "")

/**
 * What a bot is told in its chat once its person answered there: what they said, and what came
 * of it, so it goes on from there or goes another way.
 */
export const answerWords = (
	approval: Pick<HeldCommand, "command" | "shown">,
	yes: boolean,
	settled: string,
) => {
	const what = `your request (${askedFor(approval)})`
	return yes
		? `I approved ${what}. ${settled} Carry on from there.`
		: `I said no to ${what}: nothing ran. Go another way, or ask me what I'd rather.`
}

/**
 * What came of one answer for requests read as one, in a line for its person; whether every one was
 * taken and ran; and the ids of those it settled.
 */
export const cameTogether = (
	asked: ReadonlyArray<HeldCommand>,
	answers: ReadonlyArray<typeof ApprovalAnswered.Type>,
) => {
	const counts = new Map(asked.map((each) => [each.id, countIn(each)]))
	const came = answers.map((each) => ({
		count: counts.get(each.id) ?? 1,
		...(each._tag === "Settled"
			? { state: each.state, result: each.result }
			: { state: "not answered" as const, result: each.why }),
	}))
	const [first] = asked
	return {
		said: cameOf(first === undefined ? undefined : kindOf(first), came),
		well: came.every(({ state }) => state === "used" || state === "denied"),
		settled: answers.flatMap((each) => (each._tag === "Settled" ? [each.id] : [])),
		/** the public links those made, for the notice that shows them */
		links: answers.flatMap((each) =>
			each._tag === "Settled" && each.link !== undefined ? [each.link] : [],
		),
	}
}

/** What a bot is told once, when its person answered many of its requests together. */
const answerAllWords = (asked: ReadonlyArray<HeldCommand>, yes: boolean, said: string) => {
	const what = `all ${asked.length} requests (${askedTogether(asked)})`
	return yes
		? `I approved ${what}. ${said} Carry on from there.`
		: `I said no to ${what}. ${said} Go another way, or ask me what I'd rather.`
}

/** One answer for several requests of a chat, while it is on its way for them. */
const ForAll = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Sent", { yes: Schema.Boolean, ids: Schema.Array(Schema.String) }),
])

const ApprovalCardsMessage = UiSchema.TaggedEnum({
	Picked: { id: Schema.String, yes: Schema.Boolean },
	Answered: {
		id: Schema.String,
		text: Schema.String,
		failed: Schema.Boolean,
		/** what the bot is told in its chat, when the cards are a chat's */
		tell: Schema.NullOr(Schema.String),
		/** the public link the yes made */
		link: Schema.optional(Schema.String),
	},
	/** one answer for the requests a card showed together, by their ids */
	PickedAll: { ids: Schema.Array(Schema.String), yes: Schema.Boolean },
	AnsweredAll: {
		/** the oldest of them, which names their toast */
		first: Schema.String,
		said: Schema.String,
		well: Schema.Boolean,
		settled: Schema.Array(Schema.String),
		links: Schema.Array(Schema.String),
		tell: Schema.NullOr(Schema.String),
	},
	/** a group's requests are shown one by one under its card, or no longer */
	ToggledEach: { group: Schema.String },
})

const ApprovalCardsEvents = UiSchema.TaggedEnum({
	/** A chat's card was answered: what its bot should be told, for the chat to say to it. */
	Answered: { tell: Schema.String },
	/** One card alone (`only`), or one of a group's (`together`), was answered: what came of it, for the page that holds it to say. */
	Settled: { said: Schema.String },
})

const none = (): ReadonlyArray<{ readonly id: string }> => []

/**
 * Commands a bot sent that wait for a person's yes, oldest first: a chat's, or the one open beside
 * the inbox. The card shows why it was held and the command word for
 * word, as it will run; any member may approve or deny it.
 */
export const ApprovalCards = Html.component({
	name: "ApprovalCards",
	props: Schema.Struct({
		/** what to say when nothing waits; null shows nothing, for a list that has rows of its own */
		whenNone: Schema.NullOr(Schema.String),
		/**
		 * A chat's cards: only what its bot holds for the person signed in, who alone answers here;
		 * the bot is told each answer in this chat.
		 */
		chat: Schema.optionalKey(Schema.Struct({ id: Schema.String, bot: Schema.String })),
		/** one held command alone, by its id, as a card with what will run in full */
		only: Schema.optionalKey(Schema.String),
		/** the requests read as one under this id (ApprovalGroups.ts), each a row with what it asks for */
		together: Schema.optionalKey(Schema.String),
	}),
	model: Schema.Struct({
		outcome: Schema.NullOr(Outcome),
		forAll: ForAll,
		/** what answers for several have settled: a list read before that still holds them */
		settled: Schema.Array(Schema.String),
		/** the groups whose requests are shown one by one */
		opened: Schema.Array(Schema.String),
	}),
	message: ApprovalCardsMessage,
	events: ApprovalCardsEvents,
	reads: { now: nowSource },
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// the cards under these in a chat: one that comes or goes moves them
		secrets: {
			query: SecretAsksOf,
			args: ({ props }) => (props.chat === undefined ? undefined : { bot: props.chat.bot }),
		},
		offers: {
			query: ConnectionOffersOf,
			args: ({ props }) => (props.chat === undefined ? undefined : { bot: props.chat.bot }),
		},
	},
}).make({
	init: () => ({ outcome: null, forAll: { _tag: "None" as const }, settled: [], opened: [] }),
	update: ($, message) => {
		const refresh = RefreshAll.make({}).pipe(Command.asNoop)
		return ApprovalCardsMessage.match(message, {
			Picked: ({ id, yes }) => {
				const asked = Option.getOrElse(
					stillOpen($.queries.approvals),
					(): ReadonlyArray<HeldCommand> => [],
				).find((each) => each.id === id)
				const chat = $.props.chat
				return $.evolve({ outcome: pending(id) }).run(
					AnswerApproval.make({ id, yes }).pipe(
						Command.match({
							onSuccess: (settled) =>
								ApprovalCardsMessage.Answered({
									id,
									text: settledText(settled),
									failed: settled.state === "failed",
									link: settled.link,
									tell:
										chat === undefined || asked === undefined
											? null
											: answerWords(asked, yes, settledFor(settled)),
								}),
							onFailure: (failure) =>
								ApprovalCardsMessage.Answered({
									id,
									text: failureText(failure),
									failed: true,
									tell: null,
								}),
						}),
					),
				)
			},
			Answered: ({ id, text, failed, tell, link }) => {
				const answered = $.evolve({ outcome: failed ? refused(id, text) : accepted(id) }).send(
					ToastProvider,
					link === undefined
						? showToast({
								id: `approval:${id}`,
								title: text,
								variant: failed ? "danger" : "success",
							})
						: linksMade([link]),
				)
				// a yes can file, change or archive records: every screen reads again; in a chat its
				// bot hears the answer too, said in the chat
				return tell === null
					? ($.props.only === undefined && $.props.together === undefined
							? answered
							: answered.emit(ApprovalCardsEvents.Settled({ said: text }))
						).run(refresh)
					: answered.emit(ApprovalCardsEvents.Answered({ tell })).run(refresh)
			},
			PickedAll: ({ ids, yes }) => {
				const asked = Option.getOrElse(
					stillOpen($.queries.approvals),
					(): ReadonlyArray<HeldCommand> => [],
				).filter((each) => each.state === "asked" && ids.includes(each.id))
				const [first] = asked
				return first === undefined || $.model.forAll._tag === "Sent"
					? $.model
					: $.evolve({
							forAll: { _tag: "Sent", yes, ids: asked.map((each) => each.id) },
						}).run(
							AnswerApprovals.make({ ids: asked.map((each) => each.id), yes }).pipe(
								Command.map((answers) => {
									const { said, well, settled, links } = cameTogether(asked, answers)
									return ApprovalCardsMessage.AnsweredAll({
										first: first.id,
										said,
										well,
										settled,
										links,
										tell: settled.length > 0 ? answerAllWords(asked, yes, said) : null,
									})
								}),
							),
						)
			},
			AnsweredAll: ({ first, said, well, settled, links, tell }) => {
				const toasted = $.evolve({
					forAll: { _tag: "None" },
					settled: [...$.model.settled, ...settled],
				}).send(
					ToastProvider,
					showToast({
						id: `approval:${first}`,
						title: said,
						variant: well ? "success" : "danger",
					}),
				)
				const answered =
					links.length === 0 ? toasted : toasted.send(ToastProvider, linksMade(links))
				return (
					tell === null ? answered : answered.emit(ApprovalCardsEvents.Answered({ tell }))
				).run(refresh)
			},
			ToggledEach: ({ group }) =>
				$.evolve({
					opened: $.model.opened.includes(group)
						? $.model.opened.filter((each) => each !== group)
						: [...$.model.opened, group],
				}),
		})
	},
	view: (h, model) => {
		const open = Option.getOrElse(
			stillOpen(h.queries.approvals),
			(): ReadonlyArray<HeldCommand> => [],
		).filter((approval) => approval.state === "asked")
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const now = nowOf(h)
		const chat = h.props.chat
		// a chat's: its bot's, for the person signed in, who answers them here
		const { only: alone, together } = h.props
		const shown =
			alone !== undefined
				? open.filter((approval) => approval.id === alone)
				: together !== undefined
					? open.filter((approval) => groupOf(approval) === together)
					: chat === undefined
						? open
						: open.filter((approval) => approval.bot === chat.bot && approval.for === me)
		const { forAll } = model
		const inChat = chat !== undefined && alone === undefined && together === undefined
		// those an answer is on its way for are said in a line, however the list is read meanwhile;
		// those it settled are gone, though the list was last read before that
		const sent = new Set([...model.settled, ...(forAll._tag === "Sent" ? forAll.ids : [])])
		const waiting = inChat ? shown.filter((approval) => !sent.has(approval.id)) : shown
		const among = [
			...waiting,
			...Option.getOrElse(stillOpen(h.queries.secrets), none),
			...Option.getOrElse(stillOpen(h.queries.offers), none),
		]
			.map(({ id }) => id)
			.join(" ")
		/** One request's card, or its row when it is one of several in a list. */
		const cardOf = (approval: HeldCommand, look: "card" | "row", inGroup: boolean) => {
			const { title, facts: told, warnings, whole } = saidOf(approval)
			const more = moreOf(approval)
			return Approval(h, {
				key: `approval:${approval.id}`,
				props: {
					id: approval.id,
					title: whole?.title ?? title,
					fields: [
						// first, and before any press: the yes is for these very words. Opened alone, the card's
						// Details, where it has them, are open under it and hold them
						...(whole === undefined || (alone !== undefined && more.details !== undefined)
							? []
							: [{ label: whole.label, value: whole.value, kind: "code" as const }]),
						...promptedBy(approval),
						...told,
						// what a batch of a group is of, a line each
						...(!inGroup || namesIn(approval).length === 0
							? []
							: [
									{
										label: "Each",
										value: namesIn(approval).join("\n"),
										kind: "long" as const,
									},
								]),
					],
					warnings,
					...more,
					also: leftToDetails(approval),
					expires: expiresWords(approval.askedAt, now),
					digest: approval.id,
					among,
					actor: { id: approval.bot, name: askerOf(approval, actors, me), kind: "agent" },
					askedAbove: inGroup,
					choices: CHOICES,
					can: !isTheirsAlone(approval) || approval.for === me ? ["answer"] : [],
					whoMayAnswer:
						chat !== undefined
							? "You: it waits in your chat"
							: isTheirsAlone(approval)
								? `Only ${nameOf(actors, approval.for)}`
								: "Any member",
					state: { _tag: "Pending" },
					listed: true,
					look,
					...(alone === undefined ? {} : { inFull: true }),
					outcome: model.outcome,
				},
				onEmit: only({
					RequestedPick: ({ choice }) =>
						ApprovalCardsMessage.Picked({ id: approval.id, yes: choice === "yes" }),
				}),
			})
		}
		/** Several a bot asked for at once: one card with one answer, and each with its own under it. */
		const groupCard = (id: string, held: readonly [HeldCommand, ...ReadonlyArray<HeldCommand>]) => {
			const [first] = held
			const opened = model.opened.includes(id)
			const names = held.flatMap((each) => {
				const many = namesIn(each)
				return many.length === 0 ? [saidOf(each).title] : many
			})
			return h.div
				.key(`group:${id}`)
				.attrs(sx(styles.together))
				.children(
					Approval(h, {
						key: `approval:${id}`,
						props: {
							id,
							title: askedTogether(held),
							fields: [
								...promptedBy(first),
								{ label: "Sent as", value: `${held.length} requests` },
								...saidOf(first).facts.filter(({ label }) => label === WHY_IT_ASKS),
							],
							details: `${whyTogether(held).join("\n")}\n\n${names.join("\n")}`,
							expires: expiresWords(first.askedAt, now),
							digest: id,
							among,
							actor: { id: first.bot, name: askerOf(first, actors, me), kind: "agent" },
							choices: CHOICES_FOR_ALL,
							can: forAll._tag === "None" ? ["answer"] : [],
							whoMayAnswer: "You: it waits in your chat",
							state: { _tag: "Pending" },
							listed: true,
							look: "card",
							outcome: null,
						},
						onEmit: only({
							RequestedPick: ({ choice }) =>
								ApprovalCardsMessage.PickedAll({
									ids: held.map((each) => each.id),
									yes: choice === "yes",
								}),
						}),
					}),
					Button(h, { size: "sm", emphasis: "ghost", style: styles.each })
						.attrs({ "aria-expanded": opened ? "true" : "false" })
						.on("click", ApprovalCardsMessage.ToggledEach({ group: id }))
						.children(opened ? "Hide each request" : "Answer each request"),
					opened &&
						h.div
							.attrs(sx(styles.list, styles.rows))
							.children(...held.map((each) => cardOf(each, "row", true))),
				)
		}
		const cards = inChat
			? waitingIn(waiting).flatMap(
					({ id, approvals }): View.Children<typeof ApprovalCardsMessage.Type, never> =>
						isGroup(id) && isOneAnswer(approvals[0])
							? [groupCard(id, approvals)]
							: approvals.map((approval) => cardOf(approval, "card", false)),
				)
			: // several together, rows of one list; open alone beside the inbox, a card
				waiting.map((approval) =>
					cardOf(approval, alone === undefined ? "row" : "card", together !== undefined),
				)
		return cards.length === 0 && forAll._tag === "None"
			? h.props.whenNone === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs(sx(styles.none)).children(h.props.whenNone)
			: h.section
					.attrs({
						"aria-label": chat === undefined ? "Waiting for approval" : "Waiting for your approval",
						...sx(!inChat && styles.list, chat === undefined && alone === undefined && styles.rows),
					})
					.children(
						forAll._tag === "Sent" &&
							h.p
								.key("sent")
								.attrs({ role: "status", ...sx(styles.sent) })
								.children(`${forAll.yes ? "Approving" : "Denying"} ${forAll.ids.length} requests…`),
						// the last of several may be out of sight
						inChat &&
							cards.length > 1 &&
							h.p
								.key("count")
								.attrs(sx(styles.count))
								.children(`${waiting.length} requests wait for your yes`),
						...(inChat
							? [
									h.div
										.key("cards")
										.attrs(sx(styles.list, styles.docked))
										.children(...cards),
								]
							: cards),
					)
	},
})
