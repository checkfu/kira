import { Result, Schema } from "effect"
import { AgentId } from "./Agents.ts"
import { shownOf } from "./Approvals.ts"
import type { Approval } from "./Approvals.ts"
import type { Board } from "./Board.ts"
import type { Doc } from "./Docs.ts"
import { personOnly } from "./People.ts"
import type { ProjectListed } from "./Projects.ts"
import { isRefused, RefusalTag, REFUSALS, refusal } from "./Refused.ts"
import type { Value } from "./Sql.ts"
import { dayOf as utcDayOf, undoLines } from "./Sessions.ts"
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
	LinkWord,
	MessageHit,
	ProjectSummary,
	TaskSummary,
	UpdateLine,
} from "./DoorSchemas.ts"
import {
	Acts,
	CODE_STARTS,
	COMMANDS,
	MANY,
	NEXT_STEP,
	SAID,
	THREAD_SHOWN,
	dayOf,
	dayText,
	linkWordOf,
} from "./DoorSchemas.ts"

export * from "./DoorSchemas.ts"

/** The call an agent makes: who it is, and how the door makes links and ids for it. */
export interface DoorCall {
	readonly actor: Actor
	/** A path in the app as a link a person can open. */
	readonly link: (path: string) => string
	/** A new record's id. */
	readonly newId: (
		type: "task" | "project" | "message" | "update" | "approval" | "attachment" | "doc" | "code",
	) => string
}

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

const decode = <S extends Schema.Codec<unknown, unknown>>(schema: S, input: unknown): S["Type"] => {
	const result = Schema.decodeUnknownResult(schema)(input, { onExcessProperty: "error" })
	if (Result.isFailure(result)) {
		throw refusal("BadInput", `${result.failure.message}\n(describe lists what each command takes)`)
	}
	return result.success
}

/** Where a record shows, for an answer: a task by its number, or a project by its id. */
interface WhereItIs {
	readonly task?: number
	readonly project?: string
	readonly doc?: string
}

/** What a command did, and the task or project to show for it. */
type Done = {
	readonly done: string
	readonly task?: number
	readonly project?: string
	readonly doc?: string
}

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
const titleOfPrompt = (prompt: string): string => {
	const line = (prompt.trim().split("\n")[0] ?? "").trim()
	return line === "" ? "Coding session" : line.length > 80 ? `${line.slice(0, 79)}…` : line
}
/** The commands that make or archive a task or a project: the ones that can be held. */
const MAKES_OR_ARCHIVES: ReadonlySet<Command> = new Set([
	"TaskFile",
	"TaskArchive",
	"ProjectCreate",
	"ProjectArchive",
])

export const makeDoor = (board: Board) => {
	const keyOf = (number: number) => `${board.settings.prefix()}-${number}`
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
	/** A task's key from its id: how agents name tasks. */
	const keyOfTask = (id: string | null) => {
		const number = id === null ? undefined : board.tasks.get(id)?.number
		return number === undefined ? null : keyOf(number)
	}

	const findTask = (key: string): TaskListed => {
		const number = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key.trim())?.[1]
		const [task] =
			number === undefined
				? []
				: board.tasks.list({ text: number, archived: true }, { take: 1 }).entries
		if (task === undefined) {
			throw refusal(
				"NotFound",
				`That isn't here. Task keys look like ${keyOf(12)}: search lists them.`,
			)
		}
		return task
	}
	/** A project by its name (any case) or its id. Two projects with the name is a question back. */
	const findProject = (name: string): ProjectListed => {
		const found = board.projects.list({ name, archived: true }, { take: 50 }).entries
		const live = found.filter((project) => !project.archived)
		const [only] = live.length === 1 ? live : found
		if (only === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists the projects.")
		}
		if (found.length > 1 && live.length !== 1) {
			throw refusal("Ambiguous", `More than one project is named ${name}. Rename one first.`)
		}
		return only
	}
	/** The live channel an agent names, with or without its "#", any case. */
	const findChannel = (name: string) => {
		const found = board.channels.named(name)
		if (found === undefined) {
			throw refusal("NotFound", "There is no channel with that name. A person makes one in Chat.")
		}
		return found
	}
	/** The standing machine of this person that a start names: by id, by name, or their only one. */
	const machineFor = (owner: string, named: string | undefined) => {
		const theirs = board.machines.of(owner)
		const names = theirs.map((machine) => machine.name).join(", ")
		if (theirs.length === 0) {
			throw refusal(
				"NotFound",
				"The person you act for has no machine connected to Kira. They connect one in Code, under Machines.",
			)
		}
		if (named === undefined) {
			const [only] = theirs
			if (only === undefined || theirs.length > 1) {
				throw refusal("Ambiguous", `Name the machine. They have: ${names}.`)
			}
			return only
		}
		const wanted = named.trim().toLowerCase()
		const found = theirs.filter(
			(machine) => machine.id === named || machine.name.toLowerCase() === wanted,
		)
		const [only] = found
		if (only === undefined) {
			throw refusal(
				"NotFound",
				`That is not one of their machines; a session starts only on a machine of the person you act for. They have: ${names}.`,
			)
		}
		if (found.length > 1) {
			throw refusal("Ambiguous", `More than one of their machines is named ${named}.`)
		}
		return only
	}
	/** The person an agent names: "me", or a member's email or name, any case. */
	const personNamed = (value: string, call: DoorCall): string => {
		if (value === "me") {
			return call.actor.for ?? call.actor.by
		}
		const people = board.people.list()
		const wanted = value.trim().toLowerCase()
		const named = people.filter(
			(person) =>
				person.email.toLowerCase() === wanted || person.name.trim().toLowerCase() === wanted,
		)
		const [only, ...others] = named
		if (only !== undefined && others.length === 0) {
			return only.email
		}
		const everyone = people.map((person) => `${person.name} <${person.email}>`).join(", ")
		throw only === undefined
			? refusal("NotAMember", `No one in the workspace is ${value}. The people here: ${everyone}.`)
			: refusal("Ambiguous", `More than one person is ${value}. Give an email: ${everyone}.`)
	}
	/**
	 * An agent named as an agent would: "me" (the agent calling), an agent's
	 * id, or the name its app goes by among connected agents. Every sign-in
	 * is its own agent, so a name that fits more than one asks which.
	 */
	const agentNamed = (value: string, call: DoorCall): string => {
		const said = value.trim()
		if (said.toLowerCase() === "me") {
			if (call.actor.kind !== "agent") {
				throw refusal("BadInput", '"me" names an agent only when an agent calls.')
			}
			return call.actor.by
		}
		if (Schema.is(AgentId)(said)) {
			if (board.agents.get(said) === undefined) {
				throw refusal("NotFound", "No agent has that id.")
			}
			return said
		}
		const named = board.agents.connectedNamed(said)
		const [only, ...others] = named
		if (only === undefined) {
			throw refusal("NotFound", "No connected agent by that name.")
		}
		if (others.length > 0) {
			throw refusal(
				"Ambiguous",
				`More than one connected agent is called that: ${named
					.map((agent) => `${agent.client} (${agent.id}, for ${agent.owner})`)
					.join(", ")}. Name one by its id.`,
			)
		}
		return only.id
	}
	const agentOrNone = (value: string | null, call: DoorCall) =>
		value === null ? null : agentNamed(value, call)

	const personOrNone = (value: string | null | undefined, call: DoorCall) =>
		value === null || value === undefined ? null : personNamed(value, call)
	const projectOrNone = (name: string | null | undefined) =>
		name === null || name === undefined ? null : findProject(name).id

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

	/** Changes one field of a task the agent names by key. `was` left out is the field as it is now. */
	const editTask = (
		key: string,
		field:
			| "title"
			| "description"
			| "status"
			| "priority"
			| "assignee"
			| "project"
			| "original"
			| "parent"
			| "delegate"
			| "archived",
		to: Value,
		was: Value | undefined,
		call: DoorCall,
		commandKey: string,
	) => {
		const listed = findTask(key)
		const current = board.tasks.get(listed.id)
		if (current === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		board.tasks.edit(
			listed.id,
			field,
			was === undefined ? current[field] : was,
			to,
			call.actor,
			commandKey,
		)
		return listed.number
	}
	const editProject = (
		name: string,
		field:
			| "title"
			| "description"
			| "status"
			| "priority"
			| "lead"
			| "start"
			| "target"
			| "archived",
		to: Value,
		was: Value | undefined,
		call: DoorCall,
		commandKey: string,
	) => {
		const listed = findProject(name)
		const current = board.projects.get(listed.id)
		if (current === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		board.projects.edit(
			listed.id,
			field,
			was === undefined ? current[field] : was,
			to,
			call.actor,
			commandKey,
		)
		return { id: listed.id, before: current }
	}

	/** A link named at the door, as the board stores it. */
	const linkOf = (given: {
		readonly task: string
		readonly kind: LinkWord
		readonly to?: string | undefined
		readonly project?: string | undefined
	}) => {
		const from = findTask(given.task)
		if ((given.to === undefined) === (given.project === undefined)) {
			throw refusal(
				"BadInput",
				"Give the other task's key as to, or a project's name as project: one of them.",
			)
		}
		if (given.project !== undefined && given.kind !== "relates") {
			throw refusal("BadInput", "Only relates joins a task and a project.")
		}
		const otherTask = given.to === undefined ? undefined : findTask(given.to)
		const other =
			otherTask === undefined
				? {
						type: "project" as const,
						id: findProject(given.project ?? "").id,
						name: given.project ?? "",
					}
				: { type: "task" as const, id: otherTask.id, name: keyOf(otherTask.number) }
		const here = { type: "task" as const, id: from.id }
		const [source, target] = given.kind === "blocked_by" ? [other, here] : [here, other]
		return {
			number: from.number,
			said: `${keyOf(from.number)} ${given.kind} ${other.name}`,
			link: {
				sourceType: source.type,
				source: source.id,
				kind: given.kind === "relates" ? ("refs" as const) : ("blocks" as const),
				targetType: target.type,
				target: target.id,
			},
		}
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
	const task = (number: number, done: string): Done => ({
		done: `${done} ${keyOf(number)}`,
		task: number,
	})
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
				`This waits for ${whose}'s yes in Kira: it starts a coding tool on their machine (approval ${approval.id}, ${call.link("/inbox")}). Tell them; don't send it again.`,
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
	const run = (command: Command, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "TaskFile": {
				const given = decode(Acts.TaskFile.input, input)
				const filed = board.tasks.file(
					{
						id: call.newId("task"),
						title: given.title,
						...(given.description === undefined ? {} : { description: given.description }),
						...(given.status === undefined ? {} : { status: given.status }),
						...(given.priority === undefined ? {} : { priority: given.priority }),
						assignee: personOrNone(given.assignee, call),
						...(given.parent === undefined
							? { project: projectOrNone(given.project) }
							: { parent: findTask(given.parent).id }),
					},
					call.actor,
					key,
				)
				return task(filed.number, "Filed")
			}
			case "TaskRename": {
				const given = decode(Acts.TaskRename.input, input)
				return task(editTask(given.task, "title", given.title, given.was, call, key), "Renamed")
			}
			case "TaskDescribe": {
				const given = decode(Acts.TaskDescribe.input, input)
				return task(
					editTask(given.task, "description", given.description, given.was, call, key),
					"Described",
				)
			}
			case "TaskSetStatus": {
				const given = decode(Acts.TaskSetStatus.input, input)
				return task(
					editTask(given.task, "status", given.status, given.was, call, key),
					"Set the status of",
				)
			}
			case "TaskSetPriority": {
				const given = decode(Acts.TaskSetPriority.input, input)
				return task(
					editTask(given.task, "priority", given.priority, given.was, call, key),
					"Set the priority of",
				)
			}
			case "TaskAssign": {
				const given = decode(Acts.TaskAssign.input, input)
				const was = given.was === undefined ? undefined : personOrNone(given.was, call)
				return task(
					editTask(given.task, "assignee", personOrNone(given.assignee, call), was, call, key),
					given.assignee === null ? "Unassigned" : "Assigned",
				)
			}
			case "TaskDelegate": {
				const given = decode(Acts.TaskDelegate.input, input)
				const was = given.was === undefined ? undefined : agentOrNone(given.was, call)
				return task(
					editTask(given.task, "delegate", agentOrNone(given.agent, call), was, call, key),
					given.agent === null ? "Took the agent off" : "Delegated",
				)
			}
			case "TaskArchive": {
				const given = decode(Acts.TaskArchive.input, input)
				return task(editTask(given.task, "archived", true, false, call, key), "Archived")
			}
			case "TaskRestore": {
				const given = decode(Acts.TaskRestore.input, input)
				return task(editTask(given.task, "archived", false, true, call, key), "Restored")
			}
			case "TaskSetProject": {
				const given = decode(Acts.TaskSetProject.input, input)
				const was = given.was === undefined ? undefined : projectOrNone(given.was)
				return task(
					editTask(given.task, "project", projectOrNone(given.project), was, call, key),
					given.project === null ? "Took out of its project" : `Moved to ${given.project}:`,
				)
			}
			case "MessagePost": {
				const given = decode(Acts.MessagePost.input, input)
				const home =
					given.task !== undefined
						? { homeType: "task" as const, task: findTask(given.task) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: given.channel !== undefined
								? { homeType: "channel" as const, channel: findChannel(given.channel) }
								: undefined
				if (home === undefined) {
					throw refusal(
						"BadInput",
						"Give the task's key, the project's name or the channel's name to post in.",
					)
				}
				board.messages.post(
					{
						id: call.newId("message"),
						homeType: home.homeType,
						home:
							home.homeType === "task"
								? home.task.id
								: home.homeType === "project"
									? home.project.id
									: home.channel.id,
						body: given.body.trim(),
						...(given.replyTo === undefined ? {} : { parent: given.replyTo }),
					},
					call.actor,
					key,
				)
				if (home.homeType === "channel") {
					return { done: `Posted in # ${home.channel.title}` }
				}
				return home.homeType === "task"
					? task(home.task.number, "Posted on")
					: { done: `Posted on ${home.project.title}`, project: home.project.id }
			}
			case "CodeStart": {
				// from the agent, or from what a person said yes to (there the machine is named by its id)
				const given = decode(Acts.CodeStart.input, input)
				const machine = machineFor(call.actor.for ?? call.actor.by, given.machine)
				const project = given.project === undefined ? null : findProject(given.project).id
				const session = board.code.open(
					{
						id: call.newId("code"),
						title: given.title ?? titleOfPrompt(given.prompt),
						project,
						machine: machine.id,
						harness: given.harness,
						prompt: given.prompt,
					},
					call.actor,
					key,
				)
				return {
					done: `Started "${session.title}" on ${machine.name}: ${call.link(`/code/${session.id}`)}`,
				}
			}
			case "MessageEdit": {
				const given = decode(Acts.MessageEdit.input, input)
				const message = board.messages.get(given.message)
				if (message === undefined) {
					throw refusal(
						"NotFound",
						"There is no message with that id. get shows a thread's messages.",
					)
				}
				board.messages.edit(
					message.id,
					"body",
					given.was ?? message.body,
					given.body.trim(),
					call.actor,
					key,
				)
				const home = message.homeType === "task" ? board.tasks.get(message.home) : undefined
				return home === undefined
					? { done: "Edited the message" }
					: task(home.number, "Edited a message on")
			}
			case "TaskSetParent": {
				const given = decode(Acts.TaskSetParent.input, input)
				const parent = given.parent === null ? null : findTask(given.parent)
				return task(
					editTask(given.task, "parent", parent?.id ?? null, undefined, call, key),
					parent === null ? "Moved to the top:" : `Made a subtask of ${keyOf(parent.number)}:`,
				)
			}
			case "TaskLink": {
				const given = decode(Acts.TaskLink.input, input)
				const link = linkOf(given)
				board.links.link(link.link, call.actor, key)
				return { done: `Linked: ${link.said}`, task: link.number }
			}
			case "TaskUnlink": {
				const given = decode(Acts.TaskUnlink.input, input)
				const link = linkOf(given)
				board.links.unlink(link.link, call.actor, key)
				return { done: `Unlinked: ${link.said}`, task: link.number }
			}
			case "TaskMarkDuplicate": {
				const given = decode(Acts.TaskMarkDuplicate.input, input)
				const original = findTask(given.of)
				return task(
					editTask(given.task, "original", original.id, undefined, call, key),
					`Marked as a duplicate of ${keyOf(original.number)}:`,
				)
			}
			case "TaskUnmarkDuplicate": {
				const given = decode(Acts.TaskUnmarkDuplicate.input, input)
				return task(editTask(given.task, "original", null, undefined, call, key), "Unmarked")
			}
			case "ProjectCreate": {
				const given = decode(Acts.ProjectCreate.input, input)
				const created = board.projects.create(
					{
						id: call.newId("project"),
						title: given.name,
						...(given.description === undefined ? {} : { description: given.description }),
						...(given.status === undefined ? {} : { status: given.status }),
						...(given.priority === undefined ? {} : { priority: given.priority }),
						lead: personOrNone(given.lead, call),
						start: dayOf(given.start ?? null),
						target: dayOf(given.target ?? null),
					},
					call.actor,
					key,
				)
				return { done: `Created the project ${given.name}`, project: created.id }
			}
			case "ProjectRename": {
				const given = decode(Acts.ProjectRename.input, input)
				const { id } = editProject(given.project, "title", given.name, undefined, call, key)
				return { done: `Renamed ${given.project} to ${given.name}`, project: id }
			}
			case "ProjectDescribe": {
				const given = decode(Acts.ProjectDescribe.input, input)
				const { id } = editProject(
					given.project,
					"description",
					given.description,
					given.was,
					call,
					key,
				)
				return { done: `Described ${given.project}`, project: id }
			}
			case "ProjectSetStatus": {
				const given = decode(Acts.ProjectSetStatus.input, input)
				const { id } = editProject(given.project, "status", given.status, given.was, call, key)
				return { done: `Set the status of ${given.project}`, project: id }
			}
			case "ProjectSetPriority": {
				const given = decode(Acts.ProjectSetPriority.input, input)
				const { id } = editProject(given.project, "priority", given.priority, given.was, call, key)
				return { done: `Set the priority of ${given.project}`, project: id }
			}
			case "ProjectSetLead": {
				const given = decode(Acts.ProjectSetLead.input, input)
				const was = given.was === undefined ? undefined : personOrNone(given.was, call)
				const { id } = editProject(
					given.project,
					"lead",
					personOrNone(given.lead, call),
					was,
					call,
					key,
				)
				return { done: `Set the lead of ${given.project}`, project: id }
			}
			case "ProjectSetStart": {
				const given = decode(Acts.ProjectSetStart.input, input)
				const start = dayOf(given.start)
				const { id, before } = editProject(given.project, "start", start, undefined, call, key)
				return {
					done:
						start !== null && before.target !== null && start > before.target
							? `Set the start of ${given.project}, and moved its target to the same day`
							: `Set the start of ${given.project}`,
					project: id,
				}
			}
			case "ProjectSetTarget": {
				const given = decode(Acts.ProjectSetTarget.input, input)
				const target = dayOf(given.target)
				const { id, before } = editProject(given.project, "target", target, undefined, call, key)
				return {
					done:
						target !== null && before.start !== null && target < before.start
							? `Set the target of ${given.project}, and moved its start to the same day`
							: `Set the target of ${given.project}`,
					project: id,
				}
			}
			case "ProjectPostUpdate": {
				const given = decode(Acts.ProjectPostUpdate.input, input)
				const project = findProject(given.project)
				board.updates.post(
					{
						id: call.newId("update"),
						project: project.id,
						health: given.health,
						description: given.description.trim(),
					},
					call.actor,
					key,
				)
				return { done: `Posted an update on ${project.title}`, project: project.id }
			}
			case "UpdateRetract":
			case "UpdateRestore": {
				const given = decode(Acts[command].input, input)
				const update = board.updates.get(given.update)
				if (update === undefined) {
					throw refusal(
						"NotFound",
						"There is no update with that id. get on the project shows its updates.",
					)
				}
				const retract = command === "UpdateRetract"
				board.updates.edit(update.id, "archived", !retract, retract, call.actor, key)
				const title = board.projects.get(update.project)?.title ?? "the project"
				return {
					done: `${retract ? "Took back" : "Brought back"} an update on ${title}`,
					project: update.project,
				}
			}
			case "ProjectArchive": {
				const given = decode(Acts.ProjectArchive.input, input)
				const { id } = editProject(given.project, "archived", true, false, call, key)
				return { done: `Archived ${given.project}`, project: id }
			}
			case "ProjectRestore": {
				const given = decode(Acts.ProjectRestore.input, input)
				const { id } = editProject(given.project, "archived", false, true, call, key)
				return { done: `Restored ${given.project}`, project: id }
			}
			case "DocCreate": {
				const given = decode(Acts.DocCreate.input, input)
				const places = [given.project, given.task, given.under].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal("BadInput", "A doc goes in a project, on a task or under a doc: name one.")
				}
				const created = board.docs.create(
					{
						id: call.newId("doc"),
						title: given.title,
						text: given.markdown ?? "",
						home: homeOfDoc(given),
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return { done: `Started the doc ${given.title}`, doc: created.id }
			}
			case "DocWrite": {
				const given = decode(Acts.DocWrite.input, input)
				const doc = findDoc(given.doc)
				if (doc.body !== given.base) {
					throw refusal(
						"Changed",
						`The doc changed since you read it, so nothing was written. Its base is now ${doc.body}: read it again with get, then write.`,
					)
				}
				const saved = board.docs.save(doc.id, given.base, given.markdown, call.actor, key)
				return {
					done: saved.body === doc.body ? `${doc.title} already reads so` : `Wrote ${doc.title}`,
					doc: doc.id,
				}
			}
			case "DocRename": {
				const given = decode(Acts.DocRename.input, input)
				const doc = findDoc(given.doc)
				board.docs.edit(doc.id, "title", doc.title, given.title, call.actor, key)
				return { done: `Renamed ${doc.title} to ${given.title}`, doc: doc.id }
			}
			case "DocMove": {
				const given = decode(Acts.DocMove.input, input)
				const places = [given.task, given.under, given.top].filter((place) => place !== undefined)
				if (places.length !== 1) {
					throw refusal("BadInput", "Name one place: a task, a doc to go under, or top: true.")
				}
				const doc = findDoc(given.doc)
				const to = homeOfDoc(given)
				if (to !== doc.home) {
					board.docs.edit(doc.id, "home", doc.home, to, call.actor, key)
				}
				return { done: `Moved ${doc.title}`, doc: doc.id }
			}
			case "DocSetProject": {
				const given = decode(Acts.DocSetProject.input, input)
				const doc = findDoc(given.doc)
				const to = given.project === null ? null : findProject(given.project).id
				if (doc.home !== null) {
					throw refusal(
						"BadInput",
						"Only a doc at the top names a project. Move it to the top first.",
					)
				}
				if (to !== doc.project) {
					board.docs.edit(doc.id, "project", doc.project, to, call.actor, key)
				}
				return {
					done:
						given.project === null
							? `Took ${doc.title} out of its project`
							: `Put ${doc.title} in ${given.project}`,
					doc: doc.id,
				}
			}
			case "DocArchive":
			case "DocRestore": {
				const given = decode(Acts[command].input, input)
				const doc = findDoc(given.doc)
				const archive = command === "DocArchive"
				board.docs.edit(doc.id, "archived", !archive, archive, call.actor, key)
				return { done: `${archive ? "Archived" : "Restored"} ${doc.title}`, doc: doc.id }
			}
			case "LinkAttach":
			case "LinkDetach": {
				const given = decode(Acts[command].input, input)
				const home =
					given.task !== undefined
						? { homeType: "task" as const, task: findTask(given.task) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: undefined
				if (home === undefined) {
					throw refusal("BadInput", "Give the task's key or the project's name.")
				}
				const id = home.homeType === "task" ? home.task.id : home.project.id
				if (command === "LinkAttach") {
					const title = "title" in given ? given.title?.trim() : undefined
					board.attachments.attach(
						{
							id: call.newId("attachment"),
							homeType: home.homeType,
							home: id,
							address: given.address,
							title: title === undefined || title === "" ? given.address.slice(0, 300) : title,
						},
						call.actor,
						key,
					)
				} else {
					const attached = board.attachments
						.of(home.homeType, id)
						.find((each) => each.address === given.address)
					if (attached === undefined) {
						throw refusal("NotFound", "That address isn't attached here. get lists what is.")
					}
					board.attachments.edit(attached.id, false, true, call.actor, key)
				}
				const did = command === "LinkAttach" ? "Attached a link to" : "Detached a link from"
				return home.homeType === "task"
					? task(home.task.number, did)
					: { done: `${did} ${home.project.title}`, project: home.project.id }
			}
			case "UndoSession": {
				decode(Acts.UndoSession.input, input)
				const start = Date.parse(`${utcDayOf(call.actor.at)}T00:00:00.000Z`)
				const ran = undoLines(
					board.records,
					board.standingBy(call.actor.by, start, start + 86_400_000),
					call.actor,
					key,
				)
				return {
					done: `Put back ${ran.undone} of this agent's changes today${ran.left === 0 ? "" : `; ${ran.left} couldn't be, because they have changed since`}`,
				}
			}
			case "Undo": {
				const given = decode(Acts.Undo.input, input)
				// an agent puts back only what it changed itself, today: its own session's work
				const line = board.line(given.change)
				if (
					call.actor.kind === "agent" &&
					line !== undefined &&
					(line.by !== call.actor.by || utcDayOf(line.at) !== utcDayOf(call.actor.at))
				) {
					throw refusal(
						"NotYours",
						"An agent can undo only what it changed itself today. Ask a person to undo this one.",
					)
				}
				const undone = board.undo(given.change, call.actor, key)
				const done = `Undid change ${given.change}`
				if (undone.type === "project") {
					return { done, project: undone.record }
				}
				const number = board.tasks.get(undone.record)?.number
				return number === undefined ? { done } : task(number, `${done} on`)
			}
		}
	}

	const projectById = (id: string, call: DoorCall): ProjectSummary => {
		const [project] = board.projects.list({ ids: [id], archived: true }, { take: 1 }).entries
		if (project === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		return projectSummaryOf(project, call)
	}

	const findDoc = (id: string): Doc => {
		const doc = board.docs.get(id.trim())
		if (doc === undefined) {
			throw refusal(
				"NotFound",
				"That isn't here. A doc is named by its id: search finds docs by their words.",
			)
		}
		return doc
	}
	/** Where a command puts a doc: on a task, under a doc, or at the top. */
	const homeOfDoc = (given: {
		readonly task?: string | undefined
		readonly under?: string | undefined
	}) =>
		given.task !== undefined
			? `task:${findTask(given.task).id}`
			: given.under === undefined
				? null
				: `doc:${findDoc(given.under).id}`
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
