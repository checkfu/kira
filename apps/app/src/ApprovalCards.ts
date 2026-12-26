import { lookingOf, lookingSource } from "./Looking.ts"
import { APPROVAL_LASTS, isTheirsAlone } from "@kira/board/Approvals"
import type { Approval as HeldCommand, Holdable } from "@kira/board/Approvals"
import { groupOf } from "@kira/board/ApprovalGroups"
import { askedFor, isHoldable, linesOf, WHY_IT_ASKS } from "@kira/board/ApprovalWords"
import { LEEWAY_WORDS, SENT_TO_HOST } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	nameOf,
	actorsOf,
	Bots,
	BotNames,
	AnswerApproval,
	ApprovalsOf,
	ConnectionOffersOf,
	failureText,
	GetMe,
	People,
	RefreshAll,
	SecretAsksOf,
} from "./Kira.ts"
import { linksMade } from "./LinkMade.ts"
import { nowOf, nowSource } from "./Now.ts"
import type { Actor } from "./Issue.ts"
import { changesSinceHref } from "./routes.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { asksOver, asksStack } from "./AsksRoom.ts"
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
	// a chat's stand over the box its person writes in, in what scrolls there (AsksRoom.ts)
	docked: { paddingBlockEnd: 8 },
	// how many wait, said also while some are scrolled out of sight
	count: {
		position: "sticky",
		// over the edge the room keeps for a card's focus ring too
		insetBlockStart: -4,
		zIndex: 1,
		marginBlock: "-4px 0",
		marginInline: -4,
		paddingBlock: "4px 8px",
		paddingInline: 4,
		backgroundColor: color.panel,
		fontSize: font.sm,
		color: color.muted,
	},
	// the inbox's: rows of the list the notices under them are, a hairline between
	rows: { gap: 0, minWidth: 0 },
})

const CHOICES = [
	{ id: "yes", label: "Approve", answered: "Approved", primary: true },
	{ id: "no", label: "Deny", answered: "Denied", dismiss: true },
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

/** The repositories a session on the agent service works on, from the card's lines that say it may push there. */
const PUSHES = /^It works on a copy of (\S+?),/u
const repositoriesOf = (head: ReadonlyArray<string>) =>
	head.flatMap((line) => PUSHES.exec(line)?.[1] ?? [])

/** What the words a card gives whole are called; those of any command not here stand under "In full". */
const WORDS_ARE: Partial<Record<Holdable, string>> = {
	CodeStart: "Prompt",
	CodeSay: "Message",
	CodeRun: "Script",
	Handoff: "Work",
	HelpersStart: "What each does",
	Propose: "Note",
	InstructionsSet: "What it should do",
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
 * whatever the command. A line of the card with their name says how to read them ("- goes, + comes"),
 * and stands over them. An automation's question that its title holds is not said twice.
 */
const wholeOf = (approval: HeldCommand): Whole | undefined => {
	const { command, shown } = approval
	const { head, said } = linesOf(shown)
	const step = command === "automation_step"
	return !isHoldable(command) ||
		said === "" ||
		(step && askedFor(approval).endsWith(`\u201c${said.trim()}\u201d`))
		? undefined
		: {
				label:
					head.find((line) => line.startsWith(`${WORDS_ARE[command]}: `)) ??
					WORDS_ARE[command] ??
					"In full",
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
		case "InstructionsSet":
		case "Handoff":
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

/** The fields each command's title gives in full (askedFor). */
const IN_TITLE = new Map([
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
	if (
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
	if (approval.command === "automation_step") {
		return undefined
	}
	const face = saidOf(approval)
	const { head, said } = linesOf(approval.shown)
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
	approval.command === "automation_step" ? {} : { details: `${approval.why}\n\n${approval.shown}` }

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
		? `I approved ${what}. ${settled.replace(/(?<![.!?])$/u, ".")} Carry on from there.`
		: `I said no to ${what}: nothing ran. Go another way, or ask me what I'd rather.`
}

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
	}),
	message: ApprovalCardsMessage,
	events: ApprovalCardsEvents,
	reads: { looking: lookingSource, now: nowSource },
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
	init: () => ({ outcome: null }),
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
		const looking = lookingOf(h)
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
		const inChat = chat !== undefined && alone === undefined && together === undefined
		const among = [
			...shown,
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
					can: !looking && (!isTheirsAlone(approval) || approval.for === me) ? ["answer"] : [],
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
		// several together, rows of one list; a chat's, and one open alone beside the inbox, cards
		const cards = shown.map((approval) =>
			cardOf(approval, inChat || alone !== undefined ? "card" : "row", together !== undefined),
		)
		return cards.length === 0
			? h.props.whenNone === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs(sx(styles.none)).children(h.props.whenNone)
			: h.section
					.attrs({
						"aria-label": chat === undefined ? "Waiting for approval" : "Waiting for your approval",
						...sx(
							inChat ? styles.docked : styles.list,
							chat === undefined && alone === undefined && styles.rows,
						),
					})
					.children(
						// the last of several may be out of sight
						inChat &&
							cards.length > 1 &&
							h.p
								.key("count")
								.attrs({ ...asksOver, ...sx(styles.count) })
								.children(`${shown.length} requests wait for your yes`),
						...(inChat ? [asksStack(h, ...cards)] : cards),
					)
	},
})
