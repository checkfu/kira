import { AgentClient } from "@kira/core/Agent/AgentConnect.command"
import { AgentId } from "@kira/core/Agent/Agent.id"
import { Email } from "@kira/core/Email"
import { APP_URL_HEADER, taskPath, projectPath } from "@kira/core/Address"
import { actorText } from "@kira/core/Agent/Actor"
import { AGENT_HEADER, ACTOR_HEADER } from "@kira/core/Session.middleware"
import { TASK_PREFIX, WORKSPACE } from "@kira/core/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle, OPEN, Priority, Status, Title } from "@kira/tasks/Task.values"
import { taskKey } from "@kira/tasks/TaskCard"
import type { TaskCard, TaskDetails } from "@kira/tasks/TaskCard"
import type { ActivityEntry } from "@kira/tasks/TaskDetail.view"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectDescription, ProjectStatus, ProjectTitle } from "@kira/core/Project/Project.values"
import type { Day } from "@kira/core/Project/Project.values"
import type { TaskCardFilter } from "@kira/tasks/TaskCards.projection"
import type { ProjectWithProgress } from "@kira/tasks/TaskProjectSearch.query"
import type { AtLeast } from "@alchemy.run/domain/Query"
import type { ProjectActivityEntry } from "@kira/core/Project/ProjectDetail.view"
import type * as Domain from "@alchemy.run/domain"
import { operationsOf } from "@alchemy.run/domain/ReadRpcs"
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai"
import * as Context from "effect/Context"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"

/**
 * The MCP door: the tools a external agent gets (spec section 9). A fixed set,
 * so the list stays the same as apps add commands: whoami, search, get,
 * describe and act. Every call runs through WorkspaceApi in process, with
 * the request's headers, so the gate (Session, then Membership) checks the
 * agent on every call, exactly as it checks a person on the screens.
 *
 * Agents see plain text and keys such as KIR-12. The door opens sealed text
 * for them, seals what they write, and fills in `was` from the record when
 * they leave it out.
 */

const decodeEmail = Schema.decodeUnknownOption(Email)

const Key = Schema.String.annotate({ description: `A task's key, such as ${TASK_PREFIX}-12` })

const TaskSummary = Schema.Struct({
	key: Schema.String,
	title: Schema.String,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Schema.String),
	project: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	updatedAt: Schema.String,
	url: Schema.String.annotate({ description: "Where a person opens the task in the app" }),
})
type TaskSummary = typeof TaskSummary.Type

const ActivityLine = Schema.Struct({
	by: Schema.String.annotate({
		description: 'Who did it: a person\'s name, or "Ada via Claude" for an agent acting for Ada',
	}),
	did: Schema.String,
	from: Schema.NullOr(Schema.String),
	to: Schema.NullOr(Schema.String),
	at: Schema.String,
})

const TaskInFull = Schema.Struct({
	...TaskSummary.fields,
	description: Schema.String,
	filedAt: Schema.String,
	activity: Schema.Array(ActivityLine),
})
type TaskInFull = typeof TaskInFull.Type

const ProjectName = Schema.String.annotate({ description: "A project's name, as search shows it" })

/** A day the calendar has: 2027-02-30 is refused, not rolled over into March. */
const isCalendarDay = (text: string) => {
	const date = new Date(`${text}T00:00:00Z`)
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

const DayText = Schema.String.check(
	Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
	Schema.makeFilter((text) => isCalendarDay(text) || "Expected a day the calendar has"),
).annotate({
	description: "A day, such as 2027-03-31",
})

const ProjectSummary = Schema.Struct({
	name: Schema.String,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Schema.String),
	start: Schema.NullOr(Schema.String),
	target: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	progress: Schema.Struct({ done: Schema.Int, total: Schema.Int }),
	url: Schema.String.annotate({ description: "Where a person opens the project in the app" }),
})
type ProjectSummary = typeof ProjectSummary.Type

const ProjectInFull = Schema.Struct({
	...ProjectSummary.fields,
	description: Schema.String,
	tasks: Schema.Array(TaskSummary),
	activity: Schema.Array(ActivityLine),
})
type ProjectInFull = typeof ProjectInFull.Type

/** Why the door refused: the model can read it and try again. */
const Refused = Schema.Struct({ refused: Schema.String, reason: Schema.String })
type Refused = typeof Refused.Type

const refused = (refused: string, reason: string): Refused => ({ refused, reason })

const Assignee = Schema.NullOr(Schema.String).annotate({
	description: '"me", a person\'s email or name, or null for nobody',
})

/**
 * Joining the workspace and connecting an agent: a person does these, never an
 * agent. Code sessions too: the server's Code routes start one together with
 * the run that does the work, so the door alone could only record a session
 * nothing runs.
 */
const NOT_FOR_AGENTS = [
	"JoinWorkspace",
	"AgentConnect",
	"AgentDisconnect",
	"CodeSessionStart",
	"CodeSessionAttach",
	"CodeSessionFail",
	"CodeSessionRename",
	"CodeSessionMove",
	"CodeSessionArchive",
	"CodeSessionRestore",
	"TaskImport",
] as const

type Command = Exclude<
	Domain.Api.CommandsOf<typeof WorkspaceApi>["tag"],
	(typeof NOT_FOR_AGENTS)[number]
>

interface Act {
	readonly does: string
	readonly input: Schema.Top & { readonly DecodingServices: never }
}

/** What each command an agent may run takes, in plain words and keys. */
const Acts = {
	TaskFile: {
		does: "File a new task. Answers with the task, including its key.",
		input: Schema.Struct({
			title: Title,
			description: Schema.optional(Schema.String),
			status: Schema.optional(Status),
			priority: Schema.optional(Priority),
			assignee: Schema.optional(Assignee),
			project: Schema.optional(ProjectName),
		}),
	},
	TaskRename: {
		does: "Change a task's title. `was` is the title you saw; left out, the current one.",
		input: Schema.Struct({ task: Key, title: Title, was: Schema.optional(Schema.String) }),
	},
	TaskDescribe: {
		does: "Replace a task's description. `was` is the description you saw; left out, the current one.",
		input: Schema.Struct({
			task: Key,
			description: Schema.String,
			was: Schema.optional(Schema.String),
		}),
	},
	TaskSetStatus: {
		does: "Set a task's status.",
		input: Schema.Struct({ task: Key, status: Status, was: Schema.optional(Status) }),
	},
	TaskSetPriority: {
		does: "Set a task's priority.",
		input: Schema.Struct({ task: Key, priority: Priority, was: Schema.optional(Priority) }),
	},
	TaskAssign: {
		does: 'Assign a task to a person: "me", their email, or null to unassign.',
		input: Schema.Struct({
			task: Key,
			assignee: Assignee,
			was: Schema.optional(Assignee),
		}),
	},
	TaskArchive: {
		does: "Put a task away. Its number is never reused. Undone by TaskRestore.",
		input: Schema.Struct({ task: Key }),
	},
	TaskRestore: {
		does: "Bring an archived task back.",
		input: Schema.Struct({ task: Key }),
	},
	TaskSetProject: {
		does: "Put a task in a project, by the project's name, or take it out with null.",
		input: Schema.Struct({
			task: Key,
			project: Schema.NullOr(ProjectName),
			was: Schema.optional(Schema.NullOr(ProjectName)),
		}),
	},
	ProjectCreate: {
		does: "Start a project. Its lead is a person; dates are days such as 2027-03-31. Answers with the project.",
		input: Schema.Struct({
			name: Title,
			description: Schema.optional(Schema.String),
			status: Schema.optional(ProjectStatus),
			priority: Schema.optional(Priority),
			lead: Schema.optional(Assignee),
			start: Schema.optional(Schema.NullOr(DayText)),
			target: Schema.optional(Schema.NullOr(DayText)),
		}),
	},
	ProjectRename: {
		does: "Rename a project.",
		input: Schema.Struct({ project: ProjectName, name: Title }),
	},
	ProjectDescribe: {
		does: "Replace a project's description. `was` is the description you saw; left out, the current one.",
		input: Schema.Struct({
			project: ProjectName,
			description: Schema.String,
			was: Schema.optional(Schema.String),
		}),
	},
	ProjectSetStatus: {
		does: "Set a project's status. Completing or canceling one archives nothing.",
		input: Schema.Struct({
			project: ProjectName,
			status: ProjectStatus,
			was: Schema.optional(ProjectStatus),
		}),
	},
	ProjectSetPriority: {
		does: "Set a project's priority.",
		input: Schema.Struct({
			project: ProjectName,
			priority: Priority,
			was: Schema.optional(Priority),
		}),
	},
	ProjectSetLead: {
		does: 'Name the person who leads a project: "me", their email, or null for no one.',
		input: Schema.Struct({ project: ProjectName, lead: Assignee, was: Schema.optional(Assignee) }),
	},
	ProjectSetStart: {
		does: "Set the day a project starts, or null. A start after the target moves the target too.",
		input: Schema.Struct({ project: ProjectName, start: Schema.NullOr(DayText) }),
	},
	ProjectSetTarget: {
		does: "Set the day a project should be done, or null. A target before the start moves the start too.",
		input: Schema.Struct({ project: ProjectName, target: Schema.NullOr(DayText) }),
	},
	ProjectArchive: {
		does: "Put a project away. Its tasks stay where they are. Undone by ProjectRestore.",
		input: Schema.Struct({ project: ProjectName }),
	},
	ProjectRestore: {
		does: "Bring an archived project back.",
		input: Schema.Struct({ project: ProjectName }),
	},
} as const satisfies Record<Command, Act>
/**
 * Every command an agent may run: every command the workspace serves, from the
 * model, but the ones a person runs for themselves. A command the model gains
 * has no act until the door says how an agent names its inputs, and until then
 * Acts does not compile.
 */
const isCommand = (name: string): name is Command => Object.hasOwn(Acts, name)

const COMMANDS = operationsOf(WorkspaceApi.serves).flatMap((op) =>
	op.operation === "send" && isCommand(op.name) ? [op.name] : [],
)

const Whoami = Tool.make("whoami", {
	description: "Which agent this is, the person it acts for, and its session today.",
	success: Schema.Struct({
		agent: Schema.String,
		for: Schema.Struct({ email: Schema.String, name: Schema.String }),
		session: Schema.String,
		door: Schema.String,
	}),
	failure: Refused,
	failureMode: "return",
})
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true)
	.annotate(Tool.OpenWorld, false)

const Search = Tool.make("search", {
	description: `Find tasks by words in the title or by key (${TASK_PREFIX}-12), newest first, and the projects whose names match. Leave text out to list every task the filters allow, and every project. Pass the cursor of one answer as after to read the next page.`,
	parameters: Schema.Struct({
		text: Schema.optional(Schema.String),
		status: Schema.optional(
			Schema.Union([Status, Schema.Literal("open")]).annotate({
				description: 'One status, or "open" for every task not done, canceled or a duplicate',
			}),
		),
		project: Schema.optional(
			ProjectName.annotate({ description: 'Only tasks in this project, or "none"' }),
		),
		assignee: Schema.optional(
			Schema.String.annotate({ description: '"me", a person\'s email or name, or "none"' }),
		),
		archived: Schema.optional(
			Schema.Boolean.annotate({ description: "Include archived tasks. Default false." }),
		),
		limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
		after: Schema.optional(
			Schema.String.annotate({
				description: "The cursor an earlier answer gave, for its next page",
			}),
		),
	}),
	success: Schema.Struct({
		tasks: Schema.Array(TaskSummary),
		more: Schema.Boolean,
		cursor: Schema.NullOr(Schema.String).annotate({
			description: "Pass as after for the next page; null on the last",
		}),
		projects: Schema.Array(ProjectSummary),
	}),
	failure: Refused,
	failureMode: "return",
})
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true)
	.annotate(Tool.OpenWorld, false)

const Get = Tool.make("get", {
	description:
		"Read one task in full by its key, or one project by its name: description, fields, activity, and a project's tasks.",
	parameters: Schema.Struct({
		key: Schema.optional(Key),
		project: Schema.optional(ProjectName),
	}),
	success: Schema.Struct({
		task: Schema.optional(TaskInFull),
		project: Schema.optional(ProjectInFull),
	}),
	failure: Refused,
	failureMode: "return",
})
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true)
	.annotate(Tool.OpenWorld, false)

const Describe = Tool.make("describe", {
	description: "List the commands act can run, with what each takes.",
	success: Schema.Struct({
		commands: Schema.Array(
			Schema.Struct({ name: Schema.String, does: Schema.String, input: Schema.Unknown }),
		),
	}),
	failure: Refused,
	failureMode: "return",
})
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true)
	.annotate(Tool.OpenWorld, false)

const Act = Tool.make("act", {
	description:
		"Run one command (see describe). Answers with a summary of the task or project as it is now: its fields, without the description, activity or a project's tasks (get reads those). Send the same `key` again and the command runs once.",
	parameters: Schema.Struct({
		command: Schema.Literals(COMMANDS),
		input: Schema.Record(Schema.String, Schema.Unknown),
		key: Schema.optional(
			Schema.String.annotate({ description: "Any string; a retry with the same key runs once" }),
		),
	}),
	success: Schema.Struct({
		done: Schema.String,
		task: Schema.optional(TaskSummary),
		project: Schema.optional(ProjectSummary),
	}),
	failure: Refused,
	failureMode: "return",
})
	// Nothing an act does destroys anything: every change can be undone, and archive is restored.
	.annotate(Tool.Destructive, false)
	.annotate(Tool.OpenWorld, false)

export const DoorTools = Toolkit.make(Whoami, Search, Get, Describe, Act)

const keyOf = taskKey

const numberOfKey = (key: string) => {
	const digits = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key.trim())?.[1]
	return digits === undefined ? undefined : Number(digits)
}

const said: Record<ActivityEntry["kind"], string> = {
	filed: "filed the task",
	title: "renamed it",
	status: "set the status",
	priority: "set the priority",
	assignee: "assigned it",
	project: "moved it to a project",
	archived: "archived it",
	restored: "restored it",
}

const saidOfProject: Record<ProjectActivityEntry["kind"], string> = {
	created: "created the project",
	title: "renamed it",
	status: "set the status",
	priority: "set the priority",
	lead: "set the lead",
	start: "set the start",
	target: "set the target",
	archived: "archived it",
	restored: "restored it",
}

/** 20270331 as 2027-03-31, and back. */
const dayText = (day: Day | null) => {
	if (day === null) {
		return null
	}
	const digits = String(day)
	return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
}
const dayOf = (text: string | null | undefined): Day | null =>
	text === null || text === undefined ? null : Number(text.replaceAll("-", ""))

interface Sealed {
	readonly subject: string
	readonly box: string
}

const isSealed = (value: string | Sealed | null): value is Sealed =>
	typeof value === "object" && value !== null

/** Why a call failed, in words a model can act on. */
const reasonOf = (error: unknown): Refused => {
	const tag =
		typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : "Failed"
	switch (tag) {
		case "Unauthorized":
			return refused(tag, "This agent was disconnected, or its person has left the workspace.")
		case "Changed":
			return refused(tag, "Someone changed this since you read it. Read it again with get.")
		case "Archived":
			return refused(tag, "The task is archived. Restore it first with TaskRestore.")
		case "NotActive":
			return refused(tag, "That person hasn't joined the workspace.")
		case "TaskNotFiled":
			return refused(tag, "There's no such task.")
		case "ProjectNotCreated":
			return refused(tag, "There's no such project.")
		case "ProjectIsArchived":
			return refused(tag, "That project is archived. Restore it first with ProjectRestore.")
		case "TaskTargetBeforeStart":
			return refused(tag, "The target is before the start. Pick a target on or after the start.")
		case "CommandIdReused":
			return refused(tag, "This key was used for a different command. Use a new key.")
		default:
			return refused(tag, `The command was refused (${tag}).`)
	}
}

const textOf = (texts: Readonly<Record<string, string>>, sealed: Sealed) => texts[sealed.box] ?? ""

const decode = <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	input: unknown,
) =>
	Schema.decodeUnknownEffect(schema)(input, { onExcessProperty: "error" }).pipe(
		Effect.mapError((error) =>
			refused("BadInput", `${error.message}\n(describe lists what each command takes)`),
		),
	)

const isRefused = Schema.is(Refused)

/** The task or project an act's input names. */
const decodeNamed = Schema.decodeUnknownOption(
	Schema.Struct({ task: Schema.optional(Schema.String), project: Schema.optional(Schema.String) }),
)

const isWrite = (value: unknown): value is AtLeast =>
	typeof value === "object" &&
	value !== null &&
	"stream" in value &&
	typeof value.stream === "string" &&
	"version" in value &&
	typeof value.version === "number"

/**
 * The writes a command's receipt names: its own stream and version, or for a
 * decision, one commit per record it wrote.
 */
const writesOf = (receipt: unknown): ReadonlyArray<AtLeast> => {
	const commits =
		typeof receipt === "object" && receipt !== null && "commits" in receipt
			? receipt.commits
			: undefined
	const listed: ReadonlyArray<unknown> = Array.isArray(commits) ? commits : []
	const all = [receipt, ...listed].filter(isWrite)
	return all.map(({ stream, version, sig }) => ({
		stream,
		version,
		...(sig === undefined ? {} : { sig }),
	}))
}

/** Every failure becomes a refusal with a reason. */
const refusing = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	effect.pipe(Effect.mapError((error) => (isRefused(error) ? error : reasonOf(error))))

/** A path in the app as a link a person can open: on the app's origin when the door named it. */
type Link = (path: string) => string

const summaryOf = (
	card: TaskCard,
	texts: Readonly<Record<string, string>>,
	nameOf: (id: string | null) => string | null,
	at: Link,
): TaskSummary => ({
	key: keyOf(card),
	title: textOf(texts, card.title),
	status: card.status,
	priority: card.priority,
	assignee: card.assignee,
	project: nameOf(card.project),
	archived: card.archived,
	updatedAt: DateTime.formatIso(card.updatedAt),
	url: at(taskPath(card.number)),
})

const projectSummaryOf = (
	project: ProjectWithProgress,
	texts: Readonly<Record<string, string>>,
	at: Link,
): ProjectSummary => ({
	name: textOf(texts, project.title),
	status: project.status,
	priority: project.priority,
	lead: project.lead,
	start: dayText(project.start),
	target: dayText(project.target),
	archived: project.archived,
	progress: project.progress,
	url: at(projectPath(project.id)),
})

/** The writes this call has made, so what it reads next includes them. */
class Sent extends Context.Service<Sent, Ref.Ref<ReadonlyArray<AtLeast>>>()("Door/Sent") {}

/** At most this many pages are read to answer one call. */
const MAX_PAGES = 25

export const DoorHandlers = DoorTools.toLayer(
	Effect.gen(function* () {
		const client = yield* WorkspaceApi.clientInProcess
		const random = yield* SecureRandom.SecureRandom
		const headers = Effect.map(
			Effect.serviceOption(HttpServerRequest),
			Option.match({ onNone: () => Headers.empty, onSome: (request) => request.headers }),
		)
		const link = Effect.map(headers, (h): Link => {
			const origin = Option.getOrUndefined(Headers.get(h, APP_URL_HEADER))
			return (path) => (origin === undefined ? path : new URL(path, origin).toString())
		})
		const who = Effect.flatMap(headers, (h) =>
			Effect.fromOption(
				Option.all({
					person: Option.flatMap(Headers.get(h, ACTOR_HEADER), decodeEmail),
					agent: Headers.get(h, AGENT_HEADER),
				}),
			).pipe(Effect.mapError(() => refused("Unauthorized", "This call has no agent."))),
		)

		/** The receipts of the writes this call has made, for reads to wait on. */
		const sent = Effect.flatMap(Effect.serviceOption(Sent), (ref) =>
			Option.isSome(ref) ? Ref.get(ref.value) : Effect.succeed<ReadonlyArray<AtLeast>>([]),
		)

		/** One page of tasks, newest first, including this call's own writes. */
		const taskPage = (
			filter: TaskCardFilter,
			page: { readonly after?: string | undefined; readonly take: number },
		) =>
			Effect.gen(function* () {
				const h = yield* headers
				const atLeast = yield* sent
				return yield* client.TaskSearch(filter, {
					headers: h,
					take: page.take,
					...(page.after === undefined ? {} : { after: page.after }),
					...(atLeast.length === 0 ? {} : { atLeast }),
				})
			})

		/** Every task a filter wants, a page at a time. */
		const allTasks = (filter: TaskCardFilter) =>
			Effect.gen(function* () {
				const cards: Array<TaskCard> = []
				let after: string | undefined
				for (let pages = 0; pages < MAX_PAGES; pages++) {
					const page = yield* taskPage(filter, { after, take: 200 })
					cards.push(...page.entries)
					if (page.cursor === null) {
						break
					}
					after = page.cursor
				}
				return cards
			})

		/** Every project, archived ones included, with its progress. */
		const allProjects = Effect.gen(function* () {
			const h = yield* headers
			const atLeast = yield* sent
			const projects: Array<ProjectWithProgress> = []
			let after: string | undefined
			for (let pages = 0; pages < MAX_PAGES; pages++) {
				const page = yield* client.TaskProjectSearch(
					{ archived: true },
					{
						headers: h,
						take: 200,
						...(after === undefined ? {} : { after }),
						...(atLeast.length === 0 ? {} : { atLeast }),
					},
				)
				projects.push(...page.entries)
				if (page.cursor === null) {
					break
				}
				after = page.cursor
			}
			return projects
		})

		const open = (sealed: ReadonlyArray<Sealed>) =>
			sealed.length === 0
				? Effect.succeed<Readonly<Record<string, string>>>({})
				: Effect.flatMap(headers, (h) =>
						client.OpenTexts(
							{ texts: sealed.map(({ subject, box }) => ({ subject, box })) },
							{ headers: h },
						),
					)

		/** Every project, with its title opened, and the name of a project by its id. */
		const projectsNamed = Effect.gen(function* () {
			const projects = yield* allProjects
			const texts = yield* open(projects.map((project) => project.title))
			const nameOf = (id: string | null) => {
				const project = id === null ? undefined : projects.find((p) => p.id === id)
				return project === undefined ? null : textOf(texts, project.title)
			}
			return { projects, texts, nameOf }
		})

		const findCard = (key: string) =>
			Effect.gen(function* () {
				const number = numberOfKey(key)
				const page =
					number === undefined
						? undefined
						: yield* taskPage({ number, archived: true }, { take: 1 })
				const card = page?.entries[0]
				return card === undefined
					? yield* Effect.fail(
							refused(
								"TaskNotFiled",
								`There's no task ${key}. Keys look like ${TASK_PREFIX}-12: search lists them.`,
							),
						)
					: card
			})

		/** A project by its name (any case) or its id. Two projects with the name is a question back. */
		const findProject = (name: string) =>
			Effect.gen(function* () {
				const { projects, texts } = yield* projectsNamed
				const wanted = name.trim().toLowerCase()
				const found = projects.filter(
					(project) =>
						project.id === name || textOf(texts, project.title).trim().toLowerCase() === wanted,
				)
				const live = found.filter((project) => !project.archived)
				const [only] = live.length === 1 ? live : found
				if (only === undefined) {
					return yield* Effect.fail(
						refused(
							"ProjectNotCreated",
							`There's no project named ${name}. Search lists the projects.`,
						),
					)
				}
				if (found.length > 1 && live.length !== 1) {
					return yield* Effect.fail(
						refused("Ambiguous", `More than one project is named ${name}. Rename one first.`),
					)
				}
				return only
			})

		/**
		 * The person an agent names: "me", or a member's email or name, any case.
		 * Anyone else is refused with who there is, so the agent can ask again.
		 */
		const personNamed = (value: string, me: Email) =>
			Effect.gen(function* () {
				if (value === "me") {
					return me
				}
				const directory = yield* client.Directory.get(WORKSPACE, { headers: yield* headers })
				const people = Object.values(directory?.people ?? {})
				const texts = yield* open(people.map((entry) => entry.name))
				const wanted = value.trim().toLowerCase()
				const named = people.filter(
					(entry) =>
						entry.email.toLowerCase() === wanted ||
						textOf(texts, entry.name).trim().toLowerCase() === wanted,
				)
				const [only, ...others] = named
				if (only !== undefined && others.length === 0) {
					return only.email
				}
				const everyone = people.map((entry) => `${textOf(texts, entry.name)} <${entry.email}>`)
				return yield* Effect.fail(
					refused(
						only === undefined ? "NotAMember" : "Ambiguous",
						only === undefined
							? `No one in the workspace is ${value}. The people here: ${everyone.join(", ")}.`
							: `More than one person is ${value}. Give an email: ${everyone.join(", ")}.`,
					),
				)
			})

		const assigneeOf = (value: string | null | undefined, me: Email) =>
			value === null || value === undefined ? Effect.succeed(null) : personNamed(value, me)

		/**
		 * Agents name projects, so no two live projects share a name: a second
		 * one would make every command that names it ambiguous.
		 */
		const nameIsFree = (name: string, except: ProjectId | undefined) =>
			Effect.gen(function* () {
				const { projects, texts } = yield* projectsNamed
				const wanted = name.trim().toLowerCase()
				const taken = projects.some(
					(project) =>
						!project.archived &&
						project.id !== except &&
						textOf(texts, project.title).trim().toLowerCase() === wanted,
				)
				if (taken) {
					return yield* Effect.fail(
						refused(
							"ProjectNameTaken",
							`There's already a project named ${name}. Use it, or pick another name.`,
						),
					)
				}
			})

		const projectIdOf = (name: string | null | undefined) =>
			name === null || name === undefined
				? Effect.succeed(null)
				: Effect.map(findProject(name), (project) => project.id)

		const inFull = (card: TaskCard) =>
			Effect.gen(function* () {
				const h = yield* headers
				const at = yield* link
				const { texts: names, nameOf } = yield* projectsNamed
				const titles = { ...names, ...(yield* open([card.title])) }
				const detail = yield* client.TaskDetail.get(card.id, { headers: h })
				const task: TaskDetails | undefined = detail?.task ?? undefined
				const activity: ReadonlyArray<ActivityEntry> = detail?.activity ?? []
				const sealed = [
					...(task === undefined ? [] : [task.description]),
					...activity.flatMap(({ from, to }) => [from, to].filter(isSealed)),
				]
				const texts = { ...titles, ...(yield* open(sealed)) }
				const shown = (kind: ActivityEntry["kind"], value: string | Sealed | null) =>
					value === null
						? null
						: isSealed(value)
							? textOf(texts, value)
							: kind === "project"
								? (nameOf(value) ?? value)
								: value
				const who = yield* actors
				const full: TaskInFull = {
					...summaryOf(card, texts, nameOf, at),
					description: task === undefined ? "" : textOf(texts, task.description),
					filedAt: DateTime.formatIso(card.filedAt),
					activity: activity.map((line) => ({
						by: who(line.by),
						did: said[line.kind],
						from: shown(line.kind, line.from),
						to: shown(line.kind, line.to),
						at: DateTime.formatIso(line.at),
					})),
				}
				return full
			})

		/**
		 * Who did something, as the app names them: a person by name, and an
		 * agent's work as its person's, via the agent ("Ada via Claude").
		 */
		const actors = Effect.gen(function* () {
			const h = yield* headers
			const directory = yield* client.Directory.get(WORKSPACE, { headers: h })
			const agents = yield* client.Agents.get(WORKSPACE, { headers: h })
			const people = Object.values(directory?.people ?? {})
			const connected = Object.entries(agents?.agents ?? {})
			const texts = yield* open([
				...people.map((entry) => entry.name),
				...connected.map(([, entry]) => entry.client),
			])
			const personName = (email: string) => {
				const entry = people.find((each) => each.email === email)
				return entry === undefined ? email : textOf(texts, entry.name)
			}
			return (by: string) => {
				const agent = connected.find(([id]) => id === by)?.[1]
				return actorText(
					agent === undefined
						? { name: personName(by) }
						: { name: personName(agent.owner), via: textOf(texts, agent.client) },
				)
			}
		})

		/**
		 * A task's fields, as an act answers. An agent filing a batch reads this
		 * after every command, so it leaves out what get is for.
		 */
		const inBrief = (card: TaskCard) =>
			Effect.gen(function* () {
				const at = yield* link
				const { texts: names, nameOf } = yield* projectsNamed
				return summaryOf(card, { ...names, ...(yield* open([card.title])) }, nameOf, at)
			})

		/** A project's fields, as an act answers. */
		const projectInBrief = (project: ProjectWithProgress) =>
			Effect.gen(function* () {
				const at = yield* link
				return projectSummaryOf(project, yield* open([project.title]), at)
			})

		const projectInFull = (project: ProjectWithProgress) =>
			Effect.gen(function* () {
				const h = yield* headers
				const at = yield* link
				const { texts: names, nameOf } = yield* projectsNamed
				const cards = yield* allTasks({ project: project.id })
				const titles = { ...names, ...(yield* open(cards.map((card) => card.title))) }
				const detail = yield* client.ProjectDetail.get(project.id, { headers: h })
				const activity: ReadonlyArray<ProjectActivityEntry> = detail?.activity ?? []
				const description = detail?.project?.description
				const texts = {
					...titles,
					...(yield* open([
						...(description === undefined ? [] : [description]),
						...activity.flatMap(({ from, to }) =>
							[from, to].filter((value) => typeof value === "object" && value !== null),
						),
					])),
				}
				const shown = (value: string | number | Sealed | null) =>
					value === null
						? null
						: typeof value === "number"
							? dayText(value)
							: isSealed(value)
								? textOf(texts, value)
								: value
				const who = yield* actors
				const full: ProjectInFull = {
					...projectSummaryOf(project, texts, at),
					description: description === undefined ? "" : textOf(texts, description),
					tasks: cards.map((card) => summaryOf(card, texts, nameOf, at)),
					activity: activity.map((line) => ({
						by: who(line.by),
						did: saidOfProject[line.kind],
						from: shown(line.from),
						to: shown(line.to),
						at: DateTime.formatIso(line.at),
					})),
				}
				return full
			})

		/** Run one command as this agent, strongly consistent, at most once per key. */
		const run = <A, E>(
			send: (options: {
				readonly headers: Headers.Headers
				readonly consistency: "strong"
				readonly commandId?: string
			}) => Effect.Effect<A, E>,
			key: string | undefined,
		) =>
			Effect.gen(function* () {
				const h = yield* headers
				const { agent } = yield* who
				const receipt = yield* send({
					headers: h,
					consistency: "strong",
					...(key === undefined ? {} : { commandId: `${agent}:${key}` }),
				})
				const ref = yield* Effect.serviceOption(Sent)
				if (Option.isSome(ref)) {
					yield* Ref.update(ref.value, (receipts) => [...receipts, ...writesOf(receipt)])
				}
				return receipt
			}).pipe(Effect.mapError(reasonOf))

		/**
		 * A new record's id. With a key it is worked out from the agent and the key, so a retry
		 * names the same record and runs once even when nothing else it writes is shared.
		 */
		const newId = (key: string | undefined) =>
			key === undefined
				? Effect.map(random.uuidV4(), (uuid) => uuid.replaceAll("-", ""))
				: Effect.flatMap(who, ({ agent }) =>
						Effect.promise(() =>
							crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${agent}:${key}`)),
						).pipe(
							Effect.map((digest) =>
								Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
									byte.toString(16).padStart(2, "0"),
								).join(""),
							),
						),
					)

		/** The text `was` names: the record's own reference when it matches what the agent saw. */
		const wasText = (current: Sealed, saw: string | undefined) =>
			saw === undefined
				? Effect.succeed(current.box)
				: Effect.flatMap(open([current]), (texts) =>
						textOf(texts, current) === saw
							? Effect.succeed(current.box)
							: Effect.fail(
									refused("Changed", "It changed since you read it. Read it again with get."),
								),
					)

		const act = (command: Command, input: unknown, key: string | undefined) =>
			Effect.gen(function* () {
				const { person } = yield* who
				switch (command) {
					case "TaskFile": {
						const given = yield* decode(Acts.TaskFile.input, input)
						const assignee = yield* assigneeOf(given.assignee, person)
						const taskId = TaskId.make(`task_${yield* newId(key)}`)
						const project = yield* projectIdOf(given.project)
						const { reply } = yield* run(
							(options) =>
								client.TaskFile(
									{
										taskId,
										title: TaskTitle.plain(taskId, given.title),
										description: TaskDescription.plain(taskId, given.description ?? ""),
										status: given.status ?? "backlog",
										priority: given.priority ?? "none",
										assignee,
										project,
									},
									options,
								),
							key,
						)
						return { done: `Filed ${TASK_PREFIX}-${reply.number}`, task: `${reply.number}` }
					}
					case "TaskRename": {
						const given = yield* decode(Acts.TaskRename.input, input)
						const card = yield* findCard(given.task)
						const was = yield* wasText(card.title, given.was)
						yield* run(
							(options) =>
								client.TaskRename(
									{ taskId: card.id, was, title: TaskTitle.plain(card.id, given.title) },
									options,
								),
							key,
						)
						return { done: `Renamed ${keyOf(card)}`, task: given.task }
					}
					case "TaskDescribe": {
						const given = yield* decode(Acts.TaskDescribe.input, input)
						const card = yield* findCard(given.task)
						const h = yield* headers
						const detail = yield* client.TaskDetail.get(card.id, { headers: h }).pipe(
							Effect.mapError(reasonOf),
						)
						const description = detail?.task?.description
						if (description === undefined) {
							return yield* Effect.fail(refused("TaskNotFiled", "There's no such task."))
						}
						const was = yield* wasText(description, given.was)
						yield* run(
							(options) =>
								client.TaskDescribe(
									{
										taskId: card.id,
										was,
										description: TaskDescription.plain(card.id, given.description),
									},
									options,
								),
							key,
						)
						return { done: `Described ${keyOf(card)}`, task: given.task }
					}
					case "TaskSetStatus": {
						const given = yield* decode(Acts.TaskSetStatus.input, input)
						const card = yield* findCard(given.task)
						yield* run(
							(options) =>
								client.TaskSetStatus(
									{ taskId: card.id, was: given.was ?? card.status, status: given.status },
									options,
								),
							key,
						)
						return { done: `Set the status of ${keyOf(card)}`, task: given.task }
					}
					case "TaskSetPriority": {
						const given = yield* decode(Acts.TaskSetPriority.input, input)
						const card = yield* findCard(given.task)
						yield* run(
							(options) =>
								client.TaskSetPriority(
									{
										taskId: card.id,
										was: given.was ?? card.priority,
										priority: given.priority,
									},
									options,
								),
							key,
						)
						return { done: `Set the priority of ${keyOf(card)}`, task: given.task }
					}
					case "TaskAssign": {
						const given = yield* decode(Acts.TaskAssign.input, input)
						const assignee = yield* assigneeOf(given.assignee, person)
						const card = yield* findCard(given.task)
						const was =
							given.was === undefined ? card.assignee : yield* assigneeOf(given.was, person)
						yield* run(
							(options) =>
								client.TaskAssign(
									{
										taskId: card.id,
										was,
										assignee,
									},
									options,
								),
							key,
						)
						return {
							done:
								assignee === null
									? `Unassigned ${keyOf(card)}`
									: `Assigned ${keyOf(card)} to ${assignee}`,
							task: given.task,
						}
					}
					case "TaskArchive": {
						const given = yield* decode(Acts.TaskArchive.input, input)
						const card = yield* findCard(given.task)
						yield* run((options) => client.TaskArchive({ taskId: card.id }, options), key)
						return { done: `Archived ${keyOf(card)}`, task: given.task }
					}
					case "TaskRestore": {
						const given = yield* decode(Acts.TaskRestore.input, input)
						const card = yield* findCard(given.task)
						yield* run((options) => client.TaskRestore({ taskId: card.id }, options), key)
						return { done: `Restored ${keyOf(card)}`, task: given.task }
					}
					case "TaskSetProject": {
						const given = yield* decode(Acts.TaskSetProject.input, input)
						const card = yield* findCard(given.task)
						const project = yield* projectIdOf(given.project)
						const was = given.was === undefined ? card.project : yield* projectIdOf(given.was)
						yield* run(
							(options) =>
								client.TaskSetProject(
									{ taskId: card.id, was: was === null ? null : ProjectId.make(was), project },
									options,
								),
							key,
						)
						return {
							done:
								project === null
									? `Took ${keyOf(card)} out of its project`
									: `Moved ${keyOf(card)} to ${given.project}`,
							task: given.task,
						}
					}
					case "ProjectCreate": {
						const given = yield* decode(Acts.ProjectCreate.input, input)
						const lead = yield* assigneeOf(given.lead, person)
						const projectId = ProjectId.make(`project_${yield* newId(key)}`)
						if ((yield* allProjects).some((project) => project.id === projectId)) {
							return { done: `Created the project ${given.name}`, project: projectId }
						}
						yield* nameIsFree(given.name, undefined)
						yield* run(
							(options) =>
								client.ProjectCreate(
									{
										projectId,
										title: ProjectTitle.plain(projectId, given.name),
										description: ProjectDescription.plain(projectId, given.description ?? ""),
										status: given.status ?? "backlog",
										priority: given.priority ?? "none",
										lead,
										start: dayOf(given.start),
										target: dayOf(given.target),
									},
									options,
								),
							key,
						)
						return { done: `Created the project ${given.name}`, project: projectId }
					}
					case "ProjectRename": {
						const given = yield* decode(Acts.ProjectRename.input, input)
						const project = yield* findProject(given.project)
						yield* nameIsFree(given.name, project.id)
						yield* run(
							(options) =>
								client.ProjectRename(
									{
										projectId: project.id,
										was: project.title.box,
										title: ProjectTitle.plain(project.id, given.name),
									},
									options,
								),
							key,
						)
						return { done: `Renamed ${given.project} to ${given.name}`, project: project.id }
					}
					case "ProjectDescribe": {
						const given = yield* decode(Acts.ProjectDescribe.input, input)
						const project = yield* findProject(given.project)
						const h = yield* headers
						const detail = yield* client.ProjectDetail.get(project.id, { headers: h }).pipe(
							Effect.mapError(reasonOf),
						)
						const description = detail?.project?.description
						if (description === undefined) {
							return yield* Effect.fail(refused("ProjectNotCreated", "There's no such project."))
						}
						const was = yield* wasText(description, given.was)
						yield* run(
							(options) =>
								client.ProjectDescribe(
									{
										projectId: project.id,
										was,
										description: ProjectDescription.plain(project.id, given.description),
									},
									options,
								),
							key,
						)
						return { done: `Described ${given.project}`, project: project.id }
					}
					case "ProjectSetStatus": {
						const given = yield* decode(Acts.ProjectSetStatus.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.ProjectSetStatus(
									{
										projectId: project.id,
										was: given.was ?? project.status,
										status: given.status,
									},
									options,
								),
							key,
						)
						return { done: `Set the status of ${given.project}`, project: project.id }
					}
					case "ProjectSetPriority": {
						const given = yield* decode(Acts.ProjectSetPriority.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.ProjectSetPriority(
									{
										projectId: project.id,
										was: given.was ?? project.priority,
										priority: given.priority,
									},
									options,
								),
							key,
						)
						return { done: `Set the priority of ${given.project}`, project: project.id }
					}
					case "ProjectSetLead": {
						const given = yield* decode(Acts.ProjectSetLead.input, input)
						const lead = yield* assigneeOf(given.lead, person)
						const project = yield* findProject(given.project)
						const was =
							given.was === undefined ? project.lead : yield* assigneeOf(given.was, person)
						yield* run(
							(options) => client.ProjectSetLead({ projectId: project.id, was, lead }, options),
							key,
						)
						return { done: `Set the lead of ${given.project}`, project: project.id }
					}
					case "ProjectSetStart": {
						const given = yield* decode(Acts.ProjectSetStart.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.ProjectSetStart(
									{ projectId: project.id, was: project.start, start: dayOf(given.start) },
									options,
								),
							key,
						)
						const start = dayOf(given.start)
						return {
							done:
								start !== null && project.target !== null && start > project.target
									? `Set the start of ${given.project}, and moved its target to the same day`
									: `Set the start of ${given.project}`,
							project: project.id,
						}
					}
					case "ProjectSetTarget": {
						const given = yield* decode(Acts.ProjectSetTarget.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.ProjectSetTarget(
									{ projectId: project.id, was: project.target, target: dayOf(given.target) },
									options,
								),
							key,
						)
						const target = dayOf(given.target)
						return {
							done:
								target !== null && project.start !== null && target < project.start
									? `Set the target of ${given.project}, and moved its start to the same day`
									: `Set the target of ${given.project}`,
							project: project.id,
						}
					}
					case "ProjectArchive": {
						const given = yield* decode(Acts.ProjectArchive.input, input)
						const project = yield* findProject(given.project)
						yield* run((options) => client.ProjectArchive({ projectId: project.id }, options), key)
						return { done: `Archived ${given.project}`, project: project.id }
					}
					case "ProjectRestore": {
						const given = yield* decode(Acts.ProjectRestore.input, input)
						const project = yield* findProject(given.project)
						yield* run((options) => client.ProjectRestore({ projectId: project.id }, options), key)
						return { done: `Restored ${given.project}`, project: project.id }
					}
					default: {
						// Every command has a case: one the model gains fails to compile here.
						const unhandled: never = command
						return yield* Effect.die(`No act for ${String(unhandled)}`)
					}
				}
			})

		/**
		 * A keyed act sent again. The door fills in what the agent last saw
		 * (`was`) from the record, which the first run changed, so the second
		 * send is not the same command and runs nothing. It answers with the
		 * record as it is now.
		 */
		const ranBefore = (input: unknown) =>
			Effect.gen(function* () {
				const { task, project } = Option.getOrElse(decodeNamed(input), () => ({
					task: undefined,
					project: undefined,
				}))
				const done = "This key ran before, so nothing new ran. This is how it is now."
				if (task !== undefined) {
					return { done, task }
				}
				if (project !== undefined) {
					return { done, project: (yield* findProject(project)).id }
				}
				return yield* Effect.fail(
					refused("CommandIdReused", "This key was used for a different command. Use a new key."),
				)
			})

		const projectById = (id: ProjectId) =>
			Effect.flatMap(allProjects, (projects) => {
				const project = projects.find((p) => p.id === id)
				return project === undefined
					? Effect.fail(refused("ProjectNotCreated", "There's no such project."))
					: Effect.succeed(project)
			})

		return {
			whoami: () =>
				refusing(
					Effect.gen(function* () {
						const h = yield* headers
						const { person, agent } = yield* who
						const directory = yield* client.Directory.get(WORKSPACE, { headers: h })
						const entry = directory?.people[person]
						const texts = yield* open(entry === undefined ? [] : [entry.name])
						const now = yield* DateTime.now
						return {
							agent,
							for: { email: person, name: entry === undefined ? "" : textOf(texts, entry.name) },
							session: `${agent}/${DateTime.formatIso(now).slice(0, 10)}`,
							door: "mcp",
						}
					}),
				),
			search: ({ text, status, project, assignee, archived, limit, after }) =>
				refusing(
					Effect.gen(function* () {
						const { person } = yield* who
						const at = yield* link
						const { projects, texts: names, nameOf } = yield* projectsNamed
						const words = (text ?? "").trim().toLowerCase()
						const byNumber = numberOfKey(words)
						// Every word somewhere in the title, in any order: "safari sign in" finds "Sign in does nothing on Safari".
						const each = words.split(/\s+/u).filter((word) => word !== "")
						const matches = (title: string) => {
							const lower = title.toLowerCase()
							return each.every((word) => lower.includes(word))
						}
						if (after !== undefined && !/^\d+$/u.test(after)) {
							return yield* Effect.fail(
								refused(
									"BadInput",
									"That cursor isn't one search gave. Leave after out to start over.",
								),
							)
						}
						const max = limit ?? 50
						const filter: TaskCardFilter = {
							...(status === undefined ? {} : { statuses: status === "open" ? OPEN : [status] }),
							...(project === undefined
								? {}
								: { project: project === "none" ? null : (yield* findProject(project)).id }),
							...(assignee === undefined
								? {}
								: { assignee: assignee === "none" ? null : yield* personNamed(assignee, person) }),
							...(archived === true ? { archived: true } : {}),
							...(byNumber === undefined ? {} : { number: byNumber }),
						}
						const found: Array<TaskSummary> = []
						const matchesAll = words === "" || byNumber !== undefined
						// The number of the last task read: the cursor of the next page.
						let cursor: string | null = null
						let from = after
						reading: for (let pages = 0; pages < MAX_PAGES; pages++) {
							const page = yield* taskPage(filter, { after: from, take: matchesAll ? max : 200 })
							const texts = { ...names, ...(yield* open(page.entries.map((card) => card.title))) }
							for (const card of page.entries) {
								if (found.length === max) {
									break reading
								}
								cursor = String(card.number)
								if (matchesAll || matches(textOf(texts, card.title))) {
									found.push(summaryOf(card, texts, nameOf, at))
								}
							}
							if (page.cursor === null) {
								cursor = null
								break
							}
							from = page.cursor
						}
						return {
							tasks: found,
							more: cursor !== null,
							cursor,
							// Projects come with a first page that asks only for words: a filter by
							// status, project or assignee is a question about tasks.
							projects:
								after !== undefined ||
								status !== undefined ||
								project !== undefined ||
								assignee !== undefined ||
								byNumber !== undefined
									? []
									: projects
											.filter((p) => archived === true || !p.archived)
											.filter((p) => matches(textOf(names, p.title)))
											.map((p) => projectSummaryOf(p, names, at)),
						}
					}),
				),
			get: ({ key, project }) =>
				refusing(
					Effect.gen(function* () {
						if (key !== undefined) {
							return { task: yield* inFull(yield* findCard(key)) }
						}
						if (project !== undefined) {
							return { project: yield* projectInFull(yield* findProject(project)) }
						}
						return yield* Effect.fail(
							refused("BadInput", "Give a task's key, or a project's name."),
						)
					}),
				),
			describe: () =>
				Effect.succeed({
					commands: COMMANDS.map((name) => ({
						name,
						does: Acts[name].does,
						input: Schema.toJsonSchemaDocument(Acts[name].input).schema,
					})),
				}),
			act: ({ command, input, key }) =>
				refusing(
					Effect.gen(function* () {
						const result = yield* act(command, input, key).pipe(
							Effect.catchIf(
								(error) =>
									key !== undefined && isRefused(error) && error.refused === "CommandIdReused",
								() => ranBefore(input),
							),
						)
						if (result.project !== undefined) {
							return {
								done: result.done,
								project: yield* projectInBrief(yield* projectById(result.project)),
							}
						}
						return {
							done: result.done,
							...(result.task === undefined
								? {}
								: { task: yield* inBrief(yield* findCard(result.task)) }),
						}
					}).pipe(Effect.provideServiceEffect(Sent, Ref.make<ReadonlyArray<AtLeast>>([]))),
				),
		}
	}),
)

/** The door's MCP endpoint: request-scoped, so nothing outlives a request on Workers. */
export const DoorMcp = McpServer.toolkit(DoorTools).pipe(
	Layer.provide(DoorHandlers),
	Layer.provide(SecureRandom.layerWebCrypto),
	Layer.provideMerge(
		McpServer.layerHttpRequestScoped({
			name: "kira",
			version: "0.1.0",
			instructions: `Kira is the team's task tracker. Tasks have keys like ${TASK_PREFIX}-12 and may be part of a project, named by its name. Use search and get to read, describe to see the commands, and act to change things. Every change is recorded as made by this agent for its person, and can be undone.`,
			path: "/mcp",
			protocols: [McpProtocol.v2026_07_28],
		}),
	),
)

const ConnectRequest = Schema.Struct({
	agent: Schema.String.check(Schema.isPattern(/^agent_[0-9a-f]{32}$/u)),
	client: Schema.String.check(Schema.isMaxLength(200)),
})

/**
 * POST /door/connect, from the door worker only (the server has no
 * public URL): the person allowed an app on the consent page, so connect a
 * new agent for them. The person is the caller; the gate checks they are in.
 */
export const connectAgent = Effect.map(WorkspaceApi.clientInProcess, (client) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const person = yield* Effect.fromOption(
			Option.flatMap(Headers.get(request.headers, ACTOR_HEADER), decodeEmail),
		)
		const body = yield* Effect.flatMap(request.json, Schema.decodeUnknownEffect(ConnectRequest))
		const agentId = AgentId.make(body.agent)
		yield* client.AgentConnect(
			{ agentId, owner: person, client: AgentClient.plain(agentId, body.client) },
			{ headers: request.headers, consistency: "strong" },
		)
		return HttpServerResponse.jsonUnsafe({ agent: agentId })
	}).pipe(Effect.orElseSucceed(() => HttpServerResponse.text("Refused", { status: 403 }))),
)
