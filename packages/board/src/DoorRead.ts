import { botsIn } from "./BotMentions.ts"
import type { Schema } from "effect"
import type { Definition } from "./Automations.ts"
import type { EventCondition } from "./AutomationDefinition.ts"
import type { Board } from "./Board.ts"
import type { Doc } from "./Docs.ts"
import { limitWords } from "./SpendLimits.ts"
import { HOST_FIELDS } from "./Projects.ts"
import { reposOf } from "./ProjectRepos.ts"
import type { ProjectListed } from "./Projects.ts"
import type { PullRequest } from "./PullRequests.ts"
import { stateIn } from "./CodeSessions.ts"
import type { CodeSession } from "./CodeSessions.ts"
import { UNSURE_AFTER } from "./CodeWaiting.ts"
import { refusal } from "./Refused.ts"
import { labelOf } from "./ModelProviders.ts"
import { copiesOutside } from "./Repeats.ts"
import type { IssueListed } from "./Issues.ts"
import { searchTerms } from "./Issues.ts"
import { matchOffset, previewSlice } from "./DocLine.ts"
import type { IssueTemplate } from "./IssueTemplates.ts"
import type { Change } from "./Values.ts"
import type { HomeType } from "./Messages.ts"
import { emailOf } from "./People.ts"
import { personFor, systemName } from "./Values.ts"
import type {
	DocBlock,
	ActivityLine,
	ChangeLine,
	DocSummary,
	LinkLine,
	MentionLine,
	MessageHit,
	ProjectSummary,
	IssueSummary,
	DoorCall,
	CodeInFull,
	ConversationHit,
	ConversationInFull,
	PullRequestLine,
	PullsRead,
	CodesRead,
	CatalogRead,
	IconsRead,
	CyclesRead,
	LibraryRead,
	PictureAsked,
	RowsWanted,
	TemplateHit,
	CodeRunRead,
} from "./DoorSchemas.ts"
import type { DesignAsked } from "./DesignReads.ts"
import { tokensOf } from "./Canvas.ts"
import { labelIdsOf } from "./Labels.ts"
import { dayText, dayWritten } from "./FieldWords.ts"
import {
	CODES_LISTED,
	MENTION_THREAD,
	THREAD_SHOWN,
	fieldSaid,
	linkWordOf,
	runLinesOf,
	saidOf,
} from "./DoorSchemas.ts"
import type { RunWanted } from "./RunWords.ts"
import { linksWhole } from "./DocLinks.ts"
import { makeDoorDashboards } from "./DoorDashboards.ts"
import { askedAfter, askedInFull } from "./DoorAsked.ts"
import type { AskedReading } from "./DoorAsked.ts"
import { makeDoorRuns } from "./DoorRuns.ts"
import type { StepsRead } from "./DoorRuns.ts"
import type { QuestionAsked } from "./Questions.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import type { DoorTables } from "./DoorTables.ts"
import { ON_TRIAGE } from "./TriageOrder.ts"
import { shapesForDoor } from "./WhiteboardDoor.ts"
import { itemBox } from "./WhiteboardPlace.ts"

/**
 * A line's words as an agent reads them: what it did, that another change took it along, and what
 * it undid.
 */
const didOf = (line: Change, did: string): string => {
	const along = line.along === null ? did : `${did}, to match the ${line.along}`
	return line.undoes === null ? along : `${along}, undoing change ${line.undoes}`
}

const codeTool = ({ harness, agentName }: Pick<CodeSession, "harness" | "agentName">) =>
	harness === "acp" ? (agentName ?? harness) : harness

/** A model key's provider as a line of it holds it: none said when the line names no provider. */
const keyProviderOf = (value: Schema.Json): string =>
	typeof value === "object" &&
	value !== null &&
	!Array.isArray(value) &&
	"provider" in value &&
	typeof value["provider"] === "string"
		? value["provider"]
		: ""

/** What a model key's line says was done, with the provider named as the page names it. */
const modelKeySaid = (field: string, was: Schema.Json, now: Schema.Json): string => {
	const provider = labelOf(keyProviderOf(field === "created" ? now : was))
	return field === "created"
		? `set the ${provider} key`
		: field === "replaced"
			? `replaced the ${provider} key`
			: `removed the ${provider} key`
}

/** A pull request as the door says it: its checks by how they stand, and the names of those that failed. */
/** A field changed on a record other than an issue or a project, in words: `one` is the record, "a doc". */
const recordSaid = (field: string, now: Schema.Json, one: string): string => {
	const said = new Map<string, string>(
		Object.entries({
			title: `renamed ${one}`,
			body: `changed the words of ${one}`,
			canvas: `drew on ${one}`,
			latest: `saved a new version of ${one}`,
			live: `put a version of ${one} live`,
			turned_on: now === true ? `turned on ${one}` : `turned off ${one}`,
			home: `moved ${one}`,
			purged: `erased ${one} for good`,
			ended_how: `ended ${one}`,
		}),
	)
	return said.get(field) ?? `changed the ${field.replaceAll("_", " ")} of ${one}`
}

const milestoneChange = (line: Change, called: string | null) => {
	if (line.field === "name" && typeof line.was === "string") {
		return `renamed milestone ${line.was}`
	}
	const one = called === null ? "the milestone" : `milestone ${called}`
	if (line.field === "created") {
		return `created ${one}`
	}
	if (line.field === "archived") {
		return line.now === true ? `removed ${one}` : `restored ${one}`
	}
	return recordSaid(line.field, line.now, one)
}

/** Every kind a doc comes in, as an issue's or project's docs list them. */
const DOC_KINDS = ["doc", "design", "whiteboard"] as const

const pullRequestLine = ({ number, title, url, state, checks }: PullRequest): PullRequestLine => ({
	number,
	title,
	url,
	state,
	...(checks === null
		? {}
		: {
				checks: {
					state: checks.state,
					failed: checks.runs.filter((run) => run.state === "failed").map((run) => run.name),
				},
			}),
})

const ISSUES_IN_A_PROJECT = 100
/** Keep scripts, host identifiers and configuration out of activity summaries. */
const OMITTED_VALUES: ReadonlySet<string> = new Set([
	...HOST_FIELDS,
	"tools_allowed",
	"prompts",
	"setup_script",
	"copy_files",
	"checkout_paths",
	"more_repos",
	"archive_script",
	"review_looks",
	"run_script",
	"tool_servers",
])

/** Who did it, then the automation and run it was made in, as the page and a thread's messages say them. */
const viaRun = (by: string, line: Change): { readonly by: string; readonly run?: string } =>
	line.run === null
		? { by }
		: { by: `${by}, via automation ${line.run.title}, run ${line.run.number}`, run: line.run.id }

/** How many characters of a conversation one get gives. */
const CONVERSATION_PAGE = 12_000

export type DoorLookup = {
	readonly mentions?: boolean | undefined
	readonly cycles?: boolean | undefined
	readonly pulls?: boolean | undefined
	readonly codes?: boolean | undefined
	readonly library?: boolean | undefined
	/** Another of a bot's person's bots, for one that may set them up: its name or id. */
	readonly bot?: string | undefined
	readonly icons?: string | undefined
	/** Words of an app's name, to find it in the agent service's list. */
	readonly catalog?: string | undefined
	readonly key?: string | undefined
	readonly project?: string | undefined
	readonly beforeMessage?: string | undefined
	readonly channel?: string | undefined
	readonly doc?: string | undefined
	readonly table?: string | undefined
	readonly code?: string | undefined
	readonly conversation?: string | undefined
	/** A conversation the caller started with a bot; `wait` is the server's, which reads the agent service. */
	readonly chat?: string | undefined
	readonly wait?: number | undefined
	readonly automation?: string | undefined
	readonly run?: string | undefined
	readonly runs?: boolean | undefined
	readonly error?: string | undefined
	readonly template?: string | undefined
	/** A dashboard's title or id. */
	readonly dashboard?: string | undefined
	/** What to count, as a dashboard's chart asks it. */
	readonly question?: QuestionAsked | undefined
	readonly offset?: number | undefined
	readonly picture?: PictureAsked | undefined
	readonly read?: DesignAsked | undefined
} & RowsWanted

/** What get reads by, each field with what it names: said whenever a call names none of them. */
export const GET_TAKES =
	"key (an issue's key, such as KIR-12), project (a project's name), channel (a channel's name), doc (a doc's id), table (a table's id), code (a coding session's id), codes: true (your person's coding sessions), conversation (an earlier conversation of yours), chat (a conversation you started with BotAsk), automation (an automation's id), run (an automation run's id), template (an issue template's name or id), dashboard (a dashboard's title or id), question (what to count, as a dashboard's chart asks), mentions: true (the messages that name you), cycles: true (the cycles work is planned into), pulls: true (the open pull requests), library: true (the whiteboard library), bot (another of your person's bots, if they let you set those up), icons (words an icon is found by) or catalog (words of an app's name)"

export const projectSummaryOf = (project: ProjectListed, call: DoorCall): ProjectSummary => ({
	name: project.title,
	status: project.status,
	priority: project.priority,
	lead: project.lead,
	start: dayText(project.start),
	target: dayText(project.target),
	archived: project.archived,
	progress: { done: project.done, total: project.issues },
	health: null,
	url: call.link(`/project/${project.id}`),
})

/** Who said it, as the bot reading it hears: its own words are "you". */
const saidBy = (by: "person" | "agent") => (by === "agent" ? "you" : by)

/** How a run stands, as the board knows it; its lines and ports are its machine's to tell. */
const runRead = ({ state, stopping }: Pick<RunWanted, "state" | "stopping">): CodeRunRead => {
	if (state._tag === "Over") {
		return {
			state: "over",
			exit: state.code,
			...(state.output === "" ? {} : { lines: runLinesOf(state.output.split("\n")) }),
		}
	}
	if (stopping) {
		return { state: "stopping" }
	}
	switch (state._tag) {
		case "Sent": {
			return { state: "starting" }
		}
		case "Asks": {
			return { state: "asks" }
		}
		case "Going": {
			return { state: "running" }
		}
	}
}

/** What the door answers when it is read: an issue, a project or a doc in full, with its thread, activity and links. */
export const makeDoorRead = (board: Board, finders: DoorFinders, tables: DoorTables) => {
	const runs = makeDoorRuns(board)
	const dashboards = makeDoorDashboards(board)
	const {
		keyOf,
		keyOfIssue,
		findIssue,
		findProject,
		findChannel,

		findDoc,
	} = finders
	/**
	 * Whose conversations a bot that lives in kira may look up: its own, with the person it acts for
	 * now, and nobody else's. None in an automation's run, whose steps every member reads, nor in a
	 * chat that somebody else than its person woke.
	 */
	const ownTalk = ({ actor }: DoorCall) =>
		actor.kind !== "agent" ||
		actor.run !== undefined ||
		actor.bare === true ||
		board.hosted.get(actor.by) === undefined
			? undefined
			: { bot: actor.by, person: emailOf(personFor(actor)) }
	const conversationsFound = (
		words: string,
		take: number,
		call: DoorCall,
	): ReadonlyArray<ConversationHit> => {
		const own = ownTalk(call)
		return own === undefined
			? []
			: board.said.findOwn(words, take, own).map(({ session, by, at, outside, ...hit }) => ({
					id: session,
					...hit,
					by: saidBy(by),
					at: new Date(at).toISOString(),
					...(outside ? { outside } : {}),
				}))
	}
	const conversationOf = (
		id: string,
		after: string | undefined,
		call: DoorCall,
	): ConversationInFull => {
		const own = ownTalk(call)
		const found =
			own === undefined ? undefined : board.said.readOwn(id, own, CONVERSATION_PAGE, after)
		if (found === undefined) {
			throw refusal(
				"NotFound",
				"You have no conversation with that id and place with the person you act for. Search with conversations: true finds yours.",
			)
		}
		return {
			id,
			title: found.title,
			said: found.lines.map(({ by, at, text }) => ({
				by: saidBy(by),
				at: new Date(at).toISOString(),
				text,
			})),
			cursor: found.next,
			...(found.outside ? { outside: true } : {}),
		}
	}
	const summaryOf = (issue: IssueListed, call: DoorCall): IssueSummary => ({
		key: keyOf(issue.number),
		title: issue.title,
		status: issue.status,
		priority: issue.priority,
		assignee: issue.assignee,
		project: issue.projectTitle,
		duplicateOf: keyOfIssue(issue.original),
		parent: keyOfIssue(issue.parent),
		// a disconnected agent's name, as it was
		delegate: issue.delegate === null ? null : (board.botName(issue.delegate) ?? null),
		// an archived label still shows where it stays
		labels: issue.labels.flatMap((id) => {
			const name = board.labels.get(id)?.name
			return name === undefined ? [] : [name]
		}),
		due: dayText(issue.due),
		estimate: issue.estimate,
		milestone:
			issue.milestone === null ? null : (board.milestones.get(issue.milestone)?.name ?? null),
		cycle: issue.cycle === null ? null : (board.cycles.get(issue.cycle)?.name ?? null),
		archived: issue.archived,
		updatedAt: new Date(issue.updatedAt).toISOString(),
		url: call.link(`/issue/${keyOf(issue.number)}`),
	})
	/** Who wrote or did something, as the app names them: a member, or a contact an import met. */
	const namer = () => {
		const people = board.people.everyone(0)
		const counts = new Map<string, number>()
		for (const person of people) {
			const key = person.name.trim().toLowerCase()
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
		const names = new Map(
			people.map(({ email, name }) => [
				email,
				counts.get(name.trim().toLowerCase()) === 1 ? name : email,
			]),
		)
		return (author: string) => names.get(author) ?? board.contacts.get(author)?.name ?? author
	}
	/** Who did something, as the app names them: "Ada", or "Ada via Claude". */
	const actors = () => {
		const nameOf = namer()
		return (line: Change) => {
			if (line.kind === "system") {
				return systemName(line.by)
			}
			const person = nameOf(personFor(line))
			const via = line.kind === "agent" ? board.botName(line.by) : undefined
			return via === undefined ? person : `${person} via ${via}`
		}
	}
	/**
	 * Messages with these words, newest first, named as threads name people: only what the agent's
	 * person may read, so a direct conversation's only for one of its members.
	 */
	const messagesWith = (words: string, call: DoorCall): ReadonlyArray<MessageHit> => {
		const reader = board.readerOf(call.actor)
		const nameOf = namer()
		const terms = searchTerms(words)
		const preview = (body: string) => {
			if (body.length <= 300) {
				return body
			}
			// Leave room for an ellipsis on each side.
			const from = Math.max(0, Math.min(matchOffset(body, terms) - 100, body.length - 298))
			return previewSlice(body, from, from + 298)
		}
		// an agent's search is as it was: messages on a record that stands
		return board.messages.find(words, 50, reader, undefined, "active").map((message) => {
			const direct = message.homeType === "channel" ? board.channels.get(message.home) : undefined
			const person = nameOf(message.author)
			const via = message.by === message.author ? undefined : board.botName(message.by)
			const issue = message.homeNumber === null ? null : keyOf(message.homeNumber)
			const home = encodeURIComponent(message.home)
			const page =
				message.homeType === "channel"
					? `/chat/${home}?thread=${encodeURIComponent(message.id)}`
					: issue === null
						? `/${message.homeKind ?? message.homeType}/${home}`
						: `/issue/${issue}`
			return {
				in:
					direct?.direct === true
						? `a direct conversation with ${
								direct.members
									.filter((each) => each !== reader)
									.map(nameOf)
									.join(", ") || "nobody else"
							}`
						: message.homeType === "channel"
							? `# ${message.homeTitle}`
							: (issue ?? message.homeTitle),
				homeType: message.homeType,
				home: message.home,
				url: call.link(`${page}#message-${message.id}`),
				id: message.id,
				by: via === undefined ? person : `${person} via ${via}`,
				said: preview(message.body),
				at: new Date(message.createdAt).toISOString(),
			}
		})
	}
	/** A record's newest messages, oldest first, named as activity names people. */
	/** Whether a text field a list shows of a record was written from outside. */
	const shownOutside = (
		type: "issue" | "project" | "message" | "doc" | "code_session",
		id: string,
		field: string,
	) => board.outside(type, id).some((each) => each === field || each === "created")
	const outsideOf = (type: "issue" | "project" | "doc", id: string, reader?: string) => {
		const own = board.outside(type, id).filter((field) => field !== "archived")
		// a bot's memory is its own words to everyone else, as an untrusted bot's are
		const fields =
			type === "doc" &&
			reader !== undefined &&
			!own.includes("body") &&
			board.docs.bornOutside(id, reader)
				? [...own, "body"]
				: own
		return fields.length === 0 ? {} : { outside: fields }
	}
	/** The live project a channel is about, by its name; nothing for none, or one put away. */
	const aboutOf = (project: string | null) => {
		const found = project === null ? undefined : board.projects.get(project)
		return found === undefined || found.archived ? {} : { project: found.title }
	}
	/** The bots a message's words name by id, with their names; nothing when it names none. */
	const botsNamed = (body: string) => {
		const named = botsIn(body).flatMap((id) => {
			const name = board.botName(id)
			return name === undefined ? [] : [{ id, name }]
		})
		return named.length === 0 ? {} : { bots: named }
	}

	const threadOf = (
		type: "issue" | "project" | "channel" | "doc",
		id: string,
		beforeMessage: string | undefined,
	) => {
		// a doc's comment quotes the doc: when an untrusted agent wrote the body, so are the quoted words
		const quoteOutside = type === "doc" && shownOutside("doc", id, "body")
		const nameOf = namer()
		const recent = board.messages.thread(type, id, THREAD_SHOWN + 1, beforeMessage)
		const drawn = type === "doc" && board.docs.get(id)?.kind !== "doc"
		const shown = recent.slice(-THREAD_SHOWN)
		const runs = board.madeInRuns(
			"message",
			shown.map((message) => message.id),
		)
		const pinned =
			type === "channel"
				? board.pins.pinnedAmong(shown.map((message) => message.id))
				: new Map<string, string>()
		return {
			thread: shown.map((message) => {
				const person = nameOf(message.author)
				const via = message.by === message.author ? undefined : board.botName(message.by)
				const run = runs.get(message.id)
				const by = via === undefined ? person : `${person} via ${via}`
				return {
					id: message.id,
					replyTo: message.parent,
					by: run === undefined ? by : `${by}, via automation ${run.title}, run ${run.number}`,
					body: message.archived ? null : message.body,
					...(message.archived ? {} : botsNamed(message.body)),
					...(run === undefined ? {} : { run: run.id }),
					edited: message.editedAt !== null,
					at: new Date(message.createdAt).toISOString(),
					...(board.outside("message", message.id).some((field) => field !== "archived")
						? { outside: true }
						: {}),
					...(message.spot === null
						? {}
						: {
								quote: message.spot.quote,
								...(quoteOutside ? { quoteOutside: true } : {}),
								// on a design or a whiteboard, what it is pinned to: a layer or shape, or a point
								...(drawn && message.spot.item !== undefined ? { layer: message.spot.item } : {}),
								...(message.spot.place === undefined ? {} : { pin: message.spot.place }),
							}),
					...(message.resolved ? { resolved: true } : {}),
					...(pinned.has(message.id) ? { pinned: true as const } : {}),
				}
			}),
			moreMessages: recent.length > THREAD_SHOWN,
		}
	}
	/** The table a change is in, by its name. */
	const tableOf = ({ type, record }: Change): string => {
		const id = type === "table" ? record : board.tables.row(record)?.table
		return (id === undefined ? undefined : board.tables.get(id)?.title) ?? type
	}
	/** A record's name as its history last says it: what it was made with, or renamed to; kept once it is gone. */
	const nameInHistory = (type: string, id: string): string | undefined => {
		for (const line of [...board.history(type, id)].reverse()) {
			if (line.field === "name" && typeof line.now === "string") {
				return line.now
			}
			if (line.field === "created") {
				const made = line.now
				const name =
					typeof made === "object" && made !== null && "name" in made ? made["name"] : undefined
				return typeof name === "string" ? name : undefined
			}
		}
		return undefined
	}
	/** A milestone as the commands take it: its name, after its project's while that is here. */
	const milestoneSaid = (id: string): string | undefined => {
		const milestone = board.milestones.get(id)
		const name = milestone?.name ?? nameInHistory("milestone", id)
		const project =
			milestone === undefined ? undefined : board.projects.get(milestone.project)?.title
		return name === undefined || project === undefined ? name : `${project} › ${name}`
	}
	/** A record that is neither an issue, a project nor a table's, named as get finds it. */
	const nameOf = ({ type, record }: Change): string | undefined => {
		if (type === "milestone") {
			return milestoneSaid(record)
		}
		if (type === "cycle") {
			return board.cycles.get(record)?.name ?? nameInHistory("cycle", record)
		}
		if (type === "template") {
			return nameInHistory("template", record)
		}
		if (type === "doc") {
			return board.docs.get(record)?.title
		}
		if (type === "automation") {
			return board.automations.get(record)?.title
		}
		if (type === "channel") {
			const channel = board.channels.get(record)
			return channel === undefined ? undefined : `# ${channel.title}`
		}
		if (type === "file") {
			return board.files.get(record)?.name
		}
		if (type === "message") {
			const message = board.messages.get(record)
			return message === undefined ? undefined : whereOf(message)?.in
		}
		return undefined
	}
	/**
	 * What a change's old or new value says, named as the commands take it: a project, a milestone,
	 * labels and issues by name or key, a day as a day; null for a long text, or none. `words`: a
	 * description's words, which only the activity read asks for.
	 */
	const valueSaid = (
		field: string,
		value: Schema.Json,
		words: "Said" | "Left" = "Said",
	): string | null => {
		// a long text: that it changed is said, not what it was
		if (
			value === null ||
			typeof value === "object" ||
			OMITTED_VALUES.has(field) ||
			(field === "description" && words === "Left")
		) {
			return null
		}
		if (field === "spend_limit" && typeof value === "number") {
			return limitWords(value)
		}
		if (field === "project" && typeof value === "string") {
			return board.projects.get(value)?.title ?? value
		}
		if ((field === "start" || field === "target" || field === "due") && typeof value === "number") {
			return dayText(value)
		}
		if ((field === "original" || field === "parent") && typeof value === "string") {
			return keyOfIssue(value) ?? value
		}
		// a milestone by its name, as the commands take it
		if (field === "milestone" && typeof value === "string") {
			return board.milestones.get(value)?.name ?? nameInHistory("milestone", value) ?? value
		}
		if (field === "cycle" && typeof value === "string") {
			return board.cycles.get(value)?.name ?? nameInHistory("cycle", value) ?? value
		}
		// labels by their names, as the commands take them: never the ids an agent can't read back
		if (field === "labels" && typeof value === "string") {
			const names = labelIdsOf(value).map((id) => board.labels.get(id)?.name ?? id)
			return names.length === 0 ? null : names.join(", ")
		}
		return String(value)
	}
	const labelName = (id: string) => board.labels.get(id)?.name ?? id
	/** A condition on a label as the door says it: by the label's name now, as it was written. */
	const labelNamed = (condition: EventCondition): EventCondition => {
		if (condition.field !== "labels") {
			return condition
		}
		if ("has" in condition) {
			return { field: condition.field, has: labelName(condition.has) }
		}
		if ("hasNot" in condition) {
			return { field: condition.field, hasNot: labelName(condition.hasNot) }
		}
		return condition
	}
	/** A definition with each label its issue trigger's conditions name said by name, as it is saved. */
	const labelsNamed = (definition: Definition): Definition => {
		const { trigger } = definition
		if (
			(trigger.kind !== "event" && trigger.kind !== "date") ||
			trigger.on !== "issue" ||
			(trigger.conditions === undefined && trigger.any === undefined)
		) {
			return definition
		}
		return {
			...definition,
			trigger: {
				...trigger,
				...(trigger.conditions === undefined
					? {}
					: { conditions: trigger.conditions.map(labelNamed) }),
				...(trigger.any === undefined ? {} : { any: trigger.any.map(labelNamed) }),
			},
		}
	}
	const changeLine = (line: Change): ChangeLine => {
		const who = actors()
		const kind = line.type === "issue" || line.type === "project" ? line.type : null
		const word =
			line.type === "doc"
				? (board.docs.get(line.record)?.kind ?? "doc")
				: line.type.replaceAll("_", " ")
		const one = `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`
		const on =
			line.type === "issue"
				? (keyOfIssue(line.record) ?? "an issue")
				: line.type === "project"
					? (board.projects.get(line.record)?.title ?? "a project")
					: line.type === "table" || line.type === "row"
						? tableOf(line)
						: (nameOf(line) ?? word)
		const did =
			line.type === "model_key"
				? modelKeySaid(line.field, line.was, line.now)
				: line.field === "created"
					? kind === "issue"
						? "filed the issue"
						: kind === "project"
							? "created the project"
							: `added ${one}`
					: line.field === "archived"
						? line.now === null
							? // erased since: the line no longer holds which of the two it was
								`archived or restored ${kind !== null ? "it" : one}`
							: line.now === true
								? kind !== null
									? "archived it"
									: line.type === "message"
										? `removed ${one}`
										: `archived ${one}`
								: kind !== null
									? "restored it"
									: line.type === "message"
										? `put back ${one}`
										: `restored ${one}`
						: kind === null
							? recordSaid(line.field, line.now, one)
							: fieldSaid(line.field, line.now)
		const plain = (value: Schema.Json): string | null =>
			kind === null ? null : valueSaid(line.field, value)
		const bare = line.field === "created" || line.field === "archived"
		return {
			change: line.seq,
			...viaRun(who(line), line),
			did: didOf(line, did),
			from: bare ? null : plain(line.was),
			to: bare ? null : plain(line.now),
			at: new Date(line.at).toISOString(),
			on,
			outside: line.outside,
		}
	}
	/**
	 * A record's lines of what changed. `words`: a description's old and new words, which only the
	 * activity read asks for; get says that it changed, beside the description it already holds.
	 */
	const activityLine = (type: "issue" | "project", id: string, words: "Said" | "Left") => {
		const who = actors()
		const said = (line: Change): string =>
			line.field === "created"
				? type === "issue"
					? "filed the issue"
					: "created the project"
				: line.field === "archived"
					? line.now === true
						? "archived it"
						: "restored it"
					: fieldSaid(line.field, line.now)
		// a link's lines name the other end through the link, which history doesn't hold
		const links = board.links.of(type, id)
		const linkSaid = (line: Change) => {
			const link = links.find((each) => each.id === line.record)
			const other =
				link === undefined
					? "a record"
					: link.other.number === null
						? link.other.title
						: keyOf(link.other.number)
			const what = link === undefined ? "link" : `${linkWordOf(link)} ${other}`
			return line.field === "archived" && line.now === true
				? `unlinked: ${what}`
				: `linked: ${what}`
		}
		return (line: Change & { readonly called: string | null }): ActivityLine => {
			const did =
				line.type === "milestone"
					? milestoneChange(line, line.called)
					: line.type === "link"
						? linkSaid(line)
						: said(line)
			const bare = line.type === "link" || line.field === "created" || line.field === "archived"
			return {
				change: line.seq,
				...viaRun(who(line), line),
				did: didOf(line, did),
				from: bare ? null : valueSaid(line.field, line.was, words),
				to: bare ? null : valueSaid(line.field, line.now, words),
				at: new Date(line.at).toISOString(),
			}
		}
	}

	/** What get shows of what happened: the newest lines, and whether there were more. */
	const newestOf = (type: "issue" | "project", id: string) => {
		const { history, earlier } = board.activityPage(type, id, null, "with milestones")
		return {
			activity: history.map(activityLine(type, id, "Left")),
			...(earlier === null ? {} : { moreActivity: true as const }),
		}
	}

	/** A record's links that are on, named as IssueLink names them. */
	/** The files and the other apps' things on a record. */
	const onIt = (type: "issue" | "project", id: string) => ({
		files: board.files.of(type, id).map(({ name, kind, size }) => ({ name, kind, size })),
		attachments: board.attachments
			.of(type, id)
			.map(({ title, address, app }) => ({ title, address, app })),
		docs: DOC_KINDS.flatMap((kind) =>
			board.docs
				.list({ kind, ...(type === "issue" ? { issue: id } : { project: id }) })
				.filter((doc) => (type === "issue" ? doc.home === `issue:${id}` : doc.home === null))
				.map((doc) => ({ id: doc.id, kind, title: doc.title })),
		),
	})
	const linksOf = (type: "issue" | "project", id: string): ReadonlyArray<LinkLine> =>
		board.links.of(type, id).flatMap((link) =>
			link.on
				? [
						{
							kind: linkWordOf(link),
							to: link.other.number === null ? link.other.title : keyOf(link.other.number),
							archived: link.other.archived,
						},
					]
				: [],
		)
	const projectById = (id: string, call: DoorCall): ProjectSummary => {
		const [project] = board.projects.list({ ids: [id], archived: true }, { take: 1 }).entries
		if (project === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		return projectSummaryOf(project, call)
	}

	/** A doc's blocks in order, each as the markdown it writes, its links to this app whole. */
	const blocksOfDoc = (id: string, link: (path: string) => string): ReadonlyArray<DocBlock> =>
		board.docs
			.blocks(id)
			.map((item) => ({ id: item.id, markdown: linksWhole(tables.namedIn(item.content), link) }))

	/** A doc's suggestions with a change still open, for the answer of get; nothing when none. */
	/** A whiteboard's shapes as a read answers them: the first of them, and how many more. */
	const shapesOf = (id: string) => {
		const { shapes, more } = shapesForDoor(board.whiteboards.read(id).shapes)
		return { shapes, ...(more > 0 ? { moreShapes: more } : {}) }
	}
	const suggestionsOf = (id: string) => {
		const open = board.suggestions.forDoc(id).filter((each) => each.state === "open")
		return open.length === 0
			? {}
			: {
					suggestions: open.map((each) => ({
						id: each.id,
						summary: each.summary,
						by: board.botName(each.by) ?? each.by,
						hunks: each.hunks.map(({ i, action, block, was, markdown, state }) => ({
							hunk: i + 1,
							action,
							block,
							was,
							markdown,
							state,
						})),
					})),
				}
	}

	const docSummaryOf = (doc: Doc, call: DoorCall): DocSummary => ({
		id: doc.id,
		kind: doc.kind,
		title: doc.title,
		project: doc.project === null ? null : (board.projects.get(doc.project)?.title ?? null),
		issue:
			doc.home?.startsWith("issue:") === true ? keyOfIssue(doc.home.slice("issue:".length)) : null,
		under: doc.home?.startsWith("doc:") === true ? doc.home.slice(4) : null,
		archived: doc.archived || doc.hidden,
		base: doc.body,
		// answered by the rule the board refuses by, so it never says yes where a write is refused
		...(doc.kind === "doc" ? { writable: board.docs.writable(doc.id, call.actor) } : {}),
		updatedAt: new Date(doc.updatedAt).toISOString(),
		url: call.link(`/${doc.kind}/${doc.id}`),
	})

	/** Where a message was said, by name and by its page's path; undefined once that is gone. */
	const whereOf = (message: {
		readonly homeType: HomeType
		readonly home: string
	}): { readonly in: string; readonly path: string } | undefined => {
		if (message.homeType === "channel") {
			const channel = board.channels.get(message.home)
			return channel === undefined
				? undefined
				: { in: `# ${channel.title}`, path: `/chat/${channel.id}` }
		}
		if (message.homeType === "doc") {
			const doc = board.docs.get(message.home)
			return doc === undefined ? undefined : { in: doc.title, path: `/doc/${doc.id}` }
		}
		if (message.homeType === "row") {
			const row = board.tables.row(message.home)
			const table = row === undefined ? undefined : board.tables.get(row.table)
			return row === undefined || table === undefined
				? undefined
				: { in: `a row of ${table.title}`, path: `/row/${row.id}` }
		}
		if (message.homeType === "issue") {
			const key = keyOfIssue(message.home)
			return key === null ? undefined : { in: key, path: `/issue/${key}` }
		}
		const project = board.projects.get(message.home)
		return project === undefined ? undefined : { in: project.title, path: `/project/${project.id}` }
	}
	/** Where a message was said, as the door names it and as a person opens it; undefined once that is gone. */
	const placeOf = (
		message: { readonly homeType: HomeType; readonly home: string },
		call: Pick<DoorCall, "link">,
	): { readonly in: string; readonly url: string } | undefined => {
		const where = whereOf(message)
		return where === undefined ? undefined : { in: where.in, url: call.link(where.path) }
	}
	/**
	 * Who asked an agent for something in a message, and where, as that
	 * message stands now: read each time, never kept, and never the agent's
	 * own account of it. Undefined once the message is purged.
	 */
	const askedOf = (id: string, call: Pick<DoorCall, "link">) => {
		const message = board.messages.get(id)
		if (message === undefined) {
			return undefined
		}
		const person = namer()(message.author)
		const via = message.by === message.author ? undefined : board.botName(message.by)
		const place = placeOf(message, call)
		const by = via === undefined ? person : `${person} via ${via}`
		// the message's own mark: from outside, or written by an agent its person doesn't trust
		const outside = board.outside("message", message.id).some((field) => field !== "archived")
		return {
			by,
			place,
			// what follows "Asked by": a retraction since is said, so a yes is given knowing it
			words: `${by}${place === undefined ? "" : ` in ${place.in}`}${
				outside ? " (from outside)" : ""
			}${message.archived ? " (since retracted)" : ""}`,
		}
	}
	/**
	 * The messages that name the agent calling, oldest first, marked read as
	 * they are handed over. One whose message or place is gone by now is
	 * skipped, and stays read: it never holds back the ones behind it.
	 */
	/** A channel's listener, by the name its app gives itself, while it is one. */
	const listenerOf = (bot: string | null) => {
		const name = bot === null ? undefined : board.botName(bot)
		return name === undefined ? {} : { listener: name }
	}

	const mentionsOf = (call: DoorCall) => {
		const { mentions, more } = board.botMentions.read(call.actor)
		const nameOf = namer()
		const byOf = (message: { readonly by: string; readonly author: string }): string => {
			const person = nameOf(message.author)
			const via = message.by === message.author ? undefined : board.botName(message.by)
			return via === undefined ? person : `${person} via ${via}`
		}
		// the message's own mark: from outside, or written by an agent its person doesn't trust
		const markOf = (id: string) =>
			board.outside("message", id).some((field) => field !== "archived") ? { outside: true } : {}
		/** What a reply answers: a yes in a thread says little without it. */
		const before = (message: { readonly id: string; readonly parent: string | null }) => {
			if (message.parent === null) {
				return {}
			}
			const all = board.messages.withReplies(message.parent)
			const at = all.findIndex(({ id }) => id === message.id)
			const earlier = all.slice(0, Math.max(at, 0)).filter(({ archived }) => !archived)
			const shown =
				earlier.length <= MENTION_THREAD
					? earlier
					: [...earlier.slice(0, 1), ...earlier.slice(1 - MENTION_THREAD)]
			return {
				thread: shown.map((each) => ({ by: byOf(each), said: each.body, ...markOf(each.id) })),
			}
		}
		return {
			messages: mentions.flatMap((mention): ReadonlyArray<MentionLine> => {
				const message = board.messages.get(mention.message)
				const place = message === undefined ? undefined : placeOf(message, call)
				if (message === undefined || message.archived || place === undefined) {
					return []
				}
				return [
					{
						id: message.id,
						in: place.in,
						replyTo: message.parent,
						by: byOf(message),
						said: message.body,
						...before(message),
						...botsNamed(message.body),
						at: new Date(message.createdAt).toISOString(),
						url: place.url,
						// it named nobody: this agent heard it as its channel's listener
						...(botsIn(message.body).includes(call.actor.by) ? {} : { listening: true }),
						...markOf(message.id),
					},
				]
			}),
			more,
		}
	}

	/** The workspace's cycles, as the door lists them. */
	const cyclesOf = (): CyclesRead =>
		board.cycles.list().map((cycle) => ({
			name: cycle.name,
			start: dayWritten(cycle.start),
			end: dayWritten(cycle.end),
			closed: cycle.closed,
			progress: { done: cycle.done, total: cycle.issues },
			points: { done: cycle.pointsDone, total: cycle.points },
		}))

	/** The open pull requests, as the door lists them. */
	const pullsOf = (after?: string): PullsRead => {
		const { open, more, cursor } = board.pullRequests.listed(after)
		return {
			open: open.map(({ pullRequest, author, from, fixes }) => ({
				...pullRequestLine(pullRequest),
				repo: pullRequest.repo,
				...(author === null ? {} : { author }),
				...(from === null ? {} : { code: from.id }),
				fixes: fixes.map((issue) => keyOf(issue.number)),
			})),
			more,
			...(cursor === undefined ? {} : { cursor }),
			outside: true,
		}
	}

	/** Whether something said to a session is not with its agent yet, and what it waits for. */
	const unreadIn = (session: string, call: DoorCall) => {
		// Only the first can go by itself. A held or uncertain message blocks the rest.
		const [first] = board.codeWaiting.list(session, call.actor)
		const goes =
			first !== undefined &&
			(first.sendingAt === null
				? first.state === "Waiting"
				: call.actor.at - first.sendingAt < UNSURE_AFTER)
		return goes || board.code.isUnsaid(session)
			? { unread: "waits" as const }
			: first !== undefined
				? { unread: "held" as const }
				: {}
	}

	/** The coding sessions of the person an agent acts for, as the door lists them: nobody else's. */
	const codesOf = (call: DoorCall): CodesRead => {
		const owner = personFor(call.actor)
		const machines = new Map(
			board.machines.of(owner, { revoked: true }).map(({ id, name }) => [id, name]),
		)
		const { entries, cursor } = board.code.list(owner, {}, { take: CODES_LISTED })
		return {
			sessions: entries.map((session) => {
				const project =
					session.project === null ? undefined : board.projects.get(session.project)?.title
				return {
					id: session.id,
					title: session.title,
					state: stateIn(session.life),
					...unreadIn(session.id, call),
					machine: session.machine === null ? null : (machines.get(session.machine) ?? null),
					tool: codeTool(session),
					...(project === undefined ? {} : { project }),
					startedAt: new Date(session.createdAt).toISOString(),
					url: call.link(`/code/${session.id}`),
					...(shownOutside("code_session", session.id, "title") ? { outside: true as const } : {}),
				}
			}),
			more: cursor !== null,
		}
	}

	/** The whiteboard library, as the door lists it. */
	const libraryOf = (): LibraryRead =>
		board.whiteboardItems.list().map((item) => {
			const { w, h } = itemBox(item.shapes)
			return {
				id: item.id,
				name: item.name,
				w,
				h,
				shapes: item.shapes.length,
				...(board.whiteboardItems.outside(item) ? { outside: true as const } : {}),
			}
		})

	/** An issue or a project in full: what `get` answers with. */
	/** A template as a search lists it and get reads it: labels and project by name, outside words marked. */
	const templateHitOf = ({
		id,
		name,
		title,
		description,
		status,
		priority,
		estimate,
		labels,
		assignee,
		assigneeOnTriage,
		project,
	}: IssueTemplate): TemplateHit => {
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
			...(assigneeOnTriage ? { assignee: ON_TRIAGE } : assignee === undefined ? {} : { assignee }),
			...(project === undefined
				? {}
				: { project: project === null ? null : (board.projects.get(project)?.title ?? null) }),
			...(outside.length === 0 ? {} : { outside }),
		}
	}
	const read = (
		given: DoorLookup,
		call: DoorCall,
		/** For a run on the agent service: its steps, or why they couldn't be read there. */
		steps?: StepsRead,
		/** The icons its words find, from the set whoever holds the board has loaded. */
		icons?: IconsRead,
		/** For a conversation an app started: what the agent service says of it, undefined if it can't be read. */
		asked?: AskedReading,
		/** The apps its words find, as the agent service lists them. */
		catalog?: CatalogRead,
	) => {
		const subjects = [
			given.template,
			given.dashboard,
			given.question,
			given.table,
			given.key,
			given.project,
			given.channel,
			given.doc,
			given.code,
			given.conversation,
			given.chat,
			given.automation,
			given.run,
			given.mentions === true ? "mentions" : undefined,
			given.cycles === true ? "cycles" : undefined,
			given.pulls === true ? "pulls" : undefined,
			given.codes === true ? "codes" : undefined,
			given.library === true ? "library" : undefined,
			given.bot === undefined ? undefined : "bot",
			given.icons === undefined ? undefined : "icons",
			given.catalog === undefined ? undefined : "catalog",
		].filter((subject) => subject !== undefined)
		if (subjects.length > 1) {
			throw refusal(
				"BadInput",
				`Read one thing at a time: ${GET_TAKES}. This call named ${subjects.length}.`,
			)
		}
		if (
			given.beforeMessage !== undefined &&
			(given.read !== undefined ||
				given.picture !== undefined ||
				(given.key === undefined &&
					given.project === undefined &&
					given.doc === undefined &&
					given.channel === undefined))
		) {
			throw refusal("BadInput", "Use beforeMessage with an issue, project, channel or full doc.")
		}
		if (given.template !== undefined) {
			const found = board.issueTemplates.named(given.template)
			const [one, ...more] = found
			if (one === undefined) {
				throw refusal("NotFound", "There's no such template. Search lists them.")
			}
			if (more.length > 0) {
				throw refusal(
					"BadInput",
					`${found.length} templates are named ${given.template}. Name one by its id: ${found.map((template) => template.id).join(", ")}.`,
				)
			}
			return { template: templateHitOf(one) }
		}
		if (given.table !== undefined) {
			return { table: tables.read(given.table, given, call) }
		}
		if (
			given.conversation !== undefined &&
			given.filter === undefined &&
			given.sort === undefined
		) {
			return { conversation: conversationOf(given.conversation, given.after, call) }
		}
		if (given.chat !== undefined && given.filter === undefined && given.sort === undefined) {
			return {
				chat: askedInFull(
					board.botAsks.get(given.chat, call.actor),
					asked,
					askedAfter(given.after),
					call.link,
				),
			}
		}
		if (given.wait !== undefined) {
			throw refusal("BadInput", "wait is for a conversation you started: send its id as chat.")
		}
		if (
			given.filter !== undefined ||
			given.sort !== undefined ||
			given.limit !== undefined ||
			(given.after !== undefined && given.pulls !== true) ||
			given.format !== undefined
		) {
			throw refusal(
				"BadInput",
				"filter, sort, limit, after and format are for a table: send its id as table.",
			)
		}
		if (given.read !== undefined) {
			if (given.picture !== undefined) {
				throw refusal("BadInput", "Send read or picture, one at a time.")
			}
			if (given.doc === undefined) {
				throw refusal("BadInput", "read is of a design: send the design's id as doc.")
			}
			const doc = findDoc(given.doc)
			if (doc.kind !== "design") {
				throw refusal("NotAllowedHere", "read is of a design: get with doc alone reads this.")
			}
			// what was asked is answered beside this by the server: some of it only an open page knows
			return {
				design: {
					id: doc.id,
					title: doc.title,
					url: call.link(`/design/${doc.id}`),
					origin: call.link("/").replace(/\/$/u, ""),
					...outsideOf("doc", doc.id, call.actor.by),
				},
			}
		}
		if (given.picture !== undefined) {
			if (given.doc === undefined) {
				throw refusal(
					"BadInput",
					"picture is of a design's layer or a whiteboard: send its id as doc.",
				)
			}
			const doc = findDoc(given.doc)
			if (doc.archived || doc.hidden) {
				throw refusal("Archived", `This ${doc.kind} is archived: a person restores it to open it.`)
			}
			if (doc.kind === "whiteboard") {
				return {
					board: { whiteboard: doc.id, ...outsideOf("doc", doc.id, call.actor.by) },
				}
			}
			if (given.picture.layer === undefined) {
				throw refusal("BadInput", "Name the layer of the design to see, by its id.")
			}
			const { name } = board.designs.looked(doc.id, given.picture.layer)
			return {
				picture: {
					design: doc.id,
					layer: given.picture.layer,
					name,
					...outsideOf("doc", doc.id, call.actor.by),
				},
			}
		}
		if (given.dashboard !== undefined) {
			return { dashboard: dashboards.inFull(given.dashboard, call, given.offset) }
		}
		if (given.question !== undefined) {
			return { question: dashboards.ask(given.question, call, given.offset) }
		}
		if (given.run !== undefined) {
			return { run: runs.inFull(given.run, call, steps) }
		}
		if (given.runs === true && given.automation === undefined) {
			throw refusal("BadInput", "runs lists an automation's runs: send its id as automation.")
		}
		if (given.automation !== undefined) {
			const automation = board.automations.get(given.automation)
			if (automation === undefined) {
				throw refusal("NotFound", "There is no automation with that id.")
			}
			const latest = board.automations.version(automation.id, automation.latest)
			return {
				automation: {
					id: automation.id,
					title: automation.title,
					on: automation.on,
					latest: automation.latest,
					live: automation.live,
					...(given.runs === true ? { runs: runs.newest(automation.id, call) } : {}),
					...(latest === undefined
						? {}
						: {
								definition: labelsNamed(latest.definition),
								problems: latest.problems,
								...(latest.outside || copiesOutside(latest.definition) ? { outside: true } : {}),
							}),
				},
			}
		}
		if (given.mentions === true) {
			return { mentions: mentionsOf(call) }
		}
		if (given.cycles === true) {
			return { cycles: cyclesOf() }
		}
		if (given.pulls === true) {
			return { pulls: pullsOf(given.after) }
		}
		if (given.codes === true) {
			return { codes: codesOf(call) }
		}
		if (given.library === true) {
			return { library: libraryOf() }
		}
		if (given.bot !== undefined) {
			return { bot: board.siblings.read(given.bot, call.actor) }
		}
		if (given.icons !== undefined) {
			return { icons: icons ?? { names: [], more: 0 } }
		}
		if (given.catalog !== undefined) {
			if (catalog === undefined) {
				throw refusal("Unavailable", "The agent service's list of apps couldn't be read just now.")
			}
			return { catalog }
		}
		if (given.doc !== undefined) {
			const doc = findDoc(given.doc)
			// what a bot kept in a doc before it had notes is its person's, as its notes are
			if (board.docs.memoryBot(doc.id) !== null && board.hosted.isBare(call.actor)) {
				throw refusal("NotFound")
			}
			return {
				doc: {
					...docSummaryOf(doc, call),
					markdown: linksWhole(tables.namedIn(doc.text), call.link),
					blocks: blocksOfDoc(doc.id, call.link),
					...(doc.kind === "design"
						? {
								pages: board.designs.html(doc.id).map(({ name, html, outline, background }) => ({
									name,
									html,
									outline,
									...(background === undefined ? {} : { background }),
								})),
								tokens: tokensOf(board.designs.canvas(doc.id)).map(
									({ name, value, description }) => ({
										name,
										value,
										...(description !== undefined && { description }),
									}),
								),
							}
						: {}),
					...(doc.kind === "whiteboard" ? shapesOf(doc.id) : {}),
					files: board.files
						.of("doc", doc.id)
						.map(({ name, kind, size }) => ({ name, kind, size })),
					...outsideOf("doc", doc.id, call.actor.by),
					...suggestionsOf(doc.id),
					...threadOf("doc", doc.id, given.beforeMessage),
				},
			}
		}
		if (given.key !== undefined) {
			const listed = findIssue(given.key)
			const issue = board.issues.get(listed.id)
			return {
				issue: {
					...summaryOf(listed, call),
					description: issue?.description ?? "",
					filedAt: new Date(listed.createdAt).toISOString(),
					...newestOf("issue", listed.id),
					subIssues: board.issues.subIssuesOf(listed.id).map((sub) => ({
						key: keyOf(sub.number),
						title: sub.title,
						status: sub.status,
					})),
					...outsideOf("issue", listed.id),
					links: linksOf("issue", listed.id),
					...onIt("issue", listed.id),
					...threadOf("issue", listed.id, given.beforeMessage),
				},
			}
		}
		if (given.project !== undefined) {
			const listed = findProject(given.project)
			const page = board.issues.list({ project: listed.id }, { take: ISSUES_IN_A_PROJECT })
			const project = board.projects.get(listed.id)
			const repos = project === undefined ? [] : reposOf(project)
			return {
				project: {
					...projectSummaryOf(listed, call),
					description: project?.description ?? "",
					...(repos.length === 0
						? {}
						: {
								repositories: repos.map(({ repo, base }) => ({
									address: repo,
									...(base === null ? {} : { branch: base }),
								})),
							}),
					milestones: board.milestones.of(listed.id).map((milestone) => ({
						name: milestone.name,
						target: dayText(milestone.target),
						progress: { done: milestone.done, total: milestone.issues },
					})),
					issues: page.entries.map((issue) => summaryOf(issue, call)),
					moreIssues: page.cursor !== null,
					...newestOf("project", listed.id),
					...outsideOf("project", listed.id),
					links: linksOf("project", listed.id),
					...onIt("project", listed.id),
					updates: [],
					...threadOf("project", listed.id, given.beforeMessage),
				},
			}
		}
		if (given.channel !== undefined) {
			const channel = findChannel(given.channel, call, true)
			return {
				channel: {
					name: channel.title,
					topic: channel.description,
					...(channel.archived ? { archived: true } : {}),
					...aboutOf(channel.project),
					...listenerOf(channel.listener),
					...threadOf("channel", channel.id, given.beforeMessage),
				},
			}
		}
		if (given.code !== undefined) {
			const session = board.code.get(given.code)
			if (session === undefined) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			const nameOf = namer()
			const first = board
				.history("code_session", session.id)
				.find((line) => line.field === "created")
			const via =
				first === undefined || first.by === session.owner ? undefined : board.botName(first.by)
			const person = nameOf(session.owner)
			const asking = session.askedIn === null ? undefined : askedOf(session.askedIn, call)
			const worksOn = session.issue === null ? undefined : board.issues.get(session.issue)
			const pulls = board.pullRequests.ofSession(session.id)
			// on a machine kira holds what its agent said, which may quote its person's computer: read by
			// the agents that act for them alone, and not where somebody else woke one
			const readsMachine =
				session.machine !== null &&
				call.actor.bare !== true &&
				personFor(call.actor) === session.owner
			// as outside words, as a reply from the host is
			const reply = readsMachine ? board.code.lastReply(session.id) : null
			// what the run of its project's script wrote may quote that computer too: the same readers alone
			const run = readsMachine ? board.codeScriptRuns.wanted(session.id) : null
			const code: CodeInFull = {
				id: session.id,
				title: session.title,
				// how its agent stood when the host, or its machine, was last heard; null before it started
				state: stateIn(session.life),
				machine:
					board.machines
						.of(session.owner, { revoked: true })
						.find((machine) => machine.id === session.machine)?.name ?? null,
				tool: codeTool(session),
				startedBy: via === undefined ? person : `${person} via ${via}`,
				askedIn:
					asking?.place === undefined
						? null
						: { by: asking.by, in: asking.place.in, url: asking.place.url },
				archived: session.archived,
				url: call.link(`/code/${session.id}`),
				...(personFor(call.actor) === session.owner ? unreadIn(session.id, call) : {}),
				...(worksOn === undefined ? {} : { issue: keyOf(worksOn.number) }),
				...(pulls.length === 0
					? {}
					: {
							pullRequests: pulls.map(pullRequestLine),
						}),
				// Omission can mean the host was unreadable. A failed start has no reply.
				...(reply !== null
					? { said: saidOf(reply) }
					: session.machine === null && session.life._tag === "NotStarted"
						? { said: null }
						: {}),
				...(run === null ? {} : { run: runRead(run) }),
				// what GitHub says is from outside, as anything else that came from there
				...(board.outside("code_session", session.id).length > 0 ||
				pulls.length > 0 ||
				reply !== null ||
				run !== null
					? { outside: true }
					: {}),
			}
			return { code }
		}
		throw refusal("BadInput", `get takes ${GET_TAKES}: give one.`)
	}
	return {
		templateHitOf,
		conversationsFound,
		dashboardsFound: dashboards.found,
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
	}
}
