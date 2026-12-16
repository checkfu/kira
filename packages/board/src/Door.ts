import { CODE_STARTS } from "./CodeStarts.ts"
import { admitCommand } from "./Gate.ts"
import { batchRan } from "./ApprovalGroups.ts"
import { STEP_HELD } from "./Automations.ts"
import { Result, Schema } from "effect"
import { botsIn } from "./BotMentions.ts"
import { MANY_HELD, personsOwn, shownOf } from "./Approvals.ts"
import type { Approval, Asked } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import type { BotTask } from "./BotTasks.ts"
import { digestOf } from "./Docs.ts"
import type { Note } from "./BotNotes.ts"
import { emailOf, personOnly } from "./People.ts"
import { NO_HOST, pushesTo, secretsFrom, SENT_TO_HOST } from "./CodeSessions.ts"
import { vaultsOf } from "./Projects.ts"
import { isRefused, RefusalTag, REFUSALS, refusal } from "./Refused.ts"
import { namedIssue, OPEN } from "./Issues.ts"
import type { Status } from "./Issues.ts"
import type { Actor } from "./Values.ts"
import type {
	ActAnswer,
	ActLine,
	ChangeLine,
	Command,
	DoorRefused,
	DoorCall,
	Done,
	HostReading,
	PictureAsked,
	RowsWanted,
	TemplateHit,
	WhereItIs,
} from "./DoorSchemas.ts"
import {
	ABOUT_KEY,
	ABOUT_MENTIONS,
	Acts,
	COMMANDS,
	MANY,
	NEXT_STEP,
	PERSONS_ONLY,
	decode,
	mentionsWaiting,
	saidOf,
} from "./DoorSchemas.ts"

import type { DesignAsked } from "./DesignReads.ts"
import { makeDoorFinders } from "./DoorFinders.ts"
import { makeDoorRun } from "./DoorRun.ts"
import { makeDoorTables } from "./DoorTables.ts"
import { makeDoorRead, projectSummaryOf } from "./DoorRead.ts"
import { dayOf as utcDayOf, personFor } from "./Values.ts"
export * from "./DoorSchemas.ts"

/** How many docs a search lists. */
const DOCS_FOUND = 20
/** The most channels one search answers, as many as the projects it answers. */
const CHANNELS_FOUND = 50
/** The most templates one search lists: a workspace keeps no more. */
const TEMPLATES_FOUND = 30

/** The answer to a key that ran before: nothing new runs. */
const again = (where: WhereItIs): Done =>
	where.issue === undefined &&
	where.project === undefined &&
	where.doc === undefined &&
	where.table === undefined
		? { done: "This key ran before, so nothing new ran. What it changed has since been erased." }
		: { done: "This key ran before, so nothing new ran. This is how it is now.", ...where }

/** What a held batch is called on its card. */
/** One command of a batch, as it is sent and as it is held. */
interface OneOfMany {
	readonly command: Command
	readonly input: unknown
	readonly key?: string | undefined
}
const HeldOne = Schema.Struct({
	command: Schema.Literals(COMMANDS),
	input: Schema.Unknown,
	key: Schema.optional(Schema.String),
})

/** How many issues and projects an agent makes or archives in a day before the next waits for a yes. */
/** Whether an answer carries anything flagged as from outside: `outside: true`, or the fields that are. */
const carriesOutside = (value: unknown): boolean => {
	if (Array.isArray(value)) {
		return value.some(carriesOutside)
	}
	if (typeof value !== "object" || value === null) {
		return false
	}
	return Object.entries(value).some(([name, inner]) =>
		name === "outside"
			? inner === true || (Array.isArray(inner) && inner.length > 0)
			: carriesOutside(inner),
	)
}

const ALLOWANCE = 20
/** What a yes is told when what it held can no longer be read by this version of Kira. */
export const HELD_UNREADABLE =
	"This can't be run any more: Kira has changed since it was asked. Ask for it again."
const readHeldMany = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(HeldOne)))
const readDesignOf = Schema.decodeUnknownOption(Schema.Struct({ design: Schema.String }))
const readCommand = Schema.decodeUnknownOption(Schema.Literals(COMMANDS))
const readHeldInput = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/** The commands that make or archive an issue or a project: the ones that can be held. */
const MAKES_OR_ARCHIVES: ReadonlySet<Command> = new Set([
	"IssueFile",
	"IssueArchive",
	"ProjectCreate",
	"ProjectArchive",
])

/** `hosted`: whether this workspace has an agents' host for a session to run on. */
/**
 * A bot's memory as whoami gives it: the doc it was, whose id an agent that writes it still sends,
 * and the note memory.md for its text and base (what a write is checked against).
 */
const memoryLine = (doc: string, memory: Note | null) => ({
	id: doc,
	base: memory?.base ?? digestOf(""),
	text: memory?.text ?? "",
})

/** A bot's task as whoami gives it: enough to change or remove it. */
const taskLine = (task: BotTask) => ({
	id: task.id,
	prompt: task.prompt,
	cron: task.cron,
	timezone: task.timezone,
	paused: task.paused,
	next: task.nextAt === null ? null : new Date(task.nextAt).toISOString(),
})

/** Why someone else is refused answering a question only its person may answer, by its command. */
const notYoursWords = (command: string, whose: string): string =>
	command === "CodeSay"
		? `Only ${whose} can answer this: it speaks in their coding session.`
		: command === "InstructionsSet"
			? `Only ${whose} can answer this: it changes what their bot does.`
			: command === "CodeStart"
				? `Only ${whose} can answer this: it starts a coding session for them.`
				: `This automation runs as ${whose}: only ${whose} can answer for its run. Duplicate it to make your own.`

export const makeDoor = (board: Board, hosted = false) => {
	const finders = makeDoorFinders(board, hosted)
	const {
		keyOf,

		findIssue,
		findProject,
		channelsFor,

		machineFor,
		onHost,
		personNamed,
		botNamed,
		runsAsOf,

		findDoc,
	} = finders
	const tables = makeDoorTables(board, finders)
	/**
	 * The live templates whose names hold the words, or every one with no words, each as a new issue
	 * starts from it: labels and project by name. Words an untrusted agent wrote are marked outside.
	 */
	const templatesFound = (words: string): ReadonlyArray<TemplateHit> =>
		board.issueTemplates
			.of()
			.filter((template) => template.name.toLowerCase().includes(words.toLowerCase()))
			.slice(0, TEMPLATES_FOUND)
			.map(
				({
					id,
					name,
					title,
					description,
					status,
					priority,
					estimate,
					labels,
					assignee,
					project,
				}) => {
					const outside = board.outside("template", id)
					return {
						id,
						name,
						...(title === undefined ? {} : { title }),
						...(description === undefined ? {} : { description }),
						...(status === undefined ? {} : { status }),
						...(priority === undefined ? {} : { priority }),
						...(estimate === undefined ? {} : { estimate }),
						labels: (labels ?? []).flatMap((label) => board.labels.get(label)?.name ?? []),
						...(assignee === undefined ? {} : { assignee }),
						...(project === undefined
							? {}
							: {
									project: project === null ? null : (board.projects.get(project)?.title ?? null),
								}),
						...(outside.length === 0 ? {} : { outside }),
					}
				},
			)
	const { run } = makeDoorRun(board, finders, tables)
	const {
		summaryOf,
		messagesWith,
		shownOutside,
		changeLine,
		activityOf,
		projectById,
		docSummaryOf,
		blocksOfDoc,
		askedOf,
		read,
	} = makeDoorRead(board, finders, tables)
	/**
	 * Where a held command's yes is given, said to whoever asked. A bot that lives in Kira has its
	 * person's chat, where the card shows under its answer; any other agent sends its person to the
	 * inbox, and has only the link for it.
	 */
	const whereYes = (call: DoorCall, id: string, whose: "they" | "a person"): string =>
		board.hosted.get(call.actor.by) === undefined
			? `(approval ${id}, ${call.link("/inbox")}).${whose === "they" ? " Tell them." : ""}`
			: `(approval ${id}). ${whose === "they" ? "They answer" : "Your person answers"} it in this chat, under your answer, or in their inbox: tell them in a line, with no ids or links.`
	/**
	 * Outside before handover: an answer that carries anything from outside the
	 * team marks the agent's session before it is given, so what the agent writes
	 * after reading it is stamped outside too. An untrusted agent is outside already.
	 */
	const handing = <A>(call: DoorCall, why: string, answer: A, carries?: () => boolean): A => {
		if (
			call.actor.kind === "agent" &&
			call.actor.outside !== true &&
			(carries === undefined ? carriesOutside(answer) : carries())
		) {
			board.bots.mark(call.actor.by, call.actor.at, why)
		}
		return answer
	}
	/** The answer to activity: the lines, the newest position, and whether more wait. */
	const answerOf = (
		lines: ReadonlyArray<ChangeLine>,
		more: boolean,
		after: number | undefined,
	) => ({
		lines,
		position: lines.at(-1)?.change ?? after ?? board.changesSince(undefined, 1, "")[0]?.seq ?? 0,
		more,
	})
	/**
	 * Too big waits: once an agent has made or archived 20 issues and projects
	 * in a day, the next such command is held for a person's yes. Each yes
	 * that ran allows 20 more. A person's own command is never held.
	 */
	const hold = (command: Command, input: unknown, call: DoorCall, key: string): void => {
		const { actor } = call
		if (actor.kind !== "agent" || actor.for === null) {
			return
		}
		const day = utcDayOf(actor.at)
		if (command === "UndoSession") {
			// an agent's big undo waits, as its big making does
			const start = Date.parse(`${day}T00:00:00.000Z`)
			const standing = board.standingBy(actor.by, start, start + 86_400_000).length
			if (standing <= ALLOWANCE) {
				return
			}
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${board.botName(actor.by) ?? "This agent"} asks to undo ${standing} of its changes today. More than ${ALLOWANCE} at once waits for a person's approval.`,
					held: { command, input: JSON.stringify(input), key },
					shown: `Undo ${standing} changes it made today`,
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for a person's approval: undoing ${standing} changes at once (approval ${approval.id}).`,
			)
		}
		if (command === "Propose") {
			// a note for the bot's own memory, from a teammate's conversation: the teammate says yes first,
			// to the whole text, always: what is theirs never reaches the bot's person without their press
			const given = decode(Acts.Propose.input, input)
			if (!board.hosted.teammate(actor.by, actor.for)) {
				throw refusal(
					"BadInput",
					"A proposal is from a teammate's conversation. In your own person's, keep the note with Remember.",
				)
			}
			const name = board.botName(actor.by) ?? "This bot"
			const owner = board.bots.get(actor.by)?.owner
			const readers =
				board.people.list().find((each) => each.email === owner)?.name || owner || "its person"
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to propose this note for its own memory, from what you told it. ${readers}, whose bot it is, reads it before it is kept, and sees that it came from you. Only you can answer.`,
					held: { command, input: JSON.stringify(given), key },
					shown: [`Path: ${given.path}`, `Read by: ${readers}`, "", given.text].join("\n"),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for your teammate's yes in Kira: it proposes a note ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "Handoff") {
			// work for another of its person's bots: it waits for their yes unless both bots are trusted
			// and nothing it read today came from outside; refused at once when it may not be made at all
			const given = decode(Acts.Handoff.input, input)
			// in a group it is a suggestion, which only the person's yes in the group sends (BotGroups):
			// asking them here as well would be a second yes for one thing
			if (given.group !== undefined) {
				return
			}
			const { to } = board.handoffs.plan(actor.by, actor.for, given.bot, actor.at)
			if (
				board.bots.get(actor.by)?.trusted === true &&
				board.bots.get(to.id)?.trusted === true &&
				actor.untrusted !== true &&
				actor.outside !== true
			) {
				return
			}
			const name = board.botName(actor.by) ?? "This bot"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to hand this work to ${to.name}, another of ${whose}'s bots. Only ${whose} can answer.`,
					// what is held is what is handed on, whole
					held: { command, input: JSON.stringify({ ...given, bot: to.id }), key },
					shown: [`To: ${to.name}`, "", given.what].join("\n"),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in Kira: it hands work to ${to.name} ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "CodeStart") {
			// It runs for its person, on the workspace's model keys or as their own tool on their
			// machine, so it waits for that person unless they said this agent need not ask; and
			// always when its words may be from outside, or it has started many today.
			const given = decode(Acts.CodeStart.input, input)
			// on the host there is no machine; what is said of where it runs follows from that
			const tool = onHost(given)
			const machine = tool === null ? undefined : machineFor(actor.for, given.machine)
			const issue = given.issue === undefined ? undefined : findIssue(given.issue)
			// the project named, or the one its issue is in
			const project =
				given.project !== undefined
					? findProject(given.project)
					: issue === undefined || issue.project === null
						? undefined
						: board.projects.get(issue.project)
			// what the session would be told of its issue may carry words from outside: then a person says yes
			const issueOutside =
				issue !== undefined && board.code.issueBrief(issue.id, actor.for)?.outside === true
			if (given.askedIn !== undefined) {
				// the board's own check, not the agent's word: a standing message that names this agent
				const asking = board.messages.get(given.askedIn)
				if (asking === undefined || asking.archived || !botsIn(asking.body).includes(actor.by)) {
					throw refusal(
						"BadInput",
						"askedIn must be a message that stands and names you. get with mentions: true gives their ids; leave it out otherwise.",
					)
				}
			}
			const started = board.sessions.codeStarted(actor.by, day)
			if (
				board.bots.get(actor.by)?.mayStartCode === true &&
				// asked of the agent's own row too: this guard does not lean on how it was admitted
				board.bots.get(actor.by)?.trusted === true &&
				actor.untrusted !== true &&
				actor.outside !== true &&
				!issueOutside &&
				started < CODE_STARTS
			) {
				return
			}
			const name = board.botName(actor.by) ?? "This agent"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			// what is held is what runs: the machine by its id, the prompt whole
			const held = machine === undefined ? given : { ...given, machine: machine.id }
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why:
						machine === undefined
							? `${name} asks to start a coding session for ${whose} on the agent service, on the workspace's model keys. Only ${whose} can answer.`
							: `${name} asks to start a coding session on ${whose}'s machine ${machine.name}, with the coding tool signed in there. Only ${whose} can answer.`,
					held: { command, input: JSON.stringify(held), key },
					// who asked is read from this message as the card is read (cards), never stored as words
					...(given.askedIn === undefined ? {} : { askedIn: given.askedIn }),
					shown: [
						...(machine === undefined
							? [
									"Runs on: the agent service",
									`Model: ${given.model ?? "the agent service's first"}`,
									// what a yes sends out of Kira, said where the yes is given
									SENT_TO_HOST,
									// a project with a repository: a yes lets the session push a branch there
									...(project === undefined || project.repo === null
										? []
										: [pushesTo(project.repo)]),
									// a project with vaults: a yes gives the session their secrets
									...(project === undefined || project.vaults === null
										? []
										: [secretsFrom(vaultsOf(project.vaults).length, project.repo)]),
								]
							: [`Machine: ${machine.name}`, `Tool: ${tool ?? ""}`, `Folder: the machine's own`]),
						...(project === undefined ? [] : [`Project: ${project.title}`]),
						...(issue === undefined
							? []
							: [
									`Issue: ${keyOf(issue.number)} ${issue.title}${issueOutside ? " (its words include some from outside)" : ""}`,
								]),
						"",
						given.prompt,
					].join("\n"),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				machine === undefined
					? `This waits for ${whose}'s yes in Kira: it starts a coding session on Kira's host for them ${whereYes(call, approval.id, "they")}`
					: `This waits for ${whose}'s yes in Kira: it starts a coding tool on their machine ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "CodeSay") {
			// it speaks for the person in their session: it waits for them, as a start does
			const given = decode(Acts.CodeSay.input, input)
			if (!hosted) {
				throw refusal("Unavailable", NO_HOST)
			}
			const session = board.code.get(given.code)
			if (session === undefined) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			board.code.sayable(session.id, actor)
			if (
				board.bots.get(actor.by)?.mayStartCode === true &&
				board.bots.get(actor.by)?.trusted === true &&
				actor.untrusted !== true &&
				actor.outside !== true &&
				board.sessions.codeStarted(actor.by, day) < CODE_STARTS
			) {
				return
			}
			const name = board.botName(actor.by) ?? "This agent"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to say this to ${whose}'s coding session on the agent service. Only ${whose} can answer.`,
					// what is held is what is sent, whole; a yes or a no erases it
					held: { command, input: JSON.stringify(given), key },
					shown: [`Session: ${session.title}`, SENT_TO_HOST, "", given.text].join("\n"),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in Kira: it speaks in their coding session ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "InstructionsSet") {
			// what it should do is its person's to say: a bot they trust writes it itself, any other asks
			const given = decode(Acts.InstructionsSet.input, input)
			if (
				board.bots.get(actor.by)?.trusted === true &&
				actor.untrusted !== true &&
				actor.outside !== true
			) {
				return
			}
			const name = board.botName(actor.by) ?? "This bot"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to change what it should do. Only ${whose} can answer.`,
					// what is held is what is written, whole
					held: { command, input: JSON.stringify(given), key },
					shown: ["", given.text].join("\n"),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in Kira: it changes what you should do ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (!MAKES_OR_ARCHIVES.has(command)) {
			return
		}
		const allowed = ALLOWANCE * (1 + board.approvals.used(actor.by, day))
		if (board.sessions.madeOrArchived(actor.by, day) < allowed) {
			return
		}
		// decoded first, so what waits is a command that could run
		decode(Acts[command].input, input)
		const approval = board.approvals.ask(
			{
				id: call.newId("approval"),
				bot: actor.by,
				for: actor.for,
				day,
				why: `${board.botName(actor.by) ?? "This agent"} has made or archived ${allowed} issues and projects today. More than that waits for a yes.`,
				held: { command, input: JSON.stringify(input), key },
				shown: shownOf(command, input),
			},
			actor.at,
		)
		throw refusal(
			"NeedsApproval",
			`This waits for a person's approval: you have made or archived ${allowed} issues and projects today ${whereYes(call, approval.id, "a person")}`,
		)
	}
	/**
	 * The same for a batch: if its makes and archives would pass the day's
	 * allowance, the whole call waits as one question, so a person answers
	 * once for all of it.
	 */
	const holdMany = (commands: ReadonlyArray<OneOfMany>, call: DoorCall): void => {
		const { actor } = call
		if (actor.kind !== "agent" || actor.for === null) {
			return
		}
		const more = commands.filter(
			(one) =>
				MAKES_OR_ARCHIVES.has(one.command) &&
				(one.key === undefined || board.ran(`${actor.by}:${one.key}`) === undefined),
		).length
		const day = utcDayOf(actor.at)
		const allowed = ALLOWANCE * (1 + board.approvals.used(actor.by, day))
		const made = board.sessions.madeOrArchived(actor.by, day)
		if (more === 0 || made + more <= allowed) {
			return
		}
		// a held batch's yes is anyone's; what only one person may say yes to goes on its own
		if (
			commands.some(
				(one) =>
					one.command === "CodeStart" ||
					one.command === "CodeSay" ||
					one.command === "InstructionsSet",
			)
		) {
			throw refusal(
				"BadInput",
				"This batch would wait for a yes, and CodeStart, CodeSay and InstructionsSet wait for their own person's: send them on their own with act.",
			)
		}
		const approval = board.approvals.ask(
			{
				id: call.newId("approval"),
				bot: actor.by,
				for: actor.for,
				day,
				why: `${board.botName(actor.by) ?? "This agent"} has made or archived ${made} issues and projects today, and this would make or archive ${more} more. More than ${allowed} in a day waits for a yes.`,
				held: { command: MANY_HELD, input: JSON.stringify(commands), key: "" },
				shown: commands.map((one) => shownOf(one.command, one.input)).join("\n\n"),
			},
			actor.at,
		)
		throw refusal(
			"NeedsApproval",
			`These wait for a person's approval, all together: they would take you past ${allowed} issues and projects made or archived today ${whereYes(call, approval.id, "a person")}`,
		)
	}
	/** Runs a held batch after its yes: each command on its own, as act_many does. Answers how many ran, and why the rest did not. */
	const runHeldMany = (
		id: string,
		commands: ReadonlyArray<typeof HeldOne.Type>,
		call: DoorCall,
	): string => {
		let ran = 0
		const refused: Array<string> = []
		commands.forEach((one, index) => {
			const key = `${call.actor.by}:${one.key ?? `${id}_${index}`}`
			if (board.ran(key) !== undefined) {
				ran += 1
				return
			}
			try {
				run(one.command, one.input, { ...call, newId: (type) => `${type}_for_${id}_${index}` }, key)
				ran += 1
			} catch (error) {
				if (!isRefused(error)) {
					throw error
				}
				board.refusals.note(one.command, error.tag, call.actor)
				refused.push(error.message)
			}
		})
		return batchRan(ran, refused)
	}
	/** Runs a command; a refusal leaves its line in the gate log, then goes on to the caller. */
	const noting = <A>(command: Command, call: DoorCall, work: () => A): A => {
		try {
			return work()
		} catch (error) {
			if (isRefused(error)) {
				board.refusals.note(command, error.tag, call.actor)
			}
			throw error
		}
	}
	/** How many messages name the agent calling and wait for it. A person has an inbox, not these. */
	/** What a bot keeps for its person, or null where it keeps none: not its person's, not its own. */
	const keptFor = (call: DoorCall) => {
		const owner = board.bots.get(call.actor.by)?.owner
		if (
			owner === undefined ||
			(call.actor.for !== null && emailOf(call.actor.for) !== emailOf(owner))
		) {
			return null
		}
		// the doc a connected agent knew its memory by is still made, for the id it writes
		const doc = board.docs.remember(
			call.actor.by,
			board.bots.get(call.actor.by)?.client ?? "Bot",
			call.actor.at,
		)
		return { doc, ...board.botNotes.forBot(call.actor) }
	}
	const mentionsOf = (call: DoorCall): number =>
		call.actor.kind === "agent" ? board.botMentions.count(call.actor) : 0
	/** Who asked in a message, for a screen: the app's own paths. Null with no message, or once it is purged. */
	const askedIn = (message: string | null): Asked | null => {
		const asked = message === null ? undefined : askedOf(message, { link: (path) => path })
		return asked === undefined ? null : { words: asked.words, path: asked.place?.url ?? null }
	}
	const door = {
		/**
		 * The design a command would bring files into, for the server to read what it names first:
		 * none when the command would be refused here, has run before under this key, or is of no
		 * design. Asked before anything is read, so a caller who may not draw reads nothing.
		 */
		brings: (
			asked: {
				readonly command: string
				readonly input: unknown
				readonly key?: string | undefined
			},
			call: DoorCall,
		): string | undefined => {
			if (asked.command !== "DesignDraw" && asked.command !== "DesignSetFont") {
				return undefined
			}
			if (asked.key !== undefined && board.ran(`${call.actor.by}:${asked.key}`) !== undefined) {
				return undefined
			}
			const allowed = answering(() => {
				admitCommand(
					asked.command === "DesignDraw" ? "DesignDraw" : "DesignSetFont",
					call.actor,
					asked.input,
					(bot) => board.bots.get(bot)?.mayWrite,
				)
				const input = readDesignOf(asked.input)
				const doc = input._tag === "None" ? undefined : findDoc(input.value.design)
				return doc?.kind === "design" && !doc.archived ? doc.id : undefined
			})
			return Result.isSuccess(allowed) ? allowed.success : undefined
		},
		/**
		 * Approvals as a person's cards: one an agent asked for because a
		 * message named it says who asked and where, as that message stands
		 * now, so a yes is given knowing if it was since retracted.
		 */
		cards: (approvals: ReadonlyArray<Approval>): ReadonlyArray<Approval> =>
			approvals.map((approval) => {
				const asked = askedIn(approval.askedIn)
				return asked === null ? approval : { ...approval, asked }
			}),

		/**
		 * The questions waiting, as a reader's inbox holds them, as cards. One only its person can
		 * answer (`answer`: a run's step, a coding session's start or word) is in their inbox and an
		 * agent's acting for them; every other question is every member's.
		 */
		inbox: (actor: Actor): ReadonlyArray<Approval> =>
			door.cards(board.approvals.open(actor.at).filter((approval) => personsOwn(approval, actor))),

		/** Who asked for a coding session in a message, as its page says it; null if nobody did. */
		asked: askedIn,

		/** What waits for a yes in the caller's day session, and the answers given. */
		approvals: (call: DoorCall) =>
			board.approvals
				.ofSession(call.actor.by, utcDayOf(call.actor.at), call.actor.at)
				.map((approval) => ({
					id: approval.id,
					why: approval.why,
					// once settled, only the command's name is left of it
					shown: approval.shown,
					state: approval.state,
					askedAt: new Date(approval.askedAt).toISOString(),
					answeredBy: approval.answeredBy,
					result: approval.result,
				})),

		/**
		 * What changed after a position: on one issue or project, in the caller's
		 * own day session, or everywhere. Nothing is kept between calls.
		 */
		activity: (
			given: {
				readonly after?: number | undefined
				readonly issue?: string | undefined
				readonly project?: string | undefined
				readonly mine?: boolean | undefined
				readonly take?: number | undefined
			},
			call: DoorCall,
		) => {
			const take = Math.min(Math.max(given.take ?? 50, 1), 100)
			if (given.issue !== undefined || given.project !== undefined) {
				const [type, id, on] =
					given.issue === undefined
						? ["project" as const, findProject(given.project ?? "").id, given.project ?? ""]
						: ["issue" as const, findIssue(given.issue).id, given.issue]
				const outside = new Map(board.activity(type, id).map((line) => [line.seq, line.outside]))
				const all = activityOf(type, id).filter(
					(line) => given.after === undefined || line.change > given.after,
				)
				const lines = (given.after === undefined ? all.slice(-take) : all.slice(0, take)).map(
					(line): ChangeLine => ({ ...line, on, outside: outside.get(line.change) ?? false }),
				)
				return handing(
					call,
					on,
					answerOf(lines, all.length > lines.length && given.after !== undefined, given.after),
				)
			}
			const day = utcDayOf(call.actor.at)
			const from = Date.parse(`${day}T00:00:00Z`)
			const found = board.changesSince(
				given.after,
				take + 1,
				board.readerOf(call.actor),
				given.mine === true ? { by: call.actor.by, from, until: from + 86_400_000 } : undefined,
			)
			const shownLines = given.after === undefined ? found.slice(-take) : found.slice(0, take)
			return handing(
				call,
				"the workspace's activity",
				answerOf(
					shownLines.map(changeLine),
					given.after !== undefined && found.length > take,
					given.after,
				),
			)
		},

		whoami: (call: DoorCall) => {
			const person = personFor(call.actor)
			// a shared bot's notes are its person's: in a teammate's chat it brings none of them
			const kept = board.hosted.teammate(call.actor.by, person) ? null : keptFor(call)
			return {
				agent: call.actor.by,
				for: {
					email: person,
					name: board.people.list().find((each) => each.email === person)?.name ?? "",
				},
				session: `${call.actor.by}/${new Date(call.actor.at).toISOString().slice(0, 10)}`,
				door: "mcp",
				// its writes are stamped outside: its person doesn't trust it, or it read outside text today
				marked: call.actor.outside === true,
				// messages that name it and it has not read
				mentions: mentionsOf(call),
				// its own memory, whole: what it chose to keep from one session to the next. A shared
				// bot's is its person's: in a teammate's chat it brings none of it
				// its memory: the note memory.md, in the shape the doc it was had, so an agent that
				// writes that doc still works
				memory: kept === null ? null : memoryLine(kept.doc.id, kept.memory),
				// and its other notes, newest first: path, first line and size. Recall reads one whole
				notes: kept === null ? null : { all: kept.all, latest: kept.notes },
				// what an automation may run as for its person: AutomationSaveDraft's bot names one
				bots: runsAsOf(person),
				// a bot that lives in Kira: what it does on its own for its person, on a schedule
				...(board.hosted.get(call.actor.by) === undefined
					? {}
					: {
							tasks: board.tasks.of(call.actor.by, person).map(taskLine),
							// and what it starts on when someone says something
							watches: board.watches
								.of(call.actor.by, person)
								.map(({ id, prompt, phrase, kind, paused }) => ({
									id,
									prompt,
									phrase,
									kind,
									paused,
								})),
							// what it was told to do, whole: InstructionsSet writes the new words over these
							instructions: board.hosted.get(call.actor.by)?.instructions ?? "",
							// where its person's clock is, once Kira knows: the zone to set tasks in
							timezone: board.hosted.zoneOf(person),
						}),
			}
		},

		/**
		 * The sentence that tells an agent messages name it, or nothing. The one
		 * place that says it: the tools add it to the answers that have room.
		 */
		waiting: (call: DoorCall): string | undefined => mentionsWaiting(mentionsOf(call)),

		search: (
			given: {
				readonly text?: string | undefined
				readonly status?: Status | "open" | undefined
				readonly project?: string | undefined
				readonly assignee?: string | undefined
				readonly delegate?: string | undefined
				readonly archived?: boolean | undefined
				readonly limit?: number | undefined
				readonly after?: string | undefined
			},
			call: DoorCall,
		) => {
			const words = (given.text ?? "").trim()
			const filter = {
				...(given.status === undefined
					? {}
					: { statuses: given.status === "open" ? OPEN : [given.status] }),
				...(given.project === undefined
					? {}
					: { project: given.project === "none" ? null : findProject(given.project).id }),
				...(given.assignee === undefined
					? {}
					: { assignee: given.assignee === "none" ? null : personNamed(given.assignee, call) }),
				...(given.delegate === undefined
					? {}
					: { delegate: given.delegate === "none" ? null : botNamed(given.delegate, call) }),
				...(given.archived === true ? { archived: true } : {}),
			}
			// the issue a number or this workspace's key names leads the first page, read by itself: a
			// page of what holds the words may not reach it; it takes one of the page's places, and
			// later pages leave it out
			const named = namedIssue(board.issues, words, filter, board.settings.prefix())
			const take = given.limit ?? 50
			const page = board.issues.list(
				{ ...filter, ...(words === "" ? {} : { text: words }) },
				{
					take: named !== undefined && given.after === undefined && take > 1 ? take - 1 : take,
					...(given.after === undefined ? {} : { after: given.after }),
				},
			)
			const entries = [
				...(named === undefined || given.after !== undefined ? [] : [named]),
				...page.entries.filter((issue) => issue.id !== named?.id),
			]
			// Projects come with a first page that asks only for words: a filter by
			// status, project or assignee is a question about issues.
			const onlyWords =
				given.after === undefined &&
				given.status === undefined &&
				given.project === undefined &&
				given.assignee === undefined &&
				given.delegate === undefined
			const messages = onlyWords ? messagesWith(words, board.readerOf(call.actor)) : []
			const docs =
				onlyWords && words !== ""
					? board.docs.found(words, given.archived === true).slice(0, DOCS_FOUND)
					: []
			const answer = {
				issues: entries.map((issue) => summaryOf(issue, call)),
				more: page.cursor !== null,
				cursor: page.cursor,
				projects: onlyWords
					? board.projects
							.list(
								{
									...(words === "" ? {} : { text: words }),
									...(given.archived === true ? { archived: true } : {}),
								},
								{ take: 50 },
							)
							.entries.map((project) => projectSummaryOf(project, call))
					: [],
				// with the projects, and as they are: the channels the caller can name whose names
				// hold the words, or every one with no words
				channels: onlyWords
					? channelsFor(call)
							.flatMap((channel) =>
								channel.title.toLowerCase().includes(words.toLowerCase())
									? [
											{
												name: channel.title,
												topic: channel.description,
												url: call.link(`/chat/${channel.id}`),
											},
										]
									: [],
							)
							.slice(0, CHANNELS_FOUND)
					: [],
				messages,
				docs: docs.map((doc) => ({
					id: doc.id,
					title: doc.title,
					project: doc.project === null ? null : (board.projects.get(doc.project)?.title ?? null),
					url: call.link(`/${doc.kind}/${doc.id}`),
				})),
				tables: onlyWords ? tables.found(words, given.archived === true, call) : [],
				// the workspace's issue templates whose names hold the words, or all with none
				templates: onlyWords ? templatesFound(words) : [],
			}
			// a list shows titles and the found messages' words: only those can hand over outside text
			const outsideIssue = entries.find((issue) => shownOutside("issue", issue.id, "title"))
			const outsideMessage = messages.find((message) => shownOutside("message", message.id, "body"))
			const outsideDoc = docs.find((doc) => shownOutside("doc", doc.id, "title"))
			const outsideTable = answer.tables.find((table) => table.outside !== undefined)
			const outsideTemplate = answer.templates.find((template) => template.outside !== undefined)
			return handing(
				call,
				outsideIssue === undefined
					? (outsideMessage?.in ??
							outsideDoc?.title ??
							outsideTable?.title ??
							outsideTemplate?.name ??
							"a search")
					: keyOf(outsideIssue.number),
				answer,
				() =>
					outsideIssue !== undefined ||
					outsideMessage !== undefined ||
					outsideDoc !== undefined ||
					outsideTable !== undefined ||
					outsideTemplate !== undefined,
			)
		},

		get: (
			given: {
				readonly mentions?: boolean | undefined
				readonly reviews?: boolean | undefined
				readonly library?: boolean | undefined
				/** An issue's key; `issue` is the same word the commands use for it. */
				readonly issue?: string | undefined
				readonly key?: string | undefined
				readonly project?: string | undefined
				readonly channel?: string | undefined
				readonly doc?: string | undefined
				readonly table?: string | undefined
				readonly code?: string | undefined
				readonly automation?: string | undefined
				readonly error?: string | undefined
				readonly picture?: PictureAsked | undefined
				readonly read?: DesignAsked | undefined
			} & RowsWanted,
			call: DoorCall,
			/** For a hosted session: how the host said its turn stands, read by whoever holds the board. */
			host?: HostReading,
		) => {
			// the commands name an issue `issue`, and act's own `key` is the retry key: get takes the
			// commands' word, and still `key`, for the clients that send it
			const { issue: named, ...rest } = given
			const given_ = { ...rest, key: named ?? rest.key }
			const found = read(given_, call)
			return handing(
				call,
				(given_.mentions === true ? "messages that name it" : undefined) ??
					(given_.reviews === true ? "the pull requests waiting on a review" : undefined) ??
					(given_.library === true ? "the whiteboard library" : undefined) ??
					given_.key?.toUpperCase() ??
					given_.project ??
					given_.doc ??
					found.table?.title ??
					(given_.code === undefined ? undefined : `coding session ${given_.code}`) ??
					(given_.automation === undefined ? undefined : `automation ${given_.automation}`) ??
					(given_.error === undefined ? undefined : `error ${given_.error}`) ??
					(given_.channel === undefined ? "a record" : `# ${given_.channel.replace(/^#\s*/u, "")}`),
				found.code === undefined || host === undefined
					? found
					: {
							...found,
							code: {
								...found.code,
								turn: host.turn,
								said: host.said === null ? null : saidOf(host.said),
								read: new Date(host.at).toISOString(),
								...(host.changed === undefined
									? {}
									: {
											changed: host.changed.files,
											...(host.changed.more ? { changedMore: true as const } : {}),
										}),
								// its agent's words, and the paths it wrote to, may carry what it read anywhere:
								// reading them is reading outside text
								...(host.said === null && (host.changed?.files.length ?? 0) === 0
									? {}
									: { outside: true }),
							},
						},
			)
		},

		describe: () => ({
			mentions: ABOUT_MENTIONS,
			retryKey: ABOUT_KEY,
			commands: COMMANDS.map((name) => ({
				name,
				does: Acts[name].does,
				input: Schema.toJsonSchemaDocument(Acts[name].input).schema,
			})),
			// what `refused` can say, and what to do about it: the same words a refusal answers with
			refusals: RefusalTag.literals.map((tag) => {
				const next = NEXT_STEP.get(tag)
				return {
					refused: tag,
					reason: next === undefined ? REFUSALS[tag] : `${REFUSALS[tag]} ${next}`,
				}
			}),
		}),

		/** Runs one command. Sent again with the same key, it runs once and answers with how things are now. */
		/**
		 * A person's yes or no to a held command. On a yes the command runs
		 * once, as the agent that sent it and with the key it came with; what
		 * it held is erased either way. Any member may answer; an agent never.
		 */
		answer: (id: string, yes: boolean, actor: Actor): Approval => {
			personOnly("AnswerApproval", actor)
			const held = board.approvals.held(id, actor.at)
			const approval = board.approvals.get(id)
			if (approval === undefined) {
				throw refusal("NotFound")
			}
			if (!personsOwn(approval, actor)) {
				// it runs for that person, as them (a coding session's, or a run's that acts and spends as
				// them): the yes, and the no, are theirs
				const whose =
					board.people.list().find((each) => each.email === approval.for)?.name || approval.for
				throw refusal("NotYours", notYoursWords(approval.command, whose))
			}
			if (held.command === STEP_HELD) {
				// the answer goes to the waiting run; nothing runs here
				board.approvals.settle(
					id,
					yes ? "used" : "denied",
					actor.by,
					actor.at,
					yes ? "The run goes on." : null,
				)
			} else if (!yes) {
				board.approvals.settle(id, "denied", actor.by, actor.at, null)
			} else if (board.bots.get(approval.bot)?.connected !== true) {
				board.approvals.settle(
					id,
					"withdrawn",
					actor.by,
					actor.at,
					"The agent is no longer connected.",
				)
			} else {
				const call: DoorCall = {
					actor: {
						by: approval.bot,
						kind: "agent",
						for: approval.for,
						door: "mcp",
						at: actor.at,
						...(board.bots.get(approval.bot)?.trusted === true ? {} : { outside: true }),
					},
					link: (path) => path,
					newId: (type) => `${type}_for_${id}`,
				}
				try {
					// What was held is read as this version reads it. A command that was renamed or
					// taken away since, or words that no longer parse, is a refusal like any other:
					// the question settles as failed, where a throw left it open to every yes.
					const many = held.command === MANY_HELD ? readHeldMany(held.input) : undefined
					const command = readCommand(held.command)
					const input = readHeldInput(held.input)
					if (
						held.command === MANY_HELD
							? many?._tag !== "Some"
							: command._tag !== "Some" || input._tag !== "Some"
					) {
						throw refusal("BadInput", HELD_UNREADABLE)
					}
					const done =
						many?._tag === "Some"
							? runHeldMany(id, many.value, call)
							: command._tag === "Some" && input._tag === "Some"
								? run(command.value, input.value, call, held.key).done
								: null
					board.approvals.settle(id, "used", actor.by, actor.at, done)
				} catch (error) {
					if (!isRefused(error)) {
						throw error
					}
					board.approvals.settle(id, "failed", actor.by, actor.at, error.message)
				}
			}
			return board.approvals.get(id) ?? approval
		},

		act: (
			given: {
				readonly command: Command
				readonly input: unknown
				readonly key?: string | undefined
			},
			call: DoorCall,
		): ActAnswer => {
			// A key is the agent's own: two agents may pick the same one.
			const key = `${call.actor.by}:${given.key ?? call.newId("issue")}`
			const ran = board.ran(key)
			const result: Done =
				ran === undefined
					? noting(given.command, call, () => {
							// a shared bot in a teammate's chat acts for them, and never sets up what runs later
							// as its person's
							if (
								PERSONS_ONLY.has(given.command) &&
								board.hosted.teammate(call.actor.by, personFor(call.actor))
							) {
								throw refusal(
									"NotYours",
									`${board.botName(call.actor.by) ?? "This bot"} is shared with you by its person: only they set its tasks, watches and automations.`,
								)
							}
							// the gate (Gate.ts): checks 2, 3 and 6, then what waits for a person's yes
							admitCommand(
								given.command,
								call.actor,
								given.input,
								(bot) => board.bots.get(bot)?.mayWrite,
							)
							hold(given.command, given.input, call, key)
							return run(given.command, given.input, call, key)
						})
					: ran.type === "code_session"
						? {
								done: `This key ran before, so nothing new ran. The session: ${call.link(`/code/${ran.record}`)}`,
							}
						: again(whereItIs(ran.type, ran.record, key))
			if (result.table !== undefined) {
				const change = board.records.lineUnder(key)?.seq
				return {
					done: result.done,
					table: tables.summaryOf(result.table, call),
					...(result.rows === undefined ? {} : { rows: result.rows }),
					...(change === undefined ? {} : { change }),
				}
			}
			if (result.project !== undefined) {
				return { done: result.done, project: projectById(result.project, call) }
			}
			if (result.doc !== undefined) {
				const made = new Set(result.made ?? [])
				return {
					done: result.done,
					doc: docSummaryOf(findDoc(result.doc), call),
					...(result.drawn === undefined ? {} : { drawn: result.drawn }),
					...(result.copies === undefined ? {} : { copies: result.copies }),
					...(result.made === undefined
						? {}
						: { blocks: blocksOfDoc(result.doc, call.link).filter((block) => made.has(block.id)) }),
				}
			}
			return {
				done: result.done,
				...(result.issue === undefined
					? {}
					: { issue: summaryOf(findIssue(String(result.issue)), call) }),
			}
		},
	}
	/**
	 * The issue or project a record shows under, for an answer: a message's
	 * home, an update's project, a link's first issue end. What a retried key answers with;
	 * nothing once the record is erased.
	 */
	const whereItIs = (type: string, id: string, key = ""): WhereItIs => {
		switch (type) {
			case "issue": {
				const issue = board.issues.get(id)
				return issue === undefined ? {} : { issue: issue.number }
			}
			case "project":
				return board.projects.get(id) === undefined ? {} : { project: id }
			case "doc":
				return board.docs.get(id) === undefined ? {} : { doc: id }
			case "table":
				return board.tables.get(id) === undefined ? {} : { table: id }
			case "row": {
				// every row the command wrote: one, or all it added
				const row = board.tables.row(id)
				return row === undefined ? {} : { table: row.table, rows: board.records.rowsUnder(key) }
			}
			case "message": {
				const message = board.messages.get(id)
				return message === undefined ? {} : whereItIs(message.homeType, message.home)
			}
			case "update": {
				const project = board.projectOfUpdate(id)
				return project === undefined ? {} : { project }
			}
			case "link": {
				// its first issue end, else its project
				const link = board.links.get(id)
				if (link === undefined) {
					return {}
				}
				return link.sourceType === "issue" || link.targetType !== "issue"
					? whereItIs(link.sourceType, link.source)
					: whereItIs(link.targetType, link.target)
			}
			default:
				return {}
		}
	}
	/**
	 * An act's answer with its receipt, for a bot on the agent service: the lines it wrote, all of
	 * them and no others, since a command runs from start to end with nothing between. One that
	 * wrote nothing has none.
	 */
	const receipted = (call: DoorCall, work: () => ActAnswer): ActAnswer => {
		// an act step's lines name their run as they are written, and its answer is the step's output
		if (call.inRun !== undefined || board.hosted.get(call.actor.by) === undefined) {
			return work()
		}
		const before = board.lastLine()
		const answer = work()
		const last = board.lastLine()
		return last === before ? answer : { receipt: `${before + 1}-${last}`, ...answer }
	}
	return {
		...door,
		act: (given: Parameters<typeof door.act>[0], call: DoorCall): ActAnswer =>
			receipted(call, () => door.act(given, call)),
		/**
		 * Runs several commands in order, each on its own: a refusal answers for
		 * that command and the rest still run, since each is written or not by
		 * itself. Each command's key makes a retry run it once, as act does.
		 */
		actMany: (
			given: {
				readonly commands: ReadonlyArray<{
					readonly command: Command
					readonly input: unknown
					readonly key?: string | undefined
				}>
			},
			call: DoorCall,
		): ReadonlyArray<ActLine> => {
			if (given.commands.length > MANY) {
				throw refusal("BadInput", `At most ${MANY} commands in one call; send the rest in another.`)
			}
			holdMany(given.commands, call)
			return given.commands.map((one, index) => {
				// every command makes its own ids: the call's seed, then its place. Unique while a
				// command makes at most one record of a type, as every command does today.
				const own: DoorCall = { ...call, newId: (type) => `${call.newId(type)}_${index}` }
				const result = answering(() => receipted(own, () => door.act(one, own)))
				const key = one.key ?? null
				if (Result.isFailure(result)) {
					return { index, key, refused: result.failure.refused, reason: result.failure.reason }
				}
				return {
					index,
					...(result.success.receipt === undefined ? {} : { receipt: result.success.receipt }),
					key,
					done: result.success.done,
					...(result.success.issue === undefined ? {} : { issue: result.success.issue.key }),
					...(result.success.project === undefined ? {} : { project: result.success.project.name }),
					...(result.success.doc === undefined ? {} : { doc: result.success.doc.id }),
					...(result.success.table === undefined ? {} : { table: result.success.table.id }),
					...(result.success.rows === undefined ? {} : { rows: result.success.rows }),
					...(result.success.change === undefined ? {} : { change: result.success.change }),
					...(result.success.drawn === undefined ? {} : { drawn: result.success.drawn }),
					...(result.success.copies === undefined ? {} : { copies: result.success.copies }),
				}
			})
		},
	}
}
export type Door = ReturnType<typeof makeDoor>

/** A door's answer, or why it refused, in words an agent can act on. */
export const answering = <A>(work: () => A): Result.Result<A, DoorRefused> => {
	try {
		return Result.succeed(work())
	} catch (error) {
		if (!isRefused(error)) {
			throw error
		}
		const next = NEXT_STEP.get(error.tag)
		return Result.fail({
			refused: error.tag,
			reason: next === undefined ? error.message : `${error.message} ${next}`,
		})
	}
}
