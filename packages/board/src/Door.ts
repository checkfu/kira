import { Result, Schema } from "effect"
import { shownOf } from "./Approvals.ts"
import type { Approval } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import type { Doc } from "./Docs.ts"
import { personOnly } from "./People.ts"
import type { ProjectListed } from "./Projects.ts"
import { isRefused, RefusalTag, REFUSALS, refusal } from "./Refused.ts"
import { dayOf as utcDayOf } from "./Sessions.ts"
import { OPEN } from "./Tasks.ts"
import type { Status, TaskListed } from "./Tasks.ts"
import type { Actor, Change } from "./Values.ts"
import type {
	ActAnswer,
	ActLine,
	ActivityLine,
	ChangeLine,
	Command,
	DocSummary,
	DoorRefused,
	LinkLine,
	MessageHit,
	ProjectSummary,
	TaskSummary,
	UpdateLine,
	DoorCall,
	Done,
	WhereItIs,
} from "./DoorSchemas.ts"
import {
	Acts,
	CODE_STARTS,
	COMMANDS,
	MANY,
	NEXT_STEP,
	SAID,
	THREAD_SHOWN,
	dayText,
	decode,
	linkWordOf,
} from "./DoorSchemas.ts"

import { makeDoorFinders } from "./DoorFinders.ts"
import { makeDoorRun } from "./DoorRun.ts"
export * from "./DoorSchemas.ts"

const TASKS_IN_A_PROJECT = 100
/** How many docs a search lists. */
const DOCS_FOUND = 20
const UPDATES_SHOWN = 5

const projectSummaryOf = (project: ProjectListed, call: DoorCall): ProjectSummary => ({
	name: project.title,
	status: project.status,
	priority: project.priority,
	lead: project.lead,
	start: dayText(project.start),
	target: dayText(project.target),
	archived: project.archived,
	progress: { done: project.done, total: project.tasks },
	health: project.health,
	url: call.link(`/project/${project.id}`),
})

/** The answer to a key that ran before: nothing new runs. */
const again = (where: WhereItIs): Done =>
	where.task === undefined && where.project === undefined && where.doc === undefined
		? { done: "This key ran before, so nothing new ran. What it changed has since been erased." }
		: { done: "This key ran before, so nothing new ran. This is how it is now.", ...where }

/** What a held batch is called on its card. */
const MANY_HELD = "act_many"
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

/** How many tasks and projects an agent makes or archives in a day before the next waits for a yes. */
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
/** The commands that make or archive a task or a project: the ones that can be held. */
const MAKES_OR_ARCHIVES: ReadonlySet<Command> = new Set([
	"TaskFile",
	"TaskArchive",
	"ProjectCreate",
	"ProjectArchive",
])

export const makeDoor = (board: Board) => {
	const finders = makeDoorFinders(board)
	const {
		keyOf,
		keyOfTask,
		findTask,
		findProject,
		findChannel,
		machineFor,
		personNamed,
		agentNamed,

		findDoc,
	} = finders
	const { run } = makeDoorRun(board, finders)
	const summaryOf = (task: TaskListed, call: DoorCall): TaskSummary => ({
		key: keyOf(task.number),
		title: task.title,
		status: task.status,
		priority: task.priority,
		assignee: task.assignee,
		project: task.projectTitle,
		duplicateOf: keyOfTask(task.original),
		parent: keyOfTask(task.parent),
		// a disconnected agent's name, as it was
		delegate: task.delegate === null ? null : (board.agents.get(task.delegate)?.client ?? null),
		archived: task.archived,
		updatedAt: new Date(task.updatedAt).toISOString(),
		url: call.link(`/task/${keyOf(task.number)}`),
	})
	/** Who did something, as the app names them: "Ada", or "Ada via Claude". */
	const actors = () => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return (line: Change) => {
			const person = names.get(line.for ?? line.by) ?? line.for ?? line.by
			const via = line.kind === "agent" ? board.agentName(line.by) : undefined
			return via === undefined ? person : `${person} via ${via}`
		}
	}
	/** Messages with these words, newest first, named as threads name people. */
	const messagesWith = (words: string): ReadonlyArray<MessageHit> => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return board.messages.find(words, 50).map((message) => {
			const person = names.get(message.author) ?? message.author
			const via = message.by === message.author ? undefined : board.agentName(message.by)
			return {
				in:
					message.homeType === "channel"
						? `# ${message.homeTitle}`
						: message.homeNumber === null
							? message.homeTitle
							: keyOf(message.homeNumber),
				id: message.id,
				by: via === undefined ? person : `${person} via ${via}`,
				said: message.body.length > 300 ? `${message.body.slice(0, 299)}…` : message.body,
				at: new Date(message.createdAt).toISOString(),
			}
		})
	}
	/** A record's newest messages, oldest first, named as activity names people. */
	/** A project's newest updates, each with who wrote it as the thread names them. */
	const updatesOf = (project: string): ReadonlyArray<UpdateLine> => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		return board.updates
			.of(project)
			.slice(0, UPDATES_SHOWN)
			.map((update) => {
				const person = names.get(update.author) ?? update.author
				const via = update.by === update.author ? undefined : board.agentName(update.by)
				return {
					id: update.id,
					health: update.health,
					by: via === undefined ? person : `${person} via ${via}`,
					said: update.description,
					at: new Date(update.createdAt).toISOString(),
				}
			})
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
			board.agents.mark(call.actor.by, call.actor.at, why)
		}
		return answer
	}
	/** Whether a text field a list shows of a record was written from outside. */
	const shownOutside = (type: "task" | "project" | "message" | "doc", id: string, field: string) =>
		board.outside(type, id).some((each) => each === field || each === "created")
	const outsideOf = (type: "task" | "project" | "doc", id: string) => {
		const fields = board.outside(type, id).filter((field) => field !== "archived")
		return fields.length === 0 ? {} : { outside: fields }
	}
	const threadOf = (type: "task" | "project" | "channel", id: string) => {
		const names = new Map(board.people.everyone(0).map((person) => [person.email, person.name]))
		const all = board.messages.thread(type, id)
		return {
			thread: all.slice(-THREAD_SHOWN).map((message) => {
				const person = names.get(message.author) ?? message.author
				const via = message.by === message.author ? undefined : board.agentName(message.by)
				return {
					id: message.id,
					replyTo: message.parent,
					by: via === undefined ? person : `${person} via ${via}`,
					body: message.archived ? null : message.body,
					edited: message.updatedAt !== message.createdAt,
					at: new Date(message.createdAt).toISOString(),
					...(board.outside("message", message.id).some((field) => field !== "archived")
						? { outside: true }
						: {}),
				}
			}),
			moreMessages: all.length > THREAD_SHOWN,
		}
	}
	/** The answer to activity: the lines, the newest position, and whether more wait. */
	const answerOf = (
		lines: ReadonlyArray<ChangeLine>,
		more: boolean,
		after: number | undefined,
	) => ({
		lines,
		position: lines.at(-1)?.change ?? after ?? board.changesSince(undefined, 1)[0]?.seq ?? 0,
		more,
	})
	/** Any change in words, with what it was on. */
	const changeLine = (line: Change): ChangeLine => {
		const who = actors()
		const kind = line.type === "task" || line.type === "project" ? line.type : null
		const on =
			line.type === "task"
				? (keyOfTask(line.record) ?? "a task")
				: line.type === "project"
					? (board.projects.get(line.record)?.title ?? "a project")
					: line.type
		const did =
			line.field === "created"
				? kind === "task"
					? "filed the task"
					: kind === "project"
						? "created the project"
						: `added a ${line.type}`
				: line.field === "archived"
					? line.now === true
						? kind === null
							? `removed a ${line.type}`
							: "archived it"
						: kind === null
							? `put back a ${line.type}`
							: "restored it"
					: kind === null
						? `changed a ${line.type}'s ${line.field}`
						: (SAID.get(line.field) ?? `changed ${line.field}`)
		const plain = (value: Schema.Json): string | null =>
			kind === null || value === null || typeof value === "object" ? null : String(value)
		const bare = line.field === "created" || line.field === "archived"
		return {
			change: line.seq,
			by: who(line),
			did: line.undoes === null ? did : `${did}, undoing change ${line.undoes}`,
			from: bare ? null : plain(line.was),
			to: bare ? null : plain(line.now),
			at: new Date(line.at).toISOString(),
			on,
			outside: line.outside,
		}
	}
	const activityOf = (type: "task" | "project", id: string): ReadonlyArray<ActivityLine> => {
		const who = actors()
		const projectNames = new Map<string, string>()
		const shown = (field: string, value: Schema.Json): string | null => {
			if (value === null || typeof value === "object") {
				return null
			}
			if (field === "project" && typeof value === "string") {
				if (!projectNames.has(value)) {
					projectNames.set(value, board.projects.get(value)?.title ?? value)
				}
				return projectNames.get(value) ?? value
			}
			if ((field === "start" || field === "target") && typeof value === "number") {
				return dayText(value)
			}
			if ((field === "original" || field === "parent") && typeof value === "string") {
				return keyOfTask(value) ?? value
			}
			return String(value)
		}
		const said = (line: Change): string =>
			line.field === "created"
				? type === "task"
					? "filed the task"
					: "created the project"
				: line.field === "archived"
					? line.now === true
						? "archived it"
						: "restored it"
					: (SAID.get(line.field) ?? `changed ${line.field}`)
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
		return board.activity(type, id).map((line) => {
			const did = line.type === "link" ? linkSaid(line) : said(line)
			const bare = line.type === "link" || line.field === "created" || line.field === "archived"
			return {
				change: line.seq,
				by: who(line),
				did: line.undoes === null ? did : `${did}, undoing change ${line.undoes}`,
				from: bare ? null : shown(line.field, line.was),
				to: bare ? null : shown(line.field, line.now),
				at: new Date(line.at).toISOString(),
			}
		})
	}

	/** A record's links that are on, named as TaskLink names them. */
	/** The files and the other apps' things on a record. */
	const onIt = (type: "task" | "project", id: string) => ({
		files: board.files.of(type, id).map(({ name, kind, size }) => ({ name, kind, size })),
		attachments: board.attachments
			.of(type, id)
			.map(({ title, address, app }) => ({ title, address, app })),
	})
	const linksOf = (type: "task" | "project", id: string): ReadonlyArray<LinkLine> =>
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
	/**
	 * Too big waits: once an agent has made or archived 20 tasks and projects
	 * in a day, the next such command is held for a person's yes. Each yes
	 * that ran allows 20 more. A person's own command is never held.
	 */
	const hold = (command: Command, input: unknown, call: DoorCall, key: string): void => {
		const { actor } = call
		// a read-only agent reads everything and may post; it changes nothing else
		if (
			actor.kind === "agent" &&
			command !== "MessagePost" &&
			board.agents.get(actor.by)?.mayWrite === false
		) {
			throw refusal("ReadOnlyAgent")
		}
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
					agent: actor.by,
					for: actor.for,
					day,
					why: `${board.agentName(actor.by) ?? "This agent"} asks to undo ${standing} of its changes today. More than ${ALLOWANCE} at once waits for a person's yes.`,
					held: { command, input: JSON.stringify(input), key },
					shown: `Undo ${standing} changes it made today`,
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for a person's yes: undoing ${standing} changes at once (approval ${approval.id}).`,
			)
		}
		if (command === "CodeStart") {
			// It starts the person's own tool on their machine, so it waits for that person
			// unless they said this agent need not ask; and always when its words may be from
			// outside, or it has started many today.
			const given = decode(Acts.CodeStart.input, input)
			const machine = machineFor(actor.for, given.machine)
			const project = given.project === undefined ? undefined : findProject(given.project)
			const started = board.sessions.codeStarted(actor.by, day)
			if (
				board.agents.get(actor.by)?.mayStartCode === true &&
				// asked of the agent's own row too: this guard does not lean on how it was admitted
				board.agents.get(actor.by)?.trusted === true &&
				actor.untrusted !== true &&
				actor.outside !== true &&
				started < CODE_STARTS
			) {
				return
			}
			const name = board.agentName(actor.by) ?? "This agent"
			const whose = board.people.list().find((each) => each.email === actor.for)?.name || actor.for
			// what is held is what runs: the machine by its id, the prompt whole
			const held = { ...given, machine: machine.id }
			const approval = board.approvals.ask(
				{
					id: call.newId("approval"),
					agent: actor.by,
					for: actor.for,
					day,
					why: `${name} asks to start a coding session on ${whose}'s machine ${machine.name}, with the coding tool signed in there. Only ${whose} can answer.`,
					held: { command, input: JSON.stringify(held), key },
					shown: [
						`Machine: ${machine.name}`,
						`Tool: ${given.harness}`,
						`Folder: the machine's own`,
						...(project === undefined ? [] : [`Project: ${project.title}`]),
						"",
						given.prompt,
					].join("\n"),
				},
				actor.at,
			)
			throw refusal(
				"NeedsApproval",
				`This waits for ${whose}'s yes in Kira: it starts a coding tool on their machine (approval ${approval.id}, ${call.link("/inbox")}). Tell them.`,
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
				agent: actor.by,
				for: actor.for,
				day,
				why: `${board.agentName(actor.by) ?? "This agent"} has made or archived ${allowed} tasks and projects today. More than that waits for a yes.`,
				held: { command, input: JSON.stringify(input), key },
				shown: shownOf(command, input),
			},
			actor.at,
		)
		throw refusal(
			"NeedsApproval",
			`This waits for a person's yes: you have made or archived ${allowed} tasks and projects today (approval ${approval.id}, ${call.link("/inbox")}).`,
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
		const approval = board.approvals.ask(
			{
				id: call.newId("approval"),
				agent: actor.by,
				for: actor.for,
				day,
				why: `${board.agentName(actor.by) ?? "This agent"} has made or archived ${made} tasks and projects today, and this would make or archive ${more} more. More than ${allowed} in a day waits for a yes.`,
				held: { command: MANY_HELD, input: JSON.stringify(commands), key: "" },
				shown: commands.map((one) => shownOf(one.command, one.input)).join("\n\n"),
			},
			actor.at,
		)
		throw refusal(
			"NeedsApproval",
			`These wait for a person's yes, all together: they would take you past ${allowed} tasks and projects made or archived today (approval ${approval.id}, ${call.link("/inbox")}).`,
		)
	}
	/** Runs a held batch after its yes: each command on its own, as act_many does. Answers how many ran. */
	const runHeldMany = (id: string, input: string, call: DoorCall): string => {
		const commands = Schema.decodeUnknownSync(Schema.Array(HeldOne))(JSON.parse(input))
		let ran = 0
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
			}
		})
		return `Ran ${ran} of ${commands.length} commands.`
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
	const projectById = (id: string, call: DoorCall): ProjectSummary => {
		const [project] = board.projects.list({ ids: [id], archived: true }, { take: 1 }).entries
		if (project === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		return projectSummaryOf(project, call)
	}

	const docSummaryOf = (doc: Doc, call: DoorCall): DocSummary => ({
		id: doc.id,
		title: doc.title,
		project: doc.project === null ? null : (board.projects.get(doc.project)?.title ?? null),
		task: doc.home?.startsWith("task:") === true ? keyOfTask(doc.home.slice(5)) : null,
		under: doc.home?.startsWith("doc:") === true ? doc.home.slice(4) : null,
		archived: doc.archived || doc.hidden,
		base: doc.body,
		updatedAt: new Date(doc.updatedAt).toISOString(),
		url: call.link(`/doc/${doc.id}`),
	})

	/** A task or a project in full: what `get` answers with. */
	const read = (
		given: {
			readonly key?: string | undefined
			readonly project?: string | undefined
			readonly channel?: string | undefined
			readonly doc?: string | undefined
			readonly code?: string | undefined
		},
		call: DoorCall,
	) => {
		if (given.doc !== undefined) {
			const doc = findDoc(given.doc)
			return {
				doc: { ...docSummaryOf(doc, call), markdown: doc.text, ...outsideOf("doc", doc.id) },
			}
		}
		if (given.key !== undefined) {
			const listed = findTask(given.key)
			const task = board.tasks.get(listed.id)
			return {
				task: {
					...summaryOf(listed, call),
					description: task?.description ?? "",
					filedAt: new Date(listed.createdAt).toISOString(),
					activity: activityOf("task", listed.id),
					...outsideOf("task", listed.id),
					links: linksOf("task", listed.id),
					...onIt("task", listed.id),
					...threadOf("task", listed.id),
				},
			}
		}
		if (given.project !== undefined) {
			const listed = findProject(given.project)
			const page = board.tasks.list({ project: listed.id }, { take: TASKS_IN_A_PROJECT })
			return {
				project: {
					...projectSummaryOf(listed, call),
					description: board.projects.get(listed.id)?.description ?? "",
					tasks: page.entries.map((task) => summaryOf(task, call)),
					moreTasks: page.cursor !== null,
					activity: activityOf("project", listed.id),
					...outsideOf("project", listed.id),
					links: linksOf("project", listed.id),
					...onIt("project", listed.id),
					updates: updatesOf(listed.id),
					...threadOf("project", listed.id),
				},
			}
		}
		if (given.channel !== undefined) {
			const channel = findChannel(given.channel)
			return {
				channel: {
					name: channel.title,
					topic: channel.description,
					...threadOf("channel", channel.id),
				},
			}
		}
		if (given.code !== undefined) {
			const session = board.code.get(given.code)
			if (session === undefined) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			const names = new Map(board.people.everyone(0).map((each) => [each.email, each.name]))
			const first = board
				.history("code_session", session.id)
				.find((line) => line.field === "created")
			const via =
				first === undefined || first.by === session.owner ? undefined : board.agentName(first.by)
			const person = names.get(session.owner) ?? session.owner
			return {
				code: {
					id: session.id,
					title: session.title,
					// how its machine last said it stands; null before its terminal started, or in the cloud
					state: session.state,
					machine:
						session.machine === null
							? null
							: (board.machines
									.of(session.owner, { revoked: true })
									.find((machine) => machine.id === session.machine)?.name ?? null),
					tool: session.harness,
					startedBy: via === undefined ? person : `${person} via ${via}`,
					archived: session.archived,
					url: call.link(`/code/${session.id}`),
					...(board.outside("code_session", session.id).length > 0 ? { outside: true } : {}),
				},
			}
		}
		throw refusal(
			"BadInput",
			"Give a task's key, a project's name, a channel's name, a doc's id, or a coding session's id.",
		)
	}
	const door = {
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
		 * What changed after a position: on one task or project, in the caller's
		 * own day session, or everywhere. Nothing is kept between calls.
		 */
		activity: (
			given: {
				readonly after?: number | undefined
				readonly task?: string | undefined
				readonly project?: string | undefined
				readonly mine?: boolean | undefined
				readonly take?: number | undefined
			},
			call: DoorCall,
		) => {
			const take = Math.min(Math.max(given.take ?? 50, 1), 100)
			if (given.task !== undefined || given.project !== undefined) {
				const [type, id, on] =
					given.task === undefined
						? ["project" as const, findProject(given.project ?? "").id, given.project ?? ""]
						: ["task" as const, findTask(given.task).id, given.task]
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
			const person = call.actor.for ?? call.actor.by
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
			}
		},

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
			const page = board.tasks.list(
				{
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
						: { delegate: given.delegate === "none" ? null : agentNamed(given.delegate, call) }),
					...(given.archived === true ? { archived: true } : {}),
					...(words === "" ? {} : { text: words }),
				},
				{ take: given.limit ?? 50, ...(given.after === undefined ? {} : { after: given.after }) },
			)
			// Projects come with a first page that asks only for words: a filter by
			// status, project or assignee is a question about tasks.
			const onlyWords =
				given.after === undefined &&
				given.status === undefined &&
				given.project === undefined &&
				given.assignee === undefined &&
				given.delegate === undefined &&
				!/^(?:[A-Za-z]+-)?\d+$/u.test(words)
			const messages = onlyWords ? messagesWith(words) : []
			const docs =
				onlyWords && words !== ""
					? board.docs
							.list({ text: words, ...(given.archived === true ? { archived: true } : {}) })
							.slice(0, DOCS_FOUND)
					: []
			const answer = {
				tasks: page.entries.map((task) => summaryOf(task, call)),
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
				messages,
				docs: docs.map((doc) => ({
					id: doc.id,
					title: doc.title,
					project: doc.project === null ? null : (board.projects.get(doc.project)?.title ?? null),
					url: call.link(`/doc/${doc.id}`),
				})),
			}
			// a list shows titles and the found messages' words: only those can hand over outside text
			const outsideTask = page.entries.find((task) => shownOutside("task", task.id, "title"))
			const outsideMessage = messages.find((message) => shownOutside("message", message.id, "body"))
			const outsideDoc = docs.find((doc) => shownOutside("doc", doc.id, "title"))
			return handing(
				call,
				outsideTask === undefined
					? (outsideMessage?.in ?? outsideDoc?.title ?? "a search")
					: keyOf(outsideTask.number),
				answer,
				() => outsideTask !== undefined || outsideMessage !== undefined || outsideDoc !== undefined,
			)
		},

		get: (
			given: {
				readonly key?: string | undefined
				readonly project?: string | undefined
				readonly channel?: string | undefined
				readonly doc?: string | undefined
				readonly code?: string | undefined
			},
			call: DoorCall,
		) =>
			handing(
				call,
				given.key?.toUpperCase() ??
					given.project ??
					given.doc ??
					(given.channel === undefined ? "a record" : `# ${given.channel.replace(/^#\s*/u, "")}`),
				read(given, call),
			),

		describe: () => ({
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
			if (held.command === "CodeStart" && actor.by !== approval.for) {
				// it starts that person's own tool on their machine: the yes, and the no, are theirs
				const whose =
					board.people.list().find((each) => each.email === approval.for)?.name || approval.for
				throw refusal("NotYours", `Only ${whose} can answer this: it runs on their machine.`)
			}
			if (!yes) {
				board.approvals.settle(id, "denied", actor.by, actor.at, null)
			} else if (board.agents.get(approval.agent)?.connected !== true) {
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
						by: approval.agent,
						kind: "agent",
						for: approval.for,
						door: "mcp",
						at: actor.at,
						...(board.agents.get(approval.agent)?.trusted === true ? {} : { outside: true }),
					},
					link: (path) => path,
					newId: (type) => `${type}_for_${id}`,
				}
				try {
					const done =
						held.command === MANY_HELD
							? runHeldMany(id, held.input, call)
							: run(
									Schema.decodeUnknownSync(Schema.Literals(COMMANDS))(held.command),
									JSON.parse(held.input),
									call,
									held.key,
								).done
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
			const key = `${call.actor.by}:${given.key ?? call.newId("task")}`
			const ran = board.ran(key)
			const result: Done =
				ran === undefined
					? noting(given.command, call, () => {
							hold(given.command, given.input, call, key)
							return run(given.command, given.input, call, key)
						})
					: ran.type === "code_session"
						? {
								done: `This key ran before, so nothing new ran. The session: ${call.link(`/code/${ran.record}`)}`,
							}
						: again(whereItIs(ran.type, ran.record))
			if (result.project !== undefined) {
				return { done: result.done, project: projectById(result.project, call) }
			}
			if (result.doc !== undefined) {
				return { done: result.done, doc: docSummaryOf(findDoc(result.doc), call) }
			}
			return {
				done: result.done,
				...(result.task === undefined
					? {}
					: { task: summaryOf(findTask(String(result.task)), call) }),
			}
		},
	}
	/**
	 * The task or project a record shows under, for an answer: a message's
	 * home, an update's project, a link's first task end. What a retried key answers with;
	 * nothing once the record is erased.
	 */
	const whereItIs = (type: string, id: string): WhereItIs => {
		switch (type) {
			case "task": {
				const task = board.tasks.get(id)
				return task === undefined ? {} : { task: task.number }
			}
			case "project":
				return board.projects.get(id) === undefined ? {} : { project: id }
			case "doc":
				return board.docs.get(id) === undefined ? {} : { doc: id }
			case "message": {
				const message = board.messages.get(id)
				return message === undefined ? {} : whereItIs(message.homeType, message.home)
			}
			case "update": {
				const update = board.updates.get(id)
				return update === undefined ? {} : { project: update.project }
			}
			case "link": {
				// its first task end, else its project
				const link = board.links.get(id)
				if (link === undefined) {
					return {}
				}
				return link.sourceType === "task" || link.targetType !== "task"
					? whereItIs(link.sourceType, link.source)
					: whereItIs(link.targetType, link.target)
			}
			default:
				return {}
		}
	}
	return {
		...door,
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
				const result = answering(() => door.act(one, own))
				const key = one.key ?? null
				if (Result.isFailure(result)) {
					return { index, key, refused: result.failure.refused, reason: result.failure.reason }
				}
				return {
					index,
					key,
					done: result.success.done,
					...(result.success.task === undefined ? {} : { task: result.success.task.key }),
					...(result.success.project === undefined ? {} : { project: result.success.project.name }),
					...(result.success.doc === undefined ? {} : { doc: result.success.doc.id }),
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
