import { HOLDABLE } from "@kira/board/Approvals"
import type { Approval as HeldCommand, Holdable } from "@kira/board/Approvals"
import { COMMANDS } from "@kira/board/DoorSchemas"
import { Priority } from "@kira/board/Values"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	nameOf,
	actorsOf,
	Bots,
	BotNames,
	AnswerApproval,
	ApprovalsOf,
	failureText,
	GetMe,
	People,
	RefreshAll,
} from "./Kira.ts"
import type { Actor } from "./Issue.ts"
import { priorityLabel } from "./Issue.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

const styles = stylex.create({
	none: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: text.base,
		color: color.muted,
	},
	list: { display: "flex", flexDirection: "column", gap: 8, paddingBlockEnd: 8 },
	// the inbox's: rows of the list the notices under them are, a hairline between
	rows: { gap: 0, minWidth: 0 },
})

const CHOICES = [
	{ id: "yes", label: "Approve", answered: "Approved", primary: true },
	{ id: "no", label: "Deny", answered: "Denied", dismiss: true },
] as const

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
	act_many: { does: "do several things at once", many: () => "do several things at once" },
	automation_step: { does: "run an automation's step", many: (n) => `run ${n} automation steps` },
}

const isHoldable = (command: string): command is Holdable =>
	HOLDABLE.some((each) => each === command)

/** One fact a card gives to decide by: "Project: Launch". */
interface Fact {
	readonly label: string
	readonly value: string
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
}

/**
 * A held command's lines, as the board writes them on its card (Approvals.ts `shownOf`, and the
 * door's own for a coding session): `name: value` fields, then after an empty line, words given
 * whole (a prompt). A value that ran over several lines keeps its first.
 */
const linesOf = (shown: string) => {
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

/** How long a prompt's first line is quoted in a title before it is cut. */
export const ASKED_QUOTE = 140

/**
 * What a session is asked, quoted in the title: its first line, as written, in curly quotes, cut
 * with an ellipsis. Quoted, it reads as what the bot will tell the session, never as an instruction
 * to the person reading the card. Empty when nothing was asked.
 */
export const askedQuote = (text: string) => {
	const line = (text.split("\n").find((each) => each.trim() !== "") ?? "").trim()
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
 * What a held command acts on, by name. Undefined when its lines give the name twice: a text of
 * several lines may hold one that reads like a field, and a title never picks between them.
 */
const nameIn = (command: Holdable, lines: ReadonlyArray<string>) => {
	const field = NAMED_BY[command]
	const found = field === undefined ? [] : lines.filter((line) => line.startsWith(`${field}: `))
	return found.length === 1 ? found[0]?.slice(`${field}: `.length) : undefined
}

const isCommand = (line: string) => COMMANDS.some((each) => each === line)

/** A held batch's commands in order, each with its lines: a command's own name heads each block. */
const batchOf = (shown: string) => {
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

const facts = (
	...pairs: ReadonlyArray<readonly [string, string | undefined]>
): ReadonlyArray<Fact> =>
	pairs.flatMap(([label, value]) => (value === undefined || value === "" ? [] : [{ label, value }]))

const decodePriority = Schema.decodeUnknownOption(Priority)
const priorityOf = (value: string | undefined) =>
	Option.getOrUndefined(Option.map(decodePriority(value), (priority) => priorityLabel[priority]))

/** The repository a session on the agent service works on, from the card's line that says it may push there. */
const repositoryOf = (head: ReadonlyArray<string>) =>
	head.flatMap((line) => /^It works on a copy of (\S+?),/u.exec(line)?.[1] ?? []).at(0)

/**
 * What a held command is, as a title that begins with what is asked and the facts a person needs to
 * decide, read from the card the board wrote. The inbox's row and the card, at any width, both read
 * it here.
 */
export const saidOf = (approval: HeldCommand): Said => {
	const { head, fields, said } = linesOf(approval.shown)
	const plain = (
		does: string,
		more: ReadonlyArray<Fact> = [],
		warnings: ReadonlyArray<string> = [],
	): Said => ({
		title: `${does.charAt(0).toUpperCase()}${does.slice(1)}`,
		facts: more,
		warnings,
	})
	const command = approval.command
	if (!isHoldable(command)) {
		// from a board newer than this page: its words aren't known here, its details are
		return plain("do something that waits for your answer: see Details")
	}
	const name = nameIn(command, approval.shown.split("\n"))
	const one = `${HELD_WORDS[command].does}${name === undefined ? "" : `: ${name}`}`
	switch (command) {
		case "IssueFile":
			return plain(
				one,
				facts(["Project", fields.get("project")], ["Priority", priorityOf(fields.get("priority"))]),
			)
		case "IssueArchive":
		case "ProjectCreate":
		case "ProjectArchive":
			return plain(one)
		case "UndoSession": {
			const count = /^Undo (\d+) /u.exec(head[0] ?? "")?.[1]
			return plain(
				count === undefined ? HELD_WORDS.UndoSession.does : `undo its ${count} changes from today`,
			)
		}
		case "CodeStart": {
			const asked = askedQuote(said)
			const machine = fields.get("Machine")
			const project = facts(["Project", fields.get("Project")], ["Issue", fields.get("Issue")])
			if (machine !== undefined) {
				return plain(`${HELD_WORDS.CodeStart.does}${asked}`, [
					...facts(["Machine", machine]),
					...project,
					...facts(["Tool", fields.get("Tool")]),
				])
			}
			const model = fields.get("Model")
			return plain(
				`${HELD_WORDS.CodeStart.does}${asked}`,
				[
					...project,
					...facts(
						["Repository", repositoryOf(head)],
						// the service's own first model is no fact to decide by; one named is
						["Model", model === undefined || model.endsWith("'s first") ? undefined : model],
						["Spends", "Model time on this workspace's key"],
					),
				],
				// secrets handed to it are worth a look before the yes
				head.filter((line) => line.startsWith("It gets the secrets")),
			)
		}
		case "CodeSay": {
			const asked = askedQuote(said)
			return plain(`${HELD_WORDS.CodeSay.does}${asked}`, facts(["Session", fields.get("Session")]))
		}
		case "act_many":
			return plain(batchWords(approval.shown))
		case "automation_step":
			return plain(
				`${HELD_WORDS.automation_step.does}: ${head[0] ?? ""}`,
				facts(["Step", fields.get("step")]),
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

/** Who asks: "Ada via Claude", or "Ada via a bot" when the app gave no name. */
export const askerOf = (approval: HeldCommand, actors: ReadonlyArray<Actor>) =>
	`${nameOf(actors, approval.for)} via ${approval.client ?? "a bot"}`

/** What a settled approval tells the person who answered. */
const settledText = (approval: HeldCommand) =>
	approval.state === "used"
		? (approval.result ?? "Done.")
		: approval.state === "failed"
			? `It didn't run: ${approval.result ?? "the board refused it."}`
			: approval.state === "withdrawn"
				? "Withdrawn: the bot was disconnected."
				: approval.state === "expired"
					? "It expired before anyone answered: nothing ran."
					: "Denied: nothing ran."

/**
 * What a bot is told in its chat once its person answered there: what they said, and what came
 * of it, so it goes on from there or goes another way.
 */
export const answerWords = (approval: HeldCommand, yes: boolean, settled: string) =>
	yes
		? `I approved ${approval.command}. ${settled} Carry on from there.`
		: `I said no to ${approval.command}: nothing ran. Go another way, or ask me what I'd rather.`

const ApprovalCardsMessage = UiSchema.TaggedEnum({
	Picked: { id: Schema.String, yes: Schema.Boolean },
	Answered: {
		id: Schema.String,
		text: Schema.String,
		failed: Schema.Boolean,
		/** what the bot is told in its chat, when the cards are a chat's */
		tell: Schema.NullOr(Schema.String),
	},
	Refreshed: {},
})

export const ApprovalCardsEvents = UiSchema.TaggedEnum({
	/** A chat's card was answered: what its bot should be told, for the chat to say to it. */
	Answered: { tell: Schema.String },
	/** One card alone (`only`) was answered: what came of it, for the page that holds it to say. */
	Settled: { said: Schema.String },
})

/**
 * Commands a bot sent that wait for a person's yes, oldest first: a chat's, or the one open beside
 * the inbox. The card shows why it was held and the command word for
 * word, as it will run; any member may approve or deny it.
 */
/** A start runs a person's own coding tool on their machine: only they answer it. */
export const theirsAlone = (approval: HeldCommand) => approval.command === "CodeStart"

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
	}),
	model: Schema.Struct({ outcome: Schema.NullOr(Outcome) }),
	message: ApprovalCardsMessage,
	events: ApprovalCardsEvents,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ outcome: null }),
	update: ($, message) => {
		const refresh = RefreshAll.make({}).pipe(Command.as(ApprovalCardsMessage.Refreshed()))
		return ApprovalCardsMessage.match(message, {
			Picked: ({ id, yes }) => {
				const asked = Option.getOrElse(
					AsyncResult.value($.queries.approvals),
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
									tell:
										chat === undefined || asked === undefined
											? null
											: answerWords(asked, yes, settledText(settled)),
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
			Answered: ({ id, text, failed, tell }) => {
				const answered = $.evolve({ outcome: failed ? refused(id, text) : accepted(id) }).send(
					ToastProvider,
					showToast({
						id: `approval:${id}`,
						title: text,
						variant: failed ? "danger" : "success",
					}),
				)
				// a yes can file, change or archive records: every screen reads again; in a chat its
				// bot hears the answer too, said in the chat
				return tell === null
					? ($.props.only === undefined
							? answered
							: answered.emit(ApprovalCardsEvents.Settled({ said: text }))
						).run(refresh)
					: answered.emit(ApprovalCardsEvents.Answered({ tell })).run(refresh)
			},
			Refreshed: () => $.model,
		})
	},
	view: (h, model) => {
		const open = Option.getOrElse(
			AsyncResult.value(h.queries.approvals),
			(): ReadonlyArray<HeldCommand> => [],
		).filter((approval) => approval.state === "asked")
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const chat = h.props.chat
		// a chat's: its bot's, for the person signed in, who answers them here
		const { only: alone } = h.props
		const shown =
			alone !== undefined
				? open.filter((approval) => approval.id === alone)
				: chat === undefined
					? open
					: open.filter((approval) => approval.bot === chat.bot && approval.for === me)
		return shown.length === 0
			? h.props.whenNone === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs(sx(styles.none)).children(h.props.whenNone)
			: h.section
					.attrs({
						"aria-label": chat === undefined ? "Waiting for approval" : "Waiting for your approval",
						...sx(styles.list, chat === undefined && alone === undefined && styles.rows),
					})
					.children(
						...shown.map((approval) =>
							Approval(h, {
								key: `approval:${approval.id}`,
								props: {
									id: approval.id,
									title: saidOf(approval).title,
									fields: [
										// who asked the bot for it, read from their message as this card is read
										...(approval.asked === undefined
											? []
											: [
													{
														label: "Asked by",
														value: approval.asked.words,
														...(approval.asked.path === null ? {} : { href: approval.asked.path }),
													},
												]),
										...saidOf(approval).facts,
									],
									warnings: saidOf(approval).warnings,
									// why it waits and what will run, word for word, for whoever checks it
									details: `${approval.why}\n\n${detailsOf(approval)}`,
									digest: approval.id,
									actor: { id: approval.bot, name: askerOf(approval, actors), kind: "agent" },
									choices: CHOICES,
									can: !theirsAlone(approval) || approval.for === me ? ["answer"] : [],
									whoMayAnswer:
										chat !== undefined
											? "You: it waits in your chat"
											: theirsAlone(approval)
												? `Only ${nameOf(actors, approval.for)}: it runs on their machine`
												: "Any member",
									state: { _tag: "Pending" },
									listed: true,
									// several together, rows of one list; in a chat, or open alone beside the inbox, a card
									look: chat === undefined && alone === undefined ? "row" : "card",
									...(alone === undefined ? {} : { inFull: true }),
									outcome: model.outcome,
								},
								onEmit: only({
									RequestedPick: ({ choice }) =>
										ApprovalCardsMessage.Picked({ id: approval.id, yes: choice === "yes" }),
								}),
							}),
						),
					)
	},
})
