import { dollars, monthOf, spendWords } from "./BotBudgets.ts"
import { pageOf, pageRefused } from "./WatchedPages.ts"
import { CODE_STARTS } from "./CodeStarts.ts"
import { admitCommand } from "./Gate.ts"
import { Trigger } from "./AutomationDefinition.ts"
import { STEP_HELD } from "./Automations.ts"
import { Result, Schema } from "effect"
import { botsIn } from "./BotMentions.ts"
import { ANSWER_ON_SCREEN, cardOf, mayBeSpoken, personsOwn } from "./Approvals.ts"
import type { Approval, Asked } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import type { CodeSession } from "./CodeSessionTypes.ts"
import { titleOfPrompt } from "./CodeSessionTypes.ts"
import { digestOf } from "./Docs.ts"
import type { Note } from "./BotNotes.ts"
import { emailOf, personOnly } from "./People.ts"
import { baseWords, trustOf } from "./SessionBase.ts"
import { WAITING_TEXT_MOST } from "./CodeWaiting.ts"
import { runAskedOf } from "./DoorRunTalk.ts"
import { plainly } from "./SetupWords.ts"
import { LEEWAY_WORDS, NO_HOST, SENT_TO_HOST, severalRefusedOn } from "./CodeSessions.ts"
import { isRefused, RefusalTag, REFUSALS, refusal } from "./Refused.ts"
import { OPEN } from "./Issues.ts"
import type { Status } from "./Issues.ts"
import { viewFilter } from "./ChosenFilter.ts"
import type { View } from "./Views.ts"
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
	SessionHit,
	TemplateHit,
	WhereItIs,
} from "./DoorSchemas.ts"
import {
	carriesOutside,
	ABOUT_KEY,
	ABOUT_MENTIONS,
	Acts,
	COMMANDS,
	MANY,
	NEXT_STEP,
	BOTS_IN_KIRA_ONLY,
	PERSONS_ONLY,
	decode,
	mentionsWaiting,
	saidOf,
} from "./DoorSchemas.ts"

import { csvPage, issuesCsv, issuesSheet, ROWS_IN_A_SHEET } from "./Csv.ts"
import { makeDoorFinders } from "./DoorFinders.ts"
import { WHY_IT_ASKS } from "./ApprovalWords.ts"
import { asksMore, asksMoreWords } from "./AsksMore.ts"
import { botLifeOf } from "./Bots.ts"
import { botAsked, instructionsCard, isBotCommand } from "./DoorBots.ts"
import { isMachineCommand, machineHeld } from "./DoorMachine.ts"
import { isStandingCommand, standingAsked } from "./DoorStanding.ts"
import { priceAsked } from "./DoorModels.ts"
import { makeDoorRun } from "./DoorRun.ts"
import { linkAsked } from "./DoorRunCanvases.ts"
import { givenOf, reposFor, standsAsSaid, undoable, worksAs } from "./DoorStill.ts"
import type { AskedReading } from "./DoorAsked.ts"
import { handoffChatId } from "./BotHandoffs.ts"
import { pictureAskOf } from "./BotPictures.ts"
import { PICTURE_SERVICE } from "./Pictures.ts"
import type { StepsRead } from "./DoorRuns.ts"
import type { CatalogRead, IconsRead } from "./DoorSchemasReads.ts"
import { makeDoorTables } from "./DoorTables.ts"
import type { DoorLookup } from "./DoorRead.ts"
import { makeDoorRead, projectSummaryOf } from "./DoorRead.ts"
import { dayOf as utcDayOf, personFor } from "./Values.ts"
export * from "./DoorSchemas.ts"

/** How many docs a search lists. */
const DOCS_FOUND = 20
/** The most channels one search answers, as many as the projects it answers. */
/** The most rows, and the most automations, one search answers. */
const FOUND_ELSEWHERE = 20
const CHANNELS_FOUND = 50
/** The most templates one search lists: a workspace keeps no more. */
const TEMPLATES_FOUND = 30

/** The answer to a key that ran before: nothing new runs. */
const RAN_BEFORE = "This key ran before, so nothing new ran."
const again = (where: WhereItIs | null | undefined): Done =>
	where === undefined
		? { done: RAN_BEFORE }
		: where === null
			? { done: `${RAN_BEFORE} What it changed has since been erased.` }
			: { done: `${RAN_BEFORE} This is how it is now.`, ...where }

/** How many of its changes today an agent may undo at once before the undo waits for a yes. */
const ALLOWANCE = 20
/** Why a card asks while a message or an issue has the bot at work. */
const CALLED =
	"A message or an issue had it start, not you in its conversation. It asks before this until that work is done."
/** What a yes is told when what it held can no longer be read by this version of kira. */
export const HELD_UNREADABLE =
	"This can't be run any more: kira has changed since it was asked. Ask for it again."
const readStepHeld = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ run: Schema.String })),
)
const readDesignOf = Schema.decodeUnknownOption(Schema.Struct({ design: Schema.String }))
const readCommand = Schema.decodeUnknownOption(Schema.Literals(COMMANDS))
const readHeldInput = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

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

/**
 * A trigger as JSON: its schema's words, with the fields it leaves unset taken out, read as JSON
 * again so a Tool that answers it as JSON is given no key that holds nothing.
 */
const triggerAsJson = Schema.encodeUnknownSync(Schema.Json)

/** Why someone else is refused answering a question only its person may answer, by its command. */
const notYoursWords = (command: string, whose: string): string =>
	command === "CodeSay" || command === "CodeRun"
		? `Only ${whose} can answer this: it ${command === "CodeSay" ? "speaks" : "runs their project's script"} in their coding session.`
		: command === "InstructionsSet" || command === "SelfSet" || isStandingCommand(command)
			? `Only ${whose} can answer this: it changes what their bot does.`
			: command === "MachineRead" || command === "MachineWrite" || command === "MachineRun"
				? `Only ${whose} can answer this: it is done on their own computer.`
				: command === "BotMake" || command === "BotChange" || command === "BotRetire"
					? `Only ${whose} can answer this: it sets up their bots.`
					: command === "CodeStart"
						? `Only ${whose} can answer this: it starts a coding session for them.`
						: command === "Handoff" || command === "HelpersStart"
							? `Only ${whose} can answer this: it puts their bots to work.`
							: command === "Propose"
								? `Only ${whose} can answer this: it passes on what they told a bot.`
								: command === "PictureMake"
									? `Only ${whose} can answer this: it spends the workspace's money in their conversation.`
									: `This automation runs as ${whose}: only ${whose} can answer for its run. Duplicate it to make your own.`

type SelfGiven = typeof Acts.SelfSet.input.Type

/** What a bot asks to change of itself, a line each, as its person's card shows it. */
const selfShown = (
	{ name, look, model, backups, effort }: SelfGiven,
	price: string | null,
	why: string | null,
): string =>
	cardOf([
		["Name", name],
		["Look", look],
		["Model", model],
		["Backup models", backups?.length === 0 ? "none" : backups?.join(", ")],
		["Price", price],
		["Thinking", effort],
		[WHY_IT_ASKS, why],
	])

/**
 * What a bot asks to change of itself, and what its person is to be asked about the price of the
 * models it names (DoorModels.ts); null when there is nothing to ask.
 */
const selfAsked = (
	input: unknown,
	now: { readonly model: string | null; readonly backups: ReadonlyArray<string> },
	{ models }: DoorCall,
) => {
	const given = decode(Acts.SelfSet.input, input)
	if (Object.values(given).every((value) => value === undefined)) {
		throw refusal("BadInput", "Say what to change: name, look, model, backups or effort.")
	}
	const named = [
		...(given.model === undefined || given.model === now.model ? [] : [given.model]),
		...(given.backups ?? []).filter((model) => !now.backups.includes(model)),
	]
	return { given, price: priceAsked(named, now.model, models) }
}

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
	const { run: runs } = makeDoorRun(board, finders, tables)
	/** Runs a command whole: one refused at a later step leaves nothing of its earlier ones, nor its key spent. */
	const execute: typeof runs = (command, input, call, key) =>
		board.atomically(() => runs(command, input, call, key))
	// A successful write can leave no line of history. Keep the target, never its contents.
	const targetOf = (
		command: Command,
		input: unknown,
	): { readonly id: string; readonly where?: WhereItIs | null } | undefined => {
		switch (command) {
			case "DesignDone":
			case "DesignNameVersion":
			case "DesignUnshare": {
				const given = decode(Acts[command].input, input)
				return { id: digestOf(JSON.stringify(given)), where: { doc: given.design } }
			}
			case "Remember":
			case "Forget":
				// A note's path is private too. Its history never enters the workspace's changes.
				return { id: digestOf(JSON.stringify(decode(Acts[command].input, input))) }
			case "TaskChange":
				return { id: decode(Acts.TaskChange.input, input).task }
			// these leave no line under the key itself, and what a yes ran is not word for word what was
			// sent: the command alone is kept
			case "TaskAdd":
			case "WatchAdd":
			case "InstructionsSet":
			case "SelfSet":
			case "BotChange":
			case "Propose":
			case "DesignShare":
			case "UndoSession":
				return { id: command }
			case "Handoff":
				// one to a bot outside a group is named by its key (BotHandoffs.ts)
				return decode(Acts.Handoff.input, input).group === undefined ? undefined : { id: command }
			case "MessageEdit":
			case "MessagePin": {
				const { message } = decode(Acts[command].input, input)
				const id = command === "MessagePin" ? message.trim() : message
				return { id, where: { message: id } }
			}
			// Each field has its own key. The original names may be gone or reused on retry.
			case "CycleEdit":
				return { id: digestOf(decode(Acts.CycleEdit.input, input).cycle) }
			case "MilestoneEdit": {
				const { project, milestone } = decode(Acts.MilestoneEdit.input, input)
				return { id: digestOf(JSON.stringify([project, milestone])) }
			}
			case "IssueRename":
			case "IssueDescribe":
			case "IssueSetStatus":
			case "IssueSetPriority":
			case "IssueSetDue":
			case "IssueSetEstimate":
			case "IssueSetMilestone":
			case "IssueSetCycle":
			case "IssueMove":
			case "IssueAssign":
			case "IssueDelegate":
			case "IssueSetLabels":
			case "IssueSetProject":
			case "IssueSetParent":
			case "IssueMarkDuplicate":
			case "IssueUnmarkDuplicate":
			case "IssueArchive":
			case "IssueRestore": {
				const issue = findIssue(decode(Acts[command].input, input).issue)
				return { id: issue.id, where: { issue: issue.number } }
			}
			case "IssueLink": {
				const { issue, kind, to, project } = decode(Acts.IssueLink.input, input)
				// A project name may point elsewhere by the time an existing link is retried.
				const id = digestOf(JSON.stringify([issue, kind, to, project]))
				const from = finders.issueByKey(issue)
				const erased =
					from === undefined || (to !== undefined && finders.issueByKey(to) === undefined)
				return { id, where: erased ? null : { issue: from.number } }
			}
			case "DocRename":
			case "DocMove":
			case "DocSetProject":
			case "DocArchive":
			case "DocRestore": {
				const doc = findDoc(decode(Acts[command].input, input).doc)
				return { id: doc.id, where: { doc: doc.id } }
			}
			case "ProjectRename":
			case "ProjectDescribe":
			case "ProjectSetStatus":
			case "ProjectSetPriority":
			case "ProjectSetLead":
			case "ProjectSetStart":
			case "ProjectSetTarget":
			case "ProjectArchive":
			case "ProjectRestore": {
				const project = findProject(decode(Acts[command].input, input).project)
				return { id: project.id, where: { project: project.id } }
			}
			case "TableSetView":
			case "TableChangeColumn": {
				const given = decode(Acts[command].input, input)
				const table = given.table.trim()
				// A name or the first view may point elsewhere by the time this is sent again.
				const selector = "column" in given ? given.column : given.view
				return { id: digestOf(JSON.stringify([table, selector])), where: { table } }
			}
			case "TableArchive":
			case "TableRestore": {
				const id = decode(Acts[command].input, input).table.trim()
				return { id, where: { table: id } }
			}
			case "RowArchive":
			case "RowRestore":
			case "RowSet": {
				const id =
					command === "RowSet"
						? decode(Acts.RowSet.input, input).row
						: decode(Acts[command].input, input).row
				const { row } = tables.findRow(id)
				return { id: row.id, where: { table: row.table, rows: [row.id] } }
			}
			default:
				return undefined
		}
	}
	const run = (command: Command, input: unknown, call: DoorCall, key: string): Done => {
		const person =
			command === "Remember" || command === "Forget"
				? board.botNotes.ownerFor(call.actor)
				: personFor(call.actor)
		// A held edit reaches this point directly. Its writer may have lost permission since review.
		if (command === "DesignChange") {
			admitCommand(command, call.actor, input, board)
		}
		const design = command === "DesignChange" ? decode(Acts.DesignChange.input, input) : undefined
		if (design?.preview === true) {
			return board.designs.preview(() =>
				execute(command, input, call, "preview:" + call.newId("issue")),
			)
		}
		const saved = board.records.doorReceipt(key)
		if (saved !== undefined && (saved.person !== person || saved.command !== command)) {
			throw refusal("IdTaken")
		}
		const work = () => execute(command, input, call, key)
		if (command === "CodeStart") {
			const given = decode(Acts.CodeStart.input, input)
			if (given.askedIn !== undefined) {
				// Approval replaces machine and project names with ids. Compare what survives that rewrite.
				const { machine: _, project: __, ...asked } = given
				const prefix =
					call.askedAt !== undefined || saved?.target.startsWith("held:") === true
						? `held:${digestOf(JSON.stringify(asked))}:`
						: `${digestOf(JSON.stringify(given))}:`
				if (saved !== undefined) {
					if (!saved.target.startsWith(prefix)) {
						throw refusal("IdTaken")
					}
					const code = saved.target.slice(prefix.length)
					return board.code.get(code) === undefined
						? again(null)
						: replay("code_session", code, key, call)
				}
				// Reaching an existing session writes no history. It may have left the thread by a retry.
				const sitting = board.code.seated(call.actor, given.askedIn)
				if (sitting !== undefined) {
					return board.records.noteDoorResult(key, person, command, prefix + sitting.id, work)
				}
			}
		}
		const target =
			design === undefined
				? targetOf(command, input)
				: { id: digestOf(JSON.stringify(design)), where: { doc: design.design } }
		if (saved !== undefined) {
			if (target === undefined || target.id !== saved.target) {
				throw refusal("IdTaken")
			}
			if (design !== undefined) {
				board.designs.revision(design.design, call.actor)
			}
			return again(target.where)
		}
		if (command === "DesignChange" && board.ran(key) !== undefined) {
			throw refusal("IdTaken")
		}
		return target === undefined
			? work()
			: board.records.noteDoorResult(key, person, command, target.id, work)
	}

	const {
		templateHitOf,
		summaryOf,
		messagesWith,
		shownOutside,
		changeLine,
		activityLine,
		projectById,
		docSummaryOf,
		blocksOfDoc,
		askedOf,
		read,
		dashboardsFound,
		conversationsFound,
	} = makeDoorRead(board, finders, tables)
	/** What an issue's people, bots, milestones and labels are called, for a sheet of issues. */
	const issueNames = () => ({
		prefix: board.settings.prefix(),
		people: new Map(board.people.list().map((each) => [each.email, each.name])),
		bots: new Map(board.bots.names().map((each) => [each.id, each.name])),
		milestones: new Map(board.milestones.of(null).map((each) => [each.id, each.name])),
		cycles: new Map(board.cycles.list().map((each) => [each.id, each.name])),
		labels: new Map(board.labels.list(true).map((each) => [each.id, each.name])),
	})
	/** The live templates whose names hold the words, or every one with no words, as get reads them. */
	const templatesFound = (words: string): ReadonlyArray<TemplateHit> =>
		board.issueTemplates
			.of()
			.filter((template) => template.name.toLowerCase().includes(words.toLowerCase()))
			.slice(0, TEMPLATES_FOUND)
			.map(templateHitOf)
	/** A saved view by its name or id: one shared with everyone, or the person's own. */
	const viewNamed = (name: string, call: DoorCall): View => {
		const views = board.views.of(personFor(call.actor))
		const wanted = name.trim().toLowerCase()
		const found = views.filter((view) => view.id === name || view.name.toLowerCase() === wanted)
		const [one] = found
		if (one === undefined) {
			throw refusal(
				"NotFound",
				views.length === 0
					? "There are no saved views."
					: `There's no saved view named ${name}. There are: ${views.map((view) => view.name).join(", ")}.`,
			)
		}
		if (found.length > 1) {
			throw refusal(
				"BadInput",
				`${found.length} saved views are named ${name}. Name one by its id: ${found.map(({ id }) => id).join(", ")}.`,
			)
		}
		return one
	}
	/**
	 * Where a held command's yes is given, said to whoever asked. A bot that lives in kira has its
	 * person's chat, where the card shows under its answer; any other agent sends its person to the
	 * inbox, and has only the link for it.
	 */
	const whereYes = (call: DoorCall, id: string, whose: "they" | "a person"): string =>
		board.hosted.get(call.actor.by) === undefined
			? `(approval ${id}, ${call.link("/inbox")}).${whose === "they" ? " Tell them." : ""}`
			: `(approval ${id}). ${whose === "they" ? "They answer" : "Your person answers"} it in this chat, under your answer, or in their inbox: tell them in a line, with no ids or links.`
	/** Why a card asks for what this bot does unasked on another day; null where it always asks. */
	const whyAsks = ({ actor }: DoorCall): string | null => {
		if (actor.bare === true) {
			const names = board.tasks
				.wokenBy(actor.by)
				.map((who) => board.people.get(who)?.name || board.botName(who) || who)
			// at rest since: whoever writes there now, its person too, writes in what somebody else began
			return names.length === 0
				? "Somebody else began the conversation this came from, not you. It always asks before this there."
				: `${new Intl.ListFormat("en").format(names)} set it off, not you. It always asks before this then.`
		}
		const bot = board.bots.get(actor.by)
		const more =
			bot?.trusted === true && bot.owner === actor.for && !board.bots.mayActUnasked(actor)
				? asksMore(board, actor.by, actor.at)
				: undefined
		return more === undefined ? null : asksMoreWords(more)
	}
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
	/**
	 * The answer to activity: the lines, the newest position, and whether more wait. With no lines
	 * it is never past the newest change the caller may read: a position from elsewhere, or mistyped,
	 * would otherwise be echoed for good and nothing after it ever shown.
	 */
	const answerOf = (
		lines: ReadonlyArray<ChangeLine>,
		more: boolean,
		after: number | undefined,
		call: DoorCall,
	) => {
		const last = lines.at(-1)
		if (last !== undefined) {
			return { lines, position: last.change, more }
		}
		const newest = board.changesSince(undefined, 1, board.readerOf(call.actor))[0]?.seq ?? 0
		return {
			lines,
			position: Math.min(after ?? newest, newest),
			more,
		}
	}
	/** Whether a session's words to one it starts or started need no yes: none from outside, few today. */
	const goesAtOnce = (code: string, actor: Actor, day: string): boolean =>
		board.bots.get(actor.by)?.trusted === true &&
		board.bots.mayActUnasked(actor) &&
		board.outside("code_session", code).length === 0 &&
		board.sessions.codeStarted(actor.by, day) < CODE_STARTS
	/** The session a start asked again without a key already made, told as such; none for any other start. */
	const startedAlready = (code: string, input: unknown, call: DoorCall): Done | undefined => {
		const given = decode(Acts.CodeStart.input, input)
		const project = board.code.get(code)?.project ?? null
		const helper = board.code.helpers.alike(
			code,
			{
				title: given.title ?? titleOfPrompt(given.prompt),
				prompt: given.prompt,
				base: board.code.startsFrom(project, given.base) ?? null,
				issue: given.issue === undefined ? null : findIssue(given.issue).id,
			},
			call.actor,
		)
		return helper === undefined
			? undefined
			: {
					done: `You started this a moment ago, so nothing new was started: "${helper.title}" ${call.link(`/code/${helper.id}`)}. For another like it, give act a key.`,
					code: helper.id,
				}
	}
	/**
	 * A session asks to start another (CodeHelpers.ts): its person said it may, so it goes at once,
	 * unless its words may be from outside, it or the new one works on someone else's code, or many
	 * were started today. Then it waits for them, as any start does.
	 */
	const holdHelper = (
		given: typeof Acts.CodeStart.input.Type,
		code: string,
		call: DoorCall,
		key: string,
	): void => {
		const { actor } = call
		if (actor.for === null) {
			throw refusal("NotAllowedHere")
		}
		const { session, machine, agent, options } = board.code.helpers.lead(code, actor)
		const { prompt: _, title: __, base: from, issue: on, ...others } = given
		if (Object.values(others).some((value) => value !== undefined)) {
			throw refusal(
				"BadInput",
				"A session you start runs as yours does: on the same machine, by the same agent, in the same project. Give only prompt, title, base and issue.",
			)
		}
		const issue = on === undefined ? undefined : findIssue(on)
		const base = board.code.startsFrom(session.project, from) ?? null
		const day = utcDayOf(actor.at)
		if (
			goesAtOnce(code, actor, day) &&
			trustOf(session.base) === "own" &&
			trustOf(base) === "own"
		) {
			return
		}
		const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
		const project = session.project === null ? undefined : board.projects.get(session.project)
		const approval = board.approvals.ask(
			{
				id: call.newId("approval"),
				bot: actor.by,
				for: actor.for,
				day,
				why: `The coding session "${session.title}" asks to start another on ${whose}'s machine ${machine.name}. Only ${whose} can answer.`,
				held: { command: "CodeStart", input: JSON.stringify(given), key },
				session: code,
				shown: cardOf(
					[
						["Started by", session.title],
						["Machine", machine.name],
						["Tool", agent],
						["Works as", worksAs(options)],
						["Project", project?.title],
						["Starts from", base === null ? null : baseWords(base)],
						["Issue", issue === undefined ? null : `${keyOf(issue.number)} ${issue.title}`],
						["Title", given.title],
					],
					given.prompt,
				),
			},
			actor.at,
		)
		throw refusal(
			"NeedsApproval",
			`This waits for ${whose}'s yes in kira: it starts another session on their machine ${whereYes(call, approval.id, "they")}`,
		)
	}
	/**
	 * A session says more to one it started: at once while that one works as it does itself, and under
	 * the rules its start has. Otherwise its person says yes first.
	 */
	const holdHelperSay = (
		given: typeof Acts.CodeSay.input.Type,
		code: string,
		call: DoorCall,
		key: string,
	): void => {
		const { actor } = call
		if (actor.for === null) {
			throw refusal("NotAllowedHere")
		}
		const { session, asLead } = board.code.helpers.helper(given.code, code, actor)
		board.code.sayable(session.id, actor)
		if (given.text.length > WAITING_TEXT_MOST) {
			throw refusal(
				"BadInput",
				`To a session on a machine, say at most ${WAITING_TEXT_MOST} characters at once.`,
			)
		}
		const day = utcDayOf(actor.at)
		if (asLead && goesAtOnce(code, actor, day)) {
			return
		}
		const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
		const lead = board.code.get(code)?.title ?? "Another session"
		const approval = board.approvals.ask(
			{
				id: call.newId("approval"),
				bot: actor.by,
				for: actor.for,
				day,
				why: `The coding session "${lead}" asks to say this to one it started.${asLead ? "" : " The two no longer work the same way."} Only ${whose} can answer.`,
				held: { command: "CodeSay", input: JSON.stringify(given), key },
				session: code,
				shown: cardOf(
					[
						["Session", session.title],
						["Said by", lead],
					],
					given.text,
				),
			},
			actor.at,
		)
		throw refusal(
			"NeedsApproval",
			`This waits for ${whose}'s yes in kira: it speaks in another of their sessions ${whereYes(call, approval.id, "they")}`,
		)
	}
	/**
	 * What waits for a person's yes: an agent's big undo, and the asks that
	 * are another person's to answer. How many issues and projects an agent
	 * makes is never held. A person's own command is never held.
	 */
	const hold = (command: Command, input: unknown, call: DoorCall, key: string): void => {
		if (command === "CodeStart" && call.code !== undefined) {
			holdHelper(decode(Acts.CodeStart.input, input), call.code, call, key)
			return
		}
		if (command === "CodeSay" && call.code !== undefined) {
			holdHelperSay(decode(Acts.CodeSay.input, input), call.code, call, key)
			return
		}
		const { actor } = call
		if (actor.kind !== "agent" || actor.for === null) {
			return
		}
		const day = utcDayOf(actor.at)
		if (command === "UndoSession") {
			// an agent's big undo waits, as its big making does
			const standing = undoable(board, call).length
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
				`This waits for a person's approval: undoing ${standing} changes at once ${whereYes(call, approval.id, "a person")}`,
			)
		}
		if (command === "TableRemoveColumn" || command === "TableChangeColumn") {
			const losing = tables.losing(command, decode(Acts[command].input, input))
			if (losing === undefined) {
				return
			}
			const { what, cells } = losing
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${board.botName(actor.by) ?? "This agent"} asks to take ${what} in ${losing.table}, which ${cells} ${cells === "1 cell" ? "holds" : "hold"}.`,
					held: { command, input: JSON.stringify(losing.input), key },
					shown: cardOf([
						["Table", losing.table],
						["Takes", what],
						["Affects", cells],
					]),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for a person's approval: ${cells} ${cells === "1 cell" ? "holds" : "hold"} ${what} ${whereYes(call, approval.id, "a person")}`,
			)
		}
		if (command === "DesignShare") {
			// it shows the design outside the workspace: a person says yes, every time
			const given = decode(Acts.DesignShare.input, input)
			const design = findDoc(given.design)
			board.publicLinks.sharable(linkAsked(given, design.id, actor.at), actor.at)
			const version = board.designs
				.history(design.id)
				.find(({ mark }) => mark === given.version)?.label
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${board.botName(actor.by) ?? "This agent"} asks to share a design outside this workspace. Whoever has the link sees it without signing in. It is shown to you once, when you approve.`,
					held: { command, input: JSON.stringify(given), key },
					shown: cardOf([
						["Design", design.title],
						[
							"Shows",
							version === undefined || version === null
								? "The design as it changes"
								: `Only the version “${version}”`,
						],
						...(board.publicLinks.hides(
							{ kind: "design", id: design.id },
							given.version === undefined ? null : String(given.version),
						).lines.length === 0
							? []
							: [
									[
										"Hides",
										"What looks like a key or a password in it, as “…”. Share on its page can show it.",
									] as const,
								]),
						[
							"Stops working",
							given.days === undefined
								? "Never, until it is turned off"
								: given.days === 1
									? "In a day"
									: `In ${given.days} days`,
						],
					]),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for a person's yes: it shows ${design.title} outside the workspace ${whereYes(call, approval.id, "a person")}`,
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
					shown: cardOf(
						[
							["Path", given.path],
							["Read by", readers],
						],
						given.text,
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for your teammate's yes in kira: it proposes a note ${whereYes(call, approval.id, "they")}`,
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
			// its answer was lost: it answers with the hand-off there is
			if (board.handoffs.get(handoffChatId(key)) !== undefined) {
				return
			}
			const { to } = board.handoffs.plan(actor.by, actor.for, given.bot, actor.at)
			if (
				board.bots.get(actor.by)?.trusted === true &&
				board.bots.get(to.id)?.trusted === true &&
				board.bots.mayActUnasked(actor)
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
					shown: cardOf(
						[
							["To", to.name],
							[WHY_IT_ASKS, board.bots.get(to.id)?.trusted === true ? whyAsks(call) : null],
						],
						given.what,
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: it hands work to ${to.name} ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "HelpersStart") {
			// several of its person's bots at once, spending as they go: it waits for their yes unless each
			// is trusted, nothing it read today came from outside, and no model costs more than the bot's own
			const { helpers } = decode(Acts.HelpersStart.input, input)
			// its answer was lost: it answers with the set there is
			if (board.helpers.began(key)) {
				return
			}
			const { to } = board.helpers.plan(actor.by, actor.for, helpers, actor.at)
			const parts = to.map((bot, place) => {
				const piece = helpers[place]
				const model = piece?.model
				return {
					bot,
					what: piece?.what ?? "",
					model,
					price: priceAsked(model === undefined ? [] : [model], bot.model, call.models),
				}
			})
			const price = parts.find((part) => part.price !== null)?.price
			const usually =
				price === undefined &&
				[actor.by, ...to.map((bot) => bot.id)].every((id) => board.bots.get(id)?.trusted === true)
			if (usually && board.bots.mayActUnasked(actor)) {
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
					why: `${name} asks to split this work among ${parts.length} helpers that run at once. Each spends from its bot's own limit. Only ${whose} can answer.`,
					// what is held is what each is given, whole, and to whom
					held: {
						command,
						input: JSON.stringify({
							helpers: parts.map(({ bot, what, model }) => ({
								what,
								bot: bot.id,
								...(model === undefined ? {} : { model }),
							})),
						}),
						key,
					},
					shown: cardOf(
						[
							["Helpers", String(parts.length)],
							["Price", price],
							[WHY_IT_ASKS, usually ? whyAsks(call) : null],
						],
						parts
							.map(
								({ bot, what, model }, place) =>
									`${place + 1}. ${bot.name}${model === undefined ? "" : `, on ${model}`}\n${what}`,
							)
							.join("\n\n"),
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: it starts ${parts.length} helpers ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "CodeStart") {
			// It runs for its person, on the workspace's model keys or as their own tool on their
			// machine, so it waits for that person unless they said this agent need not ask; and
			// always when its words may be from outside, when it starts on someone else's code, or when it
			// has started many today.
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
			if (given.askedIn !== undefined) {
				// the board's own check, not the agent's word: a standing message that names this agent
				const asking = board.messages.get(given.askedIn)
				if (asking === undefined || asking.archived || !botsIn(asking.body).includes(actor.by)) {
					throw refusal(
						"BadInput",
						"askedIn must be a message that stands and names you. get with mentions: true gives their ids; leave it out otherwise.",
					)
				}
				// the thread's session is still at it: nothing starts, so nobody is asked
				if (board.code.seated(actor, given.askedIn) !== undefined) {
					return
				}
			}
			// read before anybody is asked, in the project the session will have, which an issue's is not:
			// one it can't start from is refused now, not after a yes
			const base = board.code.startsFrom(project?.id ?? null, given.base) ?? null
			const whole = project === undefined ? undefined : board.projects.get(project.id)
			const repos = reposFor(whole, base, given.withoutRepos ?? [])
			const tooOld = machine === undefined || repos.length < 2 ? null : severalRefusedOn(machine)
			if (tooOld !== null) {
				throw refusal("BadInput", tooOld)
			}
			const started = board.sessions.codeStarted(actor.by, day)
			const usually =
				board.bots.get(actor.by)?.mayStartCode === true &&
				// asked of the agent's own row too: this guard does not lean on how it was admitted
				board.bots.get(actor.by)?.trusted === true &&
				trustOf(base) === "own" &&
				started < CODE_STARTS
			if (usually && board.bots.mayActUnasked(actor)) {
				return
			}
			const name = board.botName(actor.by) ?? "This agent"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			// what is held is what runs: the machine and the project by their ids, the prompt whole
			const held = {
				...given,
				...(machine === undefined ? {} : { machine: machine.id }),
				...(project === undefined ? {} : { project: project.id }),
			}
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
					shown: cardOf(
						[
							...(machine === undefined
								? [
										"Runs on: the agent service",
										`Model: ${given.model ?? "the agent service's first"}`,
										...(given.leeway === undefined
											? []
											: [
													`${LEEWAY_WORDS[given.leeway].label}: ${LEEWAY_WORDS[given.leeway].means}`,
												]),
									]
								: [`Machine: ${machine.name}`, `Tool: ${tool}`, `Folder: the machine's own`]),
							...givenOf(whole, repos, machine === undefined),
							["Project", project?.title],
							["Starts from", base === null ? null : baseWords(base)],
							["Issue", issue === undefined ? null : `${keyOf(issue.number)} ${issue.title}`],
							["Title", given.title],
							[WHY_IT_ASKS, usually || actor.bare === true ? whyAsks(call) : null],
						],
						given.prompt,
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				machine === undefined
					? `This waits for ${whose}'s yes in kira: it starts a coding session on kira's host for them ${whereYes(call, approval.id, "they")}`
					: `This waits for ${whose}'s yes in kira: it starts a coding tool on their machine ${whereYes(call, approval.id, "they")}`,
			)
		}
		/** Whether the agent acts in a session with no yes: its person lets it start them, and today's are not used up. */
		const speaksUsually = (session: string, onMachine: boolean): boolean =>
			// one its person started on their machine may do more there than any the agent could start
			(!onMachine ||
				board
					.history("code_session", session)
					.some((line) => line.field === "created" && line.by === actor.by)) &&
			board.bots.get(actor.by)?.mayStartCode === true &&
			board.bots.get(actor.by)?.trusted === true &&
			board.sessions.codeStarted(actor.by, day) < CODE_STARTS
		/** The same now: never where its words may be from outside. */
		const speaksFreely = (session: string, onMachine: boolean): boolean =>
			board.bots.mayActUnasked(actor) && speaksUsually(session, onMachine)
		if (command === "CodeSay") {
			// it speaks for the person in their session: it waits for them, as a start does
			const given = decode(Acts.CodeSay.input, input)
			const session = board.code.get(given.code)
			if (!hosted && (session === undefined || session.machine === null)) {
				throw refusal("NotAllowedHere", NO_HOST)
			}
			if (session === undefined) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			board.code.sayable(session.id, actor)
			const machine =
				session.machine === null
					? undefined
					: board.machines.of(session.owner).find((each) => each.id === session.machine)
			if (machine !== undefined && given.text.length > WAITING_TEXT_MOST) {
				throw refusal(
					"BadInput",
					`To a session on a machine, say at most ${WAITING_TEXT_MOST} characters at once.`,
				)
			}
			if (speaksFreely(session.id, machine !== undefined)) {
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
					why: `${name} asks to say this to ${whose}'s coding session on ${machine === undefined ? "the agent service" : `their machine ${machine.name}`}. Only ${whose} can answer.`,
					// what is held is what is sent, whole; a yes or a no erases it
					held: { command, input: JSON.stringify(given), key },
					shown: cardOf(
						[
							["Session", session.title],
							machine === undefined ? SENT_TO_HOST : ["Machine", machine.name],
							[
								WHY_IT_ASKS,
								actor.bare === true || speaksUsually(session.id, machine !== undefined)
									? whyAsks(call)
									: null,
							],
						],
						given.text,
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: it speaks in their coding session ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "CodeRun") {
			const given = decode(Acts.CodeRun.input, input)
			const session = board.code.get(given.code)
			if (session === undefined) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			board.codeScriptRuns.askable(session.id, runAskedOf(given, call, board), actor)
			if (speaksFreely(session.id, true)) {
				return
			}
			const name = board.botName(actor.by) ?? "This agent"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const on = board.machines.of(session.owner).find((each) => each.id === session.machine)?.name
			const project = session.project === null ? undefined : board.projects.get(session.project)
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to ${given.do} the project's run script in ${whose}'s coding session on their machine ${on ?? ""}. Only ${whose} can answer.`,
					held: { command, input: JSON.stringify(given), key },
					shown: cardOf(
						[
							["Run", given.do],
							["Session", session.title],
							["Machine", on],
							["Project", project?.title],
							[
								WHY_IT_ASKS,
								actor.bare === true || speaksUsually(session.id, true) ? whyAsks(call) : null,
							],
						],
						given.do === "stop" ? undefined : plainly(project?.run_script ?? ""),
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: it ${given.do}s a script on their machine ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "PictureMake" && (actor.untrusted === true || actor.outside === true)) {
			// its words leave kira, and may be ones it read outside; one that would be refused is refused
			// now, and one asked for already is answered with: nobody is asked about either
			const given = decode(Acts.PictureMake.input, input)
			const asked = pictureAskOf(given)
			if (board.pictures.found(key, asked, actor) !== undefined) {
				return
			}
			const { most } = board.pictures.plan(asked, actor)
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${board.botName(actor.by) ?? "This bot"} asks to make a picture, and its words may be from outside. They are sent to ${PICTURE_SERVICE}. Only ${whose} can answer.`,
					held: { command, input: JSON.stringify(given), key },
					shown: cardOf(
						[
							[
								"Costs",
								`${dollars(most)} is set aside, and likely less is spent, with the workspace's ${PICTURE_SERVICE} key`,
							],
							["Sent to", PICTURE_SERVICE],
							["Name", asked.name],
							["Shape", asked.shape],
							["Quality", asked.quality],
							[WHY_IT_ASKS, whyAsks(call)],
						],
						asked.prompt,
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: your words may be from outside, and a picture's are sent out of kira ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (isStandingCommand(command)) {
			// words it leaves itself come back to it as its person's own: they wait for them where they may
			// be someone else's. A bot its person doesn't trust acts as marked whenever they do
			const called = board.tasks.wokenByOthers(actor.by)
			const heard = board.bots.get(actor.by)?.trusted === true && !board.bots.mayActUnasked(actor)
			const asked =
				called || heard
					? standingAsked(board, command, input, call, whyAsks(call) ?? (called ? CALLED : null))
					: undefined
			if (asked !== undefined) {
				const name = board.botName(actor.by) ?? "This bot"
				const whose =
					board.people.list().find((each) => each.email === actor.for)?.name || actor.for
				const approval = board.approvals.ask(
					{
						id: call.newId("approval"),
						bot: actor.by,
						for: actor.for,
						day,
						why: `${name} asks to ${asked.does}, and ${called ? "a message or an issue had it start, not you in its conversation" : "words from outside may have reached it"}. Only ${whose} can answer.`,
						held: { command, input: asked.input, key },
						shown: asked.shown,
					},
					actor.at,
				)
				throw refusal(
					"NeedsApproval",
					`This waits for ${whose}'s yes in kira: ${called ? "a message or an issue had you start, not they in your conversation" : "words from outside may have reached you"}, and these words would come back to you as theirs ${whereYes(call, approval.id, "they")}`,
				)
			}
		}
		if (command === "WatchAdd") {
			const given = decode(Acts.WatchAdd.input, input)
			// one that would be refused is refused by the board: nobody is asked about it
			if (given.when !== "page" || pageRefused(pageOf(given)) !== undefined) {
				return
			}
			const page = pageOf(given)
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const says = board.botSites.says(actor.by, page.url)
			// refused as it runs, as after a yes (DoorRunAgents.ts)
			if (says === "block") {
				return
			}
			// a page's address, asked for over and over, can carry out what the bot was told
			const outside = !board.bots.mayActUnasked(actor)
			if (!outside && says !== "ask") {
				return
			}
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${board.botName(actor.by) ?? "This bot"} asks to watch a page, and ${outside ? "words from outside may have reached it" : "it is to ask before it reads this website"}. Only ${whose} can answer.`,
					held: { command, input: JSON.stringify(given), key },
					shown: cardOf(
						[
							["Page", page.url],
							["Read", `Every ${page.every} minutes`],
							["Only", page.pick === undefined ? null : `Its lines that say “${page.pick}”`],
							[WHY_IT_ASKS, says === "ask" ? null : whyAsks(call)],
						],
						given.prompt,
					),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: ${outside ? "words from outside may have reached you, and a page's address is sent out each time it is read" : "you are to ask before you read this website"} ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (isBotCommand(command) || isMachineCommand(command)) {
			const asked = isBotCommand(command)
				? botAsked(board, command, input, call, key)
				: machineHeld(board, command, input, call, key)
			if (asked === undefined) {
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
					why: `${name} asks to ${asked.does}. Only ${whose} can answer.`,
					held: { command, input: asked.input, key },
					shown: asked.shown,
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: you asked to ${asked.does} ${whereYes(call, approval.id, "they")}`,
			)
		}
		if (command === "InstructionsSet" || command === "SelfSet") {
			// what it is and does is its person's to say: a bot they trust writes it itself, any other
			// asks, and any asks for a model that may cost them more
			const held =
				command === "InstructionsSet"
					? { given: decode(Acts.InstructionsSet.input, input), price: null }
					: selfAsked(input, board.hosted.get(actor.by) ?? { model: null, backups: [] }, call)
			if (
				board.bots.get(actor.by)?.trusted === true &&
				board.bots.mayActUnasked(actor) &&
				!board.tasks.wokenByOthers(actor.by) &&
				held.price === null
			) {
				return
			}
			const name = board.botName(actor.by) ?? "This bot"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			const what = command === "InstructionsSet" ? "what it should do" : "its own settings"
			// one its person doesn't trust, or a dearer model, asks on any day
			const whyNow =
				board.bots.get(actor.by)?.trusted === true && held.price === null
					? (whyAsks(call) ?? (board.tasks.wokenByOthers(actor.by) ? CALLED : null))
					: null
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					bot: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to change ${what}. Only ${whose} can answer.`,
					// what is held is what is written, whole
					held: { command, input: JSON.stringify(held.given), key },
					shown:
						"text" in held.given
							? instructionsCard(
									board.hosted.get(actor.by)?.instructions ?? "",
									held.given.text,
									whyNow,
								)
							: selfShown(held.given, held.price, whyNow),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in kira: it changes ${command === "InstructionsSet" ? "what you should do" : "what you are"} ${whereYes(call, approval.id, "they")}`,
			)
		}
	}
	/** Whether the run that a step's question is for is being stopped: a yes lets nothing on. */
	const isRunStopping = (input: string): boolean => {
		const held = readStepHeld(input)
		const run = held._tag === "Some" ? board.automations.run(held.value.run) : undefined
		return (
			run !== undefined &&
			(run.life?._tag === "Stopping" ||
				board.automations.paused() ||
				(!run.dry && board.automations.get(run.automation)?.on !== true))
		)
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
	const spendOf = (bot: string, at: number) =>
		spendWords(board.costs.ofBot(bot, monthOf(at).from), board.botBudgets.standing(bot, at))
	/**
	 * Whose a retry key is: two agents may pick the same one, and the sessions on a machine act as one
	 * agent, so each of those has keys of its own too. So has each teammate a shared bot acts for, and
	 * what somebody else woke: a key there never answers with what the same one did in its person's chat.
	 */
	const callerOf = ({ actor, code }: DoorCall): string =>
		[
			actor.by,
			...(board.hosted.isBare(actor) ? [emailOf(personFor(actor))] : []),
			...(code === undefined ? [] : [code]),
		].join(":")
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
			const { command } = asked
			if (command !== "DesignDraw" && command !== "DesignSetFont" && command !== "DesignCapture") {
				return undefined
			}
			if (asked.key !== undefined && board.ran(`${callerOf(call)}:${asked.key}`) !== undefined) {
				return undefined
			}
			const allowed = answering(() => {
				admitCommand(command, call.actor, asked.input, board)
				const input = readDesignOf(asked.input)
				const doc = input._tag === "None" ? undefined : findDoc(input.value.design)
				return doc?.kind === "design" && !doc.archived ? doc.id : undefined
			})
			return Result.isSuccess(allowed) ? allowed.success : undefined
		},
		/**
		 * The session a CodeStop is to stop, for the server to ask its machine or its host first: none when
		 * the command would be refused here, or has run before under this key.
		 */
		stops: (
			asked: {
				readonly command: string
				readonly input: unknown
				readonly key?: string | undefined
			},
			call: DoorCall,
		): CodeSession | undefined => {
			if (
				asked.command !== "CodeStop" ||
				(asked.key !== undefined && board.ran(`${callerOf(call)}:${asked.key}`) !== undefined)
			) {
				return undefined
			}
			const allowed = answering(() => {
				admitCommand("CodeStop", call.actor, asked.input, board, call.code)
				return board.code.stoppable(decode(Acts.CodeStop.input, asked.input).code, call.actor)
			})
			return Result.isSuccess(allowed) ? allowed.success : undefined
		},
		/**
		 * Whether this command is an AttachFile the server should read the bytes of: it would not be
		 * refused at the gate, and has not run before under this key. Asked before anything is read.
		 */
		attaches: (
			asked: {
				readonly command: string
				readonly input: unknown
				readonly key?: string | undefined
			},
			call: DoorCall,
		): boolean => {
			if (asked.command !== "AttachFile") {
				return false
			}
			if (asked.key !== undefined && board.ran(`${callerOf(call)}:${asked.key}`) !== undefined) {
				return false
			}
			return Result.isSuccess(
				answering(() => admitCommand("AttachFile", call.actor, asked.input, board)),
			)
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
			door
				.cards(board.approvals.open(actor.at).filter((approval) => personsOwn(approval, actor)))
				.map((approval) => (door.aloud(approval, actor) ? { ...approval, aloud: true } : approval)),

		/**
		 * Whether a reader may answer an approval by voice, in a call with its bot: only the person it
		 * is for, only a command that may be spoken, and never while the bot acts as marked, then or
		 * now, as words from outside may be what is read to them.
		 */
		aloud: (approval: Approval, actor: Actor): boolean =>
			mayBeSpoken(approval) &&
			actor.kind === "person" &&
			emailOf(approval.for) === emailOf(actor.by) &&
			![approval.askedAt, actor.at].some((at) =>
				board.bots.writesOutside(approval.bot, approval.for, at),
			),

		/** Who asked for a coding session in a message, as its page says it; null if nobody did. */
		asked: askedIn,

		/** What waits for a yes in the caller's day session, and the answers given. */
		approvals: (call: DoorCall) =>
			board.approvals
				.ofSession(call.actor.by, utcDayOf(call.actor.at), call.actor.at)
				// a shared bot asks many people: each is told of their own
				.filter((approval) => emailOf(approval.for) === emailOf(personFor(call.actor)))
				.map((approval) => ({
					id: approval.id,
					// woken by somebody else, it is told how each stands: the words may be of its person's own chat
					why: call.actor.bare === true ? "One of this bot's questions today." : approval.why,
					// once settled, only the command's name is left of it
					shown: call.actor.bare === true ? "" : approval.shown,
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
				if (given.mine === true || (given.issue !== undefined && given.project !== undefined)) {
					throw refusal(
						"BadInput",
						"Choose one scope for activity. Send issue, project, or mine set to true. Omit all three for workspace activity.",
					)
				}
				const [type, id, on] =
					given.issue === undefined
						? ["project" as const, findProject(given.project ?? "").id, given.project ?? ""]
						: ["issue" as const, findIssue(given.issue).id, given.issue]
				const page = board.activitySince(type, id, given.after, take)
				const describe = activityLine(type, id, "Said")
				const lines = page.lines.map((line): ChangeLine => ({
					...describe(line),
					on,
					outside: line.outside,
				}))
				return handing(
					call,
					on,
					answerOf(lines, page.more && given.after !== undefined, given.after, call),
				)
			}
			if (given.mine === true && call.actor.bare === true) {
				// its history does not say which chat a change was made in
				throw refusal(
					"NotAllowedHere",
					"Somebody else than your person woke you here, and kira can't tell what you changed here from what you changed for your person. Give issue or project instead.",
				)
			}
			const day = utcDayOf(call.actor.at)
			const from = Date.parse(`${day}T00:00:00Z`)
			const found = board.changesSince(
				given.after,
				take + 1,
				board.readerOf(call.actor),
				given.mine === true
					? // what it did for the one it acts for: a shared bot acts for many
						{ by: call.actor.by, from, until: from + 86_400_000, for: personFor(call.actor) }
					: undefined,
			)
			const shownLines = given.after === undefined ? found.slice(-take) : found.slice(0, take)
			return handing(
				call,
				"the workspace's activity",
				answerOf(
					shownLines.map(changeLine),
					given.after !== undefined && found.length > take,
					given.after,
					call,
				),
			)
		},

		whoami: (call: DoorCall) => {
			const person = personFor(call.actor)
			// a bot's notes are its person's: in a teammate's chat, or one somebody else woke, it brings none
			const bare = board.hosted.isBare(call.actor)
			const kept = bare ? null : keptFor(call)
			const siblings = board.siblings.glance(call.actor)
			const machineFolders = bare ? [] : board.machineActs.folders(call.actor.by, person)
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
				// what every bot here reads; and what its person says of themselves, to a bot of theirs that
				// lives in kira, and never in a teammate's chat with it
				shared: board.sharedNotes.forBot(
					kept === null || board.hosted.get(call.actor.by) === undefined ? null : person,
				),
				// what an automation may run as for its person: AutomationSaveDraft's bot names one
				bots: runsAsOf(person).map((line) =>
					line.id === call.actor.by ? { ...line, you: true as const } : line,
				),
				// a bot that lives in kira: what it does on its own for its person, on a schedule
				...(board.hosted.get(call.actor.by) === undefined
					? {}
					: {
							// the automations it made with TaskAdd: what TaskChange and TaskRemove take. One
							// read, only theirs: not a page of glances and each one's versions. They are its
							// person's, as its notes are
							automations: (kept === null
								? []
								: board.automations.ofBot(call.actor.by, call.actor.at)
							).map((made) => ({
								id: made.id,
								title: made.title,
								prompt: made.prompt,
								...(made.model === undefined ? {} : { model: made.model }),
								on: made.on,
								runsAs: made.runsAs,
								// the schedule whole, since TaskChange rewrites it
								trigger:
									made.trigger === null
										? null
										: triggerAsJson(Schema.encodeSync(Trigger)(made.trigger)),
								...(made.ended ? { ended: true } : {}),
								next: made.next,
							})),
							// and what it starts on when someone says something
							watches: (bare ? [] : board.watches.of(call.actor.by, person)).map(
								({ id, prompt, phrase, kind, paused }) => ({
									id,
									prompt,
									phrase,
									kind,
									paused,
								}),
							),
							// what it was told to do, whole: InstructionsSet writes the new words over these
							instructions: board.hosted.get(call.actor.by)?.instructions ?? "",
							// its person's other bots, where they let it set them up
							...(siblings === undefined ? {} : { siblings }),
							// its folders on their own computer, where they gave it any
							...(machineFolders.length === 0 ? {} : { machineFolders }),
							// what it costs, to its person alone: the limit is theirs to set
							...(kept === null ? {} : { spend: spendOf(call.actor.by, call.actor.at) }),
							// where its person's clock is, once kira knows: the zone to set tasks in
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
				/** a saved view's name or id: only the issues it shows */
				readonly view?: string | undefined
				/** also find coding sessions by what was said in them */
				readonly said?: boolean | undefined
				/** also find the bot's own conversations with its person by what was said in them */
				readonly conversations?: boolean | undefined
				readonly limit?: number | undefined
				readonly after?: string | undefined
				/** the issues alone, as a sheet */
				readonly format?: "csv" | undefined
				readonly channelAfter?: string | undefined
			},
			call: DoorCall,
		) => {
			const words = (given.text ?? "").trim()
			const includeChannels =
				given.after === undefined &&
				given.format === undefined &&
				given.view === undefined &&
				given.status === undefined &&
				given.project === undefined &&
				given.assignee === undefined &&
				given.delegate === undefined
			const { channelAfter } = given
			if (channelAfter !== undefined && !includeChannels) {
				throw refusal(
					"BadInput",
					"Pass channelAfter with the same search text, without after, format or issue filters.",
				)
			}
			const onlyWords = includeChannels && channelAfter === undefined
			const query = words.toLowerCase()
			const matches = includeChannels
				? channelsFor(call).filter((channel) => channel.title.toLowerCase().includes(query))
				: []
			const start =
				channelAfter === undefined
					? 0
					: matches.findIndex((channel) => channel.id === channelAfter) + 1
			if (channelAfter !== undefined && start === 0) {
				throw refusal(
					"BadInput",
					"That channel cursor is no longer in the results. Search again without channelAfter.",
				)
			}
			const channels = matches.slice(start, start + CHANNELS_FOUND)
			const saved = given.view === undefined ? undefined : viewNamed(given.view, call)
			const chosen = saved === undefined ? undefined : { ...saved.chosen }
			if (chosen !== undefined) {
				// Replace the pick before it can become an exclusion or an archived-only result.
				for (const field of ["status", "assignee", "delegate", "project", "archived"] as const) {
					if (given[field] !== undefined) {
						chosen[field] = []
					}
				}
			}
			const filter = {
				...(saved === undefined || chosen === undefined
					? {}
					: viewFilter({ ...saved, chosen }, personFor(call.actor), new Date(call.actor.at))),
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
			const csvNames = given.format === "csv" ? issueNames() : undefined
			// Only the first page has a header. The Cycle column can appear or disappear between pages.
			const csvPrefix =
				csvNames === undefined ? "" : `csv:${digestOf(issuesCsv([], [], csvNames))}:`
			if (given.after !== undefined && !given.after.startsWith(csvPrefix)) {
				throw refusal(
					"BadInput",
					"The cursor doesn't match the columns in this issue CSV. Leave it out to restart the export.",
				)
			}
			const { entries, cursor } =
				channelAfter !== undefined
					? { entries: [], cursor: null }
					: board.issues.list(
							{ ...filter, ...(words === "" ? {} : { text: words }) },
							{
								namedFirst: true,
								take: given.limit ?? (given.format === "csv" ? ROWS_IN_A_SHEET : 50),
								...(given.after === undefined
									? {}
									: { after: given.after.slice(csvPrefix.length) }),
							},
						)
			const messages = onlyWords ? messagesWith(words, call) : []
			const docs =
				onlyWords && words !== ""
					? board.docs.found(words, given.archived === true).slice(0, DOCS_FOUND)
					: []
			// rows and automations as the page's search finds them, for the same words
			const elsewhere =
				onlyWords && words !== ""
					? board.searchRowsAndAutomations(words, FOUND_ELSEWHERE, given.archived === true)
					: { rows: [], automations: [] }
			// a chat with a bot is its person's: an agent is told only of coding sessions. Asked for by
			// name, as an agent's words count as outside ones and mark whoever reads them
			const sessions =
				given.said === true && onlyWords && words !== ""
					? board.said.find(words, FOUND_ELSEWHERE, board.readerOf(call.actor), {
							of: "code",
							archived: given.archived === true,
						})
					: []
			const outsideIssue = entries.find((issue) => shownOutside("issue", issue.id, "title"))
			const answer = {
				issues: csvNames === undefined ? entries.map((issue) => summaryOf(issue, call)) : [],
				...(csvNames !== undefined
					? {
							csv: {
								text: csvPage(issuesSheet(entries, [], csvNames), given.after === undefined),
								...(outsideIssue === undefined ? {} : { outside: true as const }),
							},
						}
					: {}),
				more: cursor !== null,
				cursor: cursor === null ? null : `${csvPrefix}${cursor}`,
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
				channels: channels.map((channel) => ({
					name: channel.title,
					topic: channel.description,
					url: call.link(`/chat/${channel.id}`),
				})),
				channelCursor:
					matches.length > start + channels.length ? (channels.at(-1)?.id ?? null) : null,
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
				dashboards: onlyWords ? dashboardsFound(words, given.archived === true, call) : [],
				rows: elsewhere.rows.map((row) => ({
					id: row.id,
					title: row.title,
					table: row.table,
					tableTitle: row.tableTitle,
					...(row.cell === null ? {} : { cell: row.cell }),
					url: call.link(`/row/${row.id}`),
				})),
				automations: elsewhere.automations.map((automation) => ({
					id: automation.id,
					title: automation.title,
					url: call.link(`/automation/${automation.id}`),
				})),
				sessions: sessions.map(({ session, title, by, line, turn }): SessionHit => ({
					id: session,
					title,
					by,
					line,
					url: call.link(
						`/code/${session}${turn === null ? "" : `?turn=${encodeURIComponent(turn)}`}`,
					),
					// an agent's words are of what it read, which nobody here wrote
					...(by === "agent" ? { outside: true as const } : {}),
				})),
				conversations:
					given.conversations === true && onlyWords && words !== ""
						? conversationsFound(words, FOUND_ELSEWHERE, call)
						: [],
			}
			// a list shows titles and the found messages' words: only those can hand over outside text
			const outsideMessage = messages.find((message) => shownOutside("message", message.id, "body"))
			const outsideDoc = docs.find((doc) => shownOutside("doc", doc.id, "title"))
			const outsideTable = answer.tables.find((table) => table.outside !== undefined)
			const outsideRow = answer.rows.find((row) =>
				board.outside("row", row.id).some((field) => field !== "archived"),
			)
			const outsideSession = answer.sessions.find((session) => session.outside !== undefined)
			const outsideTalk = answer.conversations.find((talk) => talk.outside !== undefined)
			const outsideTemplate = answer.templates.find((template) => template.outside !== undefined)
			return handing(
				call,
				outsideIssue === undefined
					? (outsideMessage?.in ??
							outsideDoc?.title ??
							outsideTable?.title ??
							outsideRow?.tableTitle ??
							outsideTemplate?.name ??
							outsideSession?.title ??
							(outsideTalk === undefined ? undefined : "an earlier conversation") ??
							"a search")
					: keyOf(outsideIssue.number),
				answer,
				() =>
					outsideIssue !== undefined ||
					outsideMessage !== undefined ||
					outsideDoc !== undefined ||
					outsideTable !== undefined ||
					outsideRow !== undefined ||
					outsideTemplate !== undefined ||
					outsideSession !== undefined ||
					outsideTalk !== undefined,
			)
		},

		get: (
			given: DoorLookup & {
				/** An issue's key; `issue` is the same word the commands use for it. */
				readonly issue?: string | undefined
			},
			call: DoorCall,
			/** For a hosted session: how the host said its turn stands, read by whoever holds the board. */
			host?: HostReading,
			/** For a run on the agent service: its steps, or why they couldn't be read there. */
			steps?: StepsRead,
			/** The icons its words find, from the set whoever holds the board has loaded. */
			icons?: IconsRead,
			/** For a conversation an app started: what the agent service says of it. */
			asked?: AskedReading,
			/** The apps its words find, as the agent service lists them. */
			catalog?: CatalogRead,
		) => {
			// the commands name an issue `issue`, and act's own `key` is the retry key: get takes the
			// commands' word, and still `key`, for the clients that send it
			const { issue: named, ...rest } = given
			const given_ = { ...rest, key: named ?? rest.key }
			const found = read(given_, call, steps, icons, asked, catalog)
			return handing(
				call,
				(given_.mentions === true ? "messages that name it" : undefined) ??
					(given_.cycles === true ? "the workspace's cycles" : undefined) ??
					(given_.pulls === true ? "the open pull requests" : undefined) ??
					(given_.codes === true ? "your person's coding sessions" : undefined) ??
					(given_.library === true ? "the whiteboard library" : undefined) ??
					found.bot?.name ??
					(given_.icons === undefined ? undefined : "icons") ??
					(given_.catalog === undefined ? undefined : "the list of apps") ??
					given_.key?.toUpperCase() ??
					given_.project ??
					given_.doc ??
					found.table?.title ??
					(given_.code === undefined ? undefined : `coding session ${given_.code}`) ??
					(given_.conversation === undefined ? undefined : "an earlier conversation") ??
					(found.chat === undefined ? undefined : `what ${found.chat.bot} said`) ??
					(given_.automation === undefined ? undefined : `automation ${given_.automation}`) ??
					(given_.run === undefined ? undefined : `automation run ${given_.run}`) ??
					(given_.error === undefined ? undefined : `error ${given_.error}`) ??
					found.template?.name ??
					found.dashboard?.title ??
					(given_.question === undefined ? undefined : "a question of the workspace's records") ??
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
			refusals: RefusalTag.literals.map((tag) => refusedAtDoor(tag, REFUSALS[tag])),
		}),

		/** Runs one command. Sent again with the same key, it runs once and answers with how things are now. */
		/**
		 * A person's yes or no to a held command. On a yes the command runs
		 * once, as the agent that sent it and with the key it came with; what
		 * it held is erased either way. Any member may answer; an agent never.
		 * `link` is the digest of the secret of the public link a yes makes; `spoken`, the answer was
		 * said in a call.
		 */
		answer: (
			id: string,
			yes: boolean,
			actor: Actor,
			{ link, spoken = false }: { readonly link?: string; readonly spoken?: boolean } = {},
		): Approval => {
			personOnly("AnswerApproval", actor)
			const held = board.approvals.held(id, actor.at)
			const approval = board.approvals.get(id)
			if (approval === undefined) {
				throw refusal("NotFound")
			}
			if (spoken && !door.aloud(approval, actor)) {
				throw refusal("NotAllowedHere", ANSWER_ON_SCREEN)
			}
			if (!personsOwn(approval, actor)) {
				// it runs for that person, as them (a coding session's, or a run's that acts and spends as
				// them): the yes, and the no, are theirs
				const whose =
					board.people.list().find((each) => each.email === approval.for)?.name || approval.for
				throw refusal("NotYours", notYoursWords(approval.command, whose))
			}
			const asker = board.bots.get(approval.bot)
			if (yes && asker !== undefined && botLifeOf(asker)._tag === "Paused") {
				// the question stays: its person may resume the bot, and it is answered then
				throw refusal(
					"Paused",
					`${board.botName(approval.bot) ?? "This bot"} is paused, so nothing ran. Say yes once its person resumes it, or say no now.`,
				)
			}
			if (held.command === STEP_HELD) {
				if (yes && isRunStopping(held.input)) {
					throw refusal(
						"NotAllowedHere",
						"Its run is being stopped, so a yes would let nothing on.",
					)
				}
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
			} else if (asker?.connected !== true) {
				board.approvals.settle(
					id,
					"withdrawn",
					actor.by,
					actor.at,
					"The agent is no longer connected.",
				)
			} else if (
				board.hosted.get(approval.bot) !== undefined &&
				!board.hosted.reaches(approval.bot, emailOf(approval.for))
			) {
				// asked in the chat of someone its person shared it with, and shares it with no longer
				board.approvals.settle(
					id,
					"withdrawn",
					actor.by,
					actor.at,
					"The bot is no longer shared with the person it asked for.",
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
					code: held.session,
					askedAt: approval.askedAt,
					guest: link === undefined ? undefined : { digest: link, by: actor.by },
				}
				try {
					// What was held is read as this version reads it. A command that was renamed or
					// taken away since, or words that no longer parse, is a refusal like any other:
					// the question settles as failed, where a throw left it open to every yes.
					const command = readCommand(held.command)
					const input = readHeldInput(held.input)
					if (command._tag !== "Some" || input._tag !== "Some") {
						throw refusal("BadInput", HELD_UNREADABLE)
					}
					// asked under what its agent and its person might do then: read again as it runs
					admitCommand(command.value, call.actor, input.value, board, call.code)
					standsAsSaid(board, finders, approval, command.value, input.value, call)
					const { done } = run(command.value, input.value, call, held.key)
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
			const key = `${callerOf(call)}:${given.key ?? call.newId("issue")}`
			const ran = given.command === "DesignChange" ? undefined : board.ran(key)
			const result: Done =
				ran === undefined
					? noting(given.command, call, () => {
							// a shared bot in a teammate's chat acts for them, and never sets up what runs later
							// as its person's; nor in a chat somebody else woke, whose words it goes by
							if (PERSONS_ONLY.has(given.command) && board.hosted.isBare(call.actor)) {
								throw refusal(
									"NotYours",
									board.hosted.teammate(call.actor.by, personFor(call.actor))
										? `${board.botName(call.actor.by) ?? "This bot"} is shared with you by its person: only they set its tasks, watches and automations.`
										: "Somebody else than your person woke you here, so you work without what is theirs alone: your notes, your other conversations, your tasks and watches, and handing work on. Say so where you were asked, if it needs one of these.",
								)
							}
							if (given.command === "UndoSession" && call.actor.bare === true) {
								throw refusal(
									"NotAllowedHere",
									"Somebody else than your person woke you here, and this would undo what you did for your person today too. Undo one change at a time instead.",
								)
							}
							if (
								BOTS_IN_KIRA_ONLY.has(given.command) &&
								call.actor.kind === "agent" &&
								board.hosted.get(call.actor.by) === undefined
							) {
								// a misnamed field is told first: the agent fixes its call, then learns it may not
								decode(Acts[given.command].input, given.input)
								throw refusal(
									"NotAllowedHere",
									"Only a bot that lives in kira does this, for the person it acts for. An app connected from outside kira can't.",
								)
							}
							if (isMachineCommand(given.command) && given.key === undefined) {
								throw refusal(
									"BadInput",
									"Give act a key for this one, any words of your own: the same key sent again answers with what came of it, and never does it twice.",
								)
							}
							if (given.command === "PictureMake" && given.key === undefined) {
								throw refusal(
									"BadInput",
									"Give act a key for this one, any words of your own: a picture costs money, and the same key sent again never pays for it twice.",
								)
							}
							// the gate (Gate.ts): checks 2, 3 and 6, then what waits for a person's yes
							admitCommand(given.command, call.actor, given.input, board, call.code)
							if (
								given.command === "CodeStart" &&
								given.key === undefined &&
								call.code !== undefined
							) {
								const already = startedAlready(call.code, given.input, call)
								if (already !== undefined) {
									return already
								}
							}
							// done already and its answer lost: `run` answers from the receipt, and nobody is asked
							if (board.records.doorReceipt(key) === undefined) {
								hold(given.command, given.input, call, key)
							}
							return given.key === undefined && given.command !== "DesignChange"
								? execute(given.command, given.input, call, key)
								: run(given.command, given.input, call, key)
						})
					: replay(ran.type, ran.record, key, call)
			const answer = ((): ActAnswer => {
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
					const doc = {
						done: result.done,
						doc: docSummaryOf(findDoc(result.doc), call),
						...(result.preview === undefined ? {} : { preview: result.preview }),
						...(result.drawn === undefined ? {} : { drawn: result.drawn }),
						...(result.copies === undefined ? {} : { copies: result.copies }),
					}
					if (result.made === undefined) {
						return doc
					}
					if (result.made.length === 0) {
						return { ...doc, blocks: [] }
					}
					const blocks = new Map(
						blocksOfDoc(result.doc, call.link).map((block) => [block.id, block]),
					)
					return { ...doc, blocks: result.made.flatMap((id) => blocks.get(id) ?? []) }
				}
				return {
					done: result.done,
					...(result.issue === undefined
						? {}
						: { issue: summaryOf(findIssue(String(result.issue)), call) }),
				}
			})()
			return {
				...answer,
				...(result.message === undefined ? {} : { message: result.message }),
				...(result.base === undefined ? {} : { base: result.base }),
				...(result.chat === undefined ? {} : { chat: result.chat }),
				...(result.picture === undefined ? {} : { picture: result.picture }),
				...(result.machineAct === undefined ? {} : { machineAct: result.machineAct }),
				...(result.code === undefined ? {} : { code: result.code }),
			}
		},
	}
	const replay = (type: string, id: string, key: string, call: DoorCall): Done => {
		switch (type) {
			case "code_session":
				return { done: `${RAN_BEFORE} The session: ${call.link(`/code/${id}`)}`, code: id }
			case "automation_run":
				return { done: `${RAN_BEFORE} The run: ${id}` }
			case "automation":
				return { done: `${RAN_BEFORE} The automation: ${id}` }
			default:
				return again(whereItIs(type, id, key))
		}
	}
	/** null means the record is gone. undefined means this kind has no summary to show. */
	const whereItIs = (type: string, id: string, key = ""): WhereItIs | null | undefined => {
		switch (type) {
			case "issue": {
				const issue = board.issues.get(id)
				return issue === undefined ? null : { issue: issue.number }
			}
			case "project":
				return board.projects.get(id) === undefined ? null : { project: id }
			case "doc":
				return board.docs.get(id) === undefined ? null : { doc: id }
			case "table":
				return board.tables.get(id) === undefined ? null : { table: id }
			case "row": {
				// every row the command wrote: one, or all it added
				const row = board.tables.row(id)
				return row === undefined ? null : { table: row.table, rows: board.records.rowsUnder(key) }
			}
			case "message": {
				const message = board.messages.get(id)
				return message === undefined
					? null
					: { ...whereItIs(message.homeType, message.home), message: message.id }
			}
			case "update": {
				const project = board.projectOfUpdate(id)
				return project === undefined ? null : { project }
			}
			case "link": {
				// its first issue end, else its project
				const link = board.links.get(id)
				if (link === undefined) {
					return null
				}
				return link.sourceType === "issue" || link.targetType !== "issue"
					? whereItIs(link.sourceType, link.source)
					: whereItIs(link.targetType, link.target)
			}
			default:
				return undefined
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
			return given.commands.map((one, index) => {
				// every command makes its own ids: the call's seed, then its place. Unique while a
				// command makes at most one record of a type, as every command does today.
				const own: DoorCall = {
					...call,
					newId: (type) =>
						`${call.newId(type)}_${String(index).padStart(String(MANY).length, "0")}`,
				}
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
					...(result.success.message === undefined ? {} : { message: result.success.message }),
					...(result.success.base === undefined ? {} : { base: result.success.base }),
					...(result.success.chat === undefined ? {} : { chat: result.success.chat }),
					...(result.success.picture === undefined ? {} : { picture: result.success.picture }),
					...(result.success.code === undefined ? {} : { code: result.success.code }),
					...(result.success.rows === undefined ? {} : { rows: result.success.rows }),
					...(result.success.change === undefined ? {} : { change: result.success.change }),
					...(result.success.drawn === undefined ? {} : { drawn: result.success.drawn }),
					...(result.success.preview === undefined ? {} : { preview: result.success.preview }),
					...(result.success.copies === undefined ? {} : { copies: result.success.copies }),
				}
			})
		},
	}
}
export type Door = ReturnType<typeof makeDoor>

// A more specific conflict can require another read, such as whoami for an agent's memory.
const refusedAtDoor = (tag: RefusalTag, message: string): DoorRefused => {
	if (tag === "Changed" && message === REFUSALS.Changed) {
		return {
			refused: tag,
			reason: "Someone changed this since you last saw it. Read it again with get before retrying.",
		}
	}
	const next = NEXT_STEP.get(tag)
	return { refused: tag, reason: next === undefined ? message : `${message} ${next}` }
}

/** A door's answer, or why it refused, in words an agent can act on. */
export const answering = <A>(work: () => A): Result.Result<A, DoorRefused> => {
	try {
		return Result.succeed(work())
	} catch (error) {
		if (!isRefused(error)) {
			throw error
		}
		return Result.fail(refusedAtDoor(error.tag, error.message))
	}
}
