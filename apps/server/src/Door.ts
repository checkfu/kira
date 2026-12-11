import { AgentClient } from "@kira/core/Agent/AgentConnect.command"
import { AgentId } from "@kira/core/Agent/Agent.id"
import { Email } from "@kira/core/Email"
import { AGENT_HEADER, ACTOR_HEADER } from "@kira/core/Session.middleware"
import { ISSUE_PREFIX, WORKSPACE } from "@kira/core/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle, Priority, Status, Title } from "@kira/issues/Issue.values"
import { issueKey } from "@kira/issues/IssueCard"
import type { IssueCard, IssueDetails } from "@kira/issues/IssueCard"
import type { ActivityEntry } from "@kira/issues/IssueDetail.view"
import { ProjectId } from "@kira/issues/Project.id"
import { ProjectDescription, ProjectStatus, ProjectTitle } from "@kira/issues/Project.values"
import type { Day } from "@kira/issues/Project.values"
import type { ProjectCard } from "@kira/issues/ProjectCard"
import type { IssueProjectActivityEntry } from "@kira/issues/IssueProjectDetail.view"
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * The MCP door: the tools a guest agent gets (spec section 9). A fixed set,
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

const Key = Schema.String.annotate({ description: `An issue's key, such as ${ISSUE_PREFIX}-12` })

const IssueSummary = Schema.Struct({
	key: Schema.String,
	title: Schema.String,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Schema.String),
	project: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
})
type IssueSummary = typeof IssueSummary.Type

const ActivityLine = Schema.Struct({
	by: Schema.String,
	did: Schema.String,
	from: Schema.NullOr(Schema.String),
	to: Schema.NullOr(Schema.String),
	at: Schema.String,
})

const IssueInFull = Schema.Struct({
	...IssueSummary.fields,
	description: Schema.String,
	filedAt: Schema.String,
	updatedAt: Schema.String,
	activity: Schema.Array(ActivityLine),
})
type IssueInFull = typeof IssueInFull.Type

const ProjectName = Schema.String.annotate({ description: "A project's name, as search shows it" })

const DayText = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u)).annotate({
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
})
type ProjectSummary = typeof ProjectSummary.Type

const ProjectInFull = Schema.Struct({
	...ProjectSummary.fields,
	description: Schema.String,
	issues: Schema.Array(IssueSummary),
	activity: Schema.Array(ActivityLine),
})
type ProjectInFull = typeof ProjectInFull.Type

/** Why the door refused: the model can read it and try again. */
const Refused = Schema.Struct({ refused: Schema.String, reason: Schema.String })
type Refused = typeof Refused.Type

const refused = (refused: string, reason: string): Refused => ({ refused, reason })

const Assignee = Schema.NullOr(Schema.Union([Schema.Literal("me"), Email])).annotate({
	description: '"me", a person\'s email, or null for nobody',
})

/** What each command an agent may run takes, in plain words and keys. */
const Acts = {
	IssueFile: {
		does: "File a new issue. Answers with the issue, including its key.",
		input: Schema.Struct({
			title: Title,
			description: Schema.optional(Schema.String),
			status: Schema.optional(Status),
			priority: Schema.optional(Priority),
			assignee: Schema.optional(Assignee),
			project: Schema.optional(ProjectName),
		}),
	},
	IssueRename: {
		does: "Change an issue's title. `was` is the title you saw; left out, the current one.",
		input: Schema.Struct({ issue: Key, title: Title, was: Schema.optional(Schema.String) }),
	},
	IssueDescribe: {
		does: "Replace an issue's description. `was` is the description you saw; left out, the current one.",
		input: Schema.Struct({
			issue: Key,
			description: Schema.String,
			was: Schema.optional(Schema.String),
		}),
	},
	IssueSetStatus: {
		does: "Set an issue's status.",
		input: Schema.Struct({ issue: Key, status: Status, was: Schema.optional(Status) }),
	},
	IssueSetPriority: {
		does: "Set an issue's priority.",
		input: Schema.Struct({ issue: Key, priority: Priority, was: Schema.optional(Priority) }),
	},
	IssueAssign: {
		does: 'Assign an issue to a person: "me", their email, or null to unassign.',
		input: Schema.Struct({
			issue: Key,
			assignee: Assignee,
			was: Schema.optional(Assignee),
		}),
	},
	IssueArchive: {
		does: "Put an issue away. Its number is never reused. Undone by IssueRestore.",
		input: Schema.Struct({ issue: Key }),
	},
	IssueRestore: {
		does: "Bring an archived issue back.",
		input: Schema.Struct({ issue: Key }),
	},
	IssueSetProject: {
		does: "Put an issue in a project, by the project's name, or take it out with null.",
		input: Schema.Struct({
			issue: Key,
			project: Schema.NullOr(ProjectName),
			was: Schema.optional(Schema.NullOr(ProjectName)),
		}),
	},
	IssueProjectCreate: {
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
	IssueProjectRename: {
		does: "Rename a project.",
		input: Schema.Struct({ project: ProjectName, name: Title }),
	},
	IssueProjectDescribe: {
		does: "Replace a project's description. `was` is the description you saw; left out, the current one.",
		input: Schema.Struct({
			project: ProjectName,
			description: Schema.String,
			was: Schema.optional(Schema.String),
		}),
	},
	IssueProjectSetStatus: {
		does: "Set a project's status. Completing or canceling one archives nothing.",
		input: Schema.Struct({
			project: ProjectName,
			status: ProjectStatus,
			was: Schema.optional(ProjectStatus),
		}),
	},
	IssueProjectSetPriority: {
		does: "Set a project's priority.",
		input: Schema.Struct({
			project: ProjectName,
			priority: Priority,
			was: Schema.optional(Priority),
		}),
	},
	IssueProjectSetLead: {
		does: 'Name the person who leads a project: "me", their email, or null for no one.',
		input: Schema.Struct({ project: ProjectName, lead: Assignee, was: Schema.optional(Assignee) }),
	},
	IssueProjectSetStart: {
		does: "Set the day a project starts, or null. A start after the target moves the target too.",
		input: Schema.Struct({ project: ProjectName, start: Schema.NullOr(DayText) }),
	},
	IssueProjectSetTarget: {
		does: "Set the day a project should be done, or null. A target before the start moves the start too.",
		input: Schema.Struct({ project: ProjectName, target: Schema.NullOr(DayText) }),
	},
	IssueProjectArchive: {
		does: "Put a project away. Its issues stay where they are. Undone by IssueProjectRestore.",
		input: Schema.Struct({ project: ProjectName }),
	},
	IssueProjectRestore: {
		does: "Bring an archived project back.",
		input: Schema.Struct({ project: ProjectName }),
	},
} as const
const COMMANDS = [
	"IssueFile",
	"IssueRename",
	"IssueDescribe",
	"IssueSetStatus",
	"IssueSetPriority",
	"IssueAssign",
	"IssueArchive",
	"IssueRestore",
	"IssueSetProject",
	"IssueProjectCreate",
	"IssueProjectRename",
	"IssueProjectDescribe",
	"IssueProjectSetStatus",
	"IssueProjectSetPriority",
	"IssueProjectSetLead",
	"IssueProjectSetStart",
	"IssueProjectSetTarget",
	"IssueProjectArchive",
	"IssueProjectRestore",
] as const satisfies ReadonlyArray<keyof typeof Acts>
type Command = (typeof COMMANDS)[number]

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
}).annotate(Tool.Readonly, true)

const Search = Tool.make("search", {
	description: `Find issues by words in the title or by key (${ISSUE_PREFIX}-12), newest first, and the projects whose names match.`,
	parameters: Schema.Struct({
		text: Schema.optional(Schema.String),
		status: Schema.optional(Status),
		project: Schema.optional(
			ProjectName.annotate({ description: 'Only issues in this project, or "none"' }),
		),
		assignee: Schema.optional(Schema.String.annotate({ description: '"me", an email, or "none"' })),
		archived: Schema.optional(
			Schema.Boolean.annotate({ description: "Include archived issues. Default false." }),
		),
		limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
	}),
	success: Schema.Struct({
		issues: Schema.Array(IssueSummary),
		more: Schema.Boolean,
		projects: Schema.Array(ProjectSummary),
	}),
	failure: Refused,
	failureMode: "return",
}).annotate(Tool.Readonly, true)

const Get = Tool.make("get", {
	description:
		"Read one issue in full by its key, or one project by its name: description, fields, activity, and a project's issues.",
	parameters: Schema.Struct({
		key: Schema.optional(Key),
		project: Schema.optional(ProjectName),
	}),
	success: Schema.Struct({
		issue: Schema.optional(IssueInFull),
		project: Schema.optional(ProjectInFull),
	}),
	failure: Refused,
	failureMode: "return",
}).annotate(Tool.Readonly, true)

const Describe = Tool.make("describe", {
	description: "List the commands act can run, with what each takes.",
	success: Schema.Struct({
		commands: Schema.Array(
			Schema.Struct({ name: Schema.String, does: Schema.String, input: Schema.Unknown }),
		),
	}),
	failure: Refused,
	failureMode: "return",
}).annotate(Tool.Readonly, true)

const Act = Tool.make("act", {
	description:
		"Run one command (see describe). Answers with the issue or project as it is now. Send the same `key` again and the command runs once.",
	parameters: Schema.Struct({
		command: Schema.Literals(COMMANDS),
		input: Schema.Record(Schema.String, Schema.Unknown),
		key: Schema.optional(
			Schema.String.annotate({ description: "Any string; a retry with the same key runs once" }),
		),
	}),
	success: Schema.Struct({
		done: Schema.String,
		issue: Schema.optional(IssueInFull),
		project: Schema.optional(ProjectInFull),
	}),
	failure: Refused,
	failureMode: "return",
}).annotate(Tool.Destructive, true)

export const DoorTools = Toolkit.make(Whoami, Search, Get, Describe, Act)

const keyOf = issueKey

const numberOfKey = (key: string) => {
	const digits = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key.trim())?.[1]
	return digits === undefined ? undefined : Number(digits)
}

const said: Record<ActivityEntry["kind"], string> = {
	filed: "filed the issue",
	title: "renamed it",
	status: "set the status",
	priority: "set the priority",
	assignee: "assigned it",
	project: "moved it to a project",
	archived: "archived it",
	restored: "restored it",
}

const saidOfProject: Record<IssueProjectActivityEntry["kind"], string> = {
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

const DONE: ReadonlySet<Status> = new Set(["done"])
const COUNTED: (status: Status) => boolean = (status) =>
	status !== "canceled" && status !== "duplicate"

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
			return refused(tag, "The issue is archived. Restore it first with IssueRestore.")
		case "NotActive":
			return refused(tag, "That person hasn't joined the workspace.")
		case "IssueNotFiled":
			return refused(tag, "There's no such issue.")
		case "IssueProjectNotCreated":
			return refused(tag, "There's no such project.")
		case "IssueProjectIsArchived":
			return refused(tag, "That project is archived. Restore it first with IssueProjectRestore.")
		case "IssueTargetBeforeStart":
			return refused(tag, "The target is before the start. Pick a target on or after the start.")
		default:
			return refused(tag, "The command was refused.")
	}
}

const textOf = (texts: Readonly<Record<string, string>>, sealed: Sealed) => texts[sealed.box] ?? ""

const assigneeOf = (value: "me" | Email | null | undefined, me: Email): Email | null =>
	value === "me" ? me : (value ?? null)

const decode = <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	input: unknown,
) =>
	Schema.decodeUnknownEffect(schema)(input).pipe(
		Effect.mapError((error) => refused("BadInput", error.message)),
	)

const isRefused = Schema.is(Refused)

/** Every failure becomes a refusal with a reason. */
const refusing = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	effect.pipe(Effect.mapError((error) => (isRefused(error) ? error : reasonOf(error))))

const summaryOf = (
	card: IssueCard,
	texts: Readonly<Record<string, string>>,
	nameOf: (id: string | null) => string | null,
): IssueSummary => ({
	key: keyOf(card),
	title: textOf(texts, card.title),
	status: card.status,
	priority: card.priority,
	assignee: card.assignee,
	project: nameOf(card.project),
	archived: card.archived,
})

const projectSummaryOf = (
	project: ProjectCard,
	texts: Readonly<Record<string, string>>,
	cards: ReadonlyArray<IssueCard>,
): ProjectSummary => {
	const counted = cards.filter(
		(card) => card.project === project.id && !card.archived && COUNTED(card.status),
	)
	return {
		name: textOf(texts, project.title),
		status: project.status,
		priority: project.priority,
		lead: project.lead,
		start: dayText(project.start),
		target: dayText(project.target),
		archived: project.archived,
		progress: {
			done: counted.filter((card) => DONE.has(card.status)).length,
			total: counted.length,
		},
	}
}

export const DoorHandlers = DoorTools.toLayer(
	Effect.gen(function* () {
		const client = yield* WorkspaceApi.clientInProcess
		const random = yield* SecureRandom.SecureRandom
		const headers = Effect.map(
			Effect.serviceOption(HttpServerRequest),
			Option.match({ onNone: () => Headers.empty, onSome: (request) => request.headers }),
		)
		const who = Effect.flatMap(headers, (h) =>
			Effect.fromOption(
				Option.all({
					person: Option.flatMap(Headers.get(h, ACTOR_HEADER), decodeEmail),
					agent: Headers.get(h, AGENT_HEADER),
				}),
			).pipe(Effect.mapError(() => refused("Unauthorized", "This call has no agent."))),
		)

		const board = Effect.flatMap(headers, (h) =>
			Effect.map(client.IssueBoard.get(WORKSPACE, { headers: h }), (state) =>
				Object.values(state?.issues ?? {}),
			),
		)

		const projectCards = Effect.flatMap(headers, (h) =>
			Effect.map(client.IssueProjects.get(WORKSPACE, { headers: h }), (state) =>
				Object.values(state?.projects ?? {}),
			),
		)

		const open = (sealed: ReadonlyArray<Sealed>) =>
			sealed.length === 0
				? Effect.succeed<Readonly<Record<string, string>>>({})
				: Effect.flatMap(headers, (h) =>
						client.OpenTexts(
							{ texts: sealed.map(({ subject, box }) => ({ subject, box })) },
							{ headers: h },
						),
					)

		/** Every issue and project, with their titles opened. */
		const everything = Effect.gen(function* () {
			const cards = (yield* board).toSorted((a, b) => b.number - a.number)
			const projects = yield* projectCards
			const texts = yield* open([
				...cards.map((card) => card.title),
				...projects.map((project) => project.title),
			])
			const nameOf = (id: string | null) => {
				const project = id === null ? undefined : projects.find((p) => p.id === id)
				return project === undefined ? null : textOf(texts, project.title)
			}
			return { cards, projects, texts, nameOf }
		})

		const findCard = (key: string) =>
			Effect.flatMap(board, (cards) => {
				const number = numberOfKey(key)
				const card = cards.find((c) => c.number === number)
				return card === undefined
					? Effect.fail(refused("IssueNotFiled", `There's no issue ${key}.`))
					: Effect.succeed(card)
			})

		/** A project by its name (any case) or its id. Two projects with the name is a question back. */
		const findProject = (name: string) =>
			Effect.gen(function* () {
				const { projects, texts } = yield* everything
				const wanted = name.trim().toLowerCase()
				const found = projects.filter(
					(project) =>
						project.id === name || textOf(texts, project.title).trim().toLowerCase() === wanted,
				)
				const live = found.filter((project) => !project.archived)
				const [only] = live.length === 1 ? live : found
				if (only === undefined) {
					return yield* Effect.fail(
						refused("IssueProjectNotCreated", `There's no project named ${name}.`),
					)
				}
				if (found.length > 1 && live.length !== 1) {
					return yield* Effect.fail(
						refused("Ambiguous", `More than one project is named ${name}. Rename one first.`),
					)
				}
				return only
			})

		const projectIdOf = (name: string | null | undefined) =>
			name === null || name === undefined
				? Effect.succeed(null)
				: Effect.map(findProject(name), (project) => project.id)

		const inFull = (card: IssueCard) =>
			Effect.gen(function* () {
				const h = yield* headers
				const { texts: titles, nameOf } = yield* everything
				const detail = yield* client.IssueDetail.get(card.id, { headers: h })
				const issue: IssueDetails | undefined = detail?.issue ?? undefined
				const activity: ReadonlyArray<ActivityEntry> = detail?.activity ?? []
				const sealed = [
					...(issue === undefined ? [] : [issue.description]),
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
				const full: IssueInFull = {
					...summaryOf(card, texts, nameOf),
					description: issue === undefined ? "" : textOf(texts, issue.description),
					filedAt: DateTime.formatIso(card.filedAt),
					updatedAt: DateTime.formatIso(card.updatedAt),
					activity: activity.map((line) => ({
						by: line.by,
						did: said[line.kind],
						from: shown(line.kind, line.from),
						to: shown(line.kind, line.to),
						at: DateTime.formatIso(line.at),
					})),
				}
				return full
			})

		const projectInFull = (project: ProjectCard) =>
			Effect.gen(function* () {
				const h = yield* headers
				const { cards, texts: titles, nameOf } = yield* everything
				const detail = yield* client.IssueProjectDetail.get(project.id, { headers: h })
				const activity: ReadonlyArray<IssueProjectActivityEntry> = detail?.activity ?? []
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
				const full: ProjectInFull = {
					...projectSummaryOf(project, texts, cards),
					description: description === undefined ? "" : textOf(texts, description),
					issues: cards
						.filter((card) => card.project === project.id && !card.archived)
						.map((card) => summaryOf(card, texts, nameOf)),
					activity: activity.map((line) => ({
						by: line.by,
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
				return yield* send({
					headers: h,
					consistency: "strong",
					...(key === undefined ? {} : { commandId: `${agent}:${key}` }),
				})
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
					case "IssueFile": {
						const given = yield* decode(Acts.IssueFile.input, input)
						const uuid = yield* random.uuidV4()
						const issueId = IssueId.make(`issue_${uuid.replaceAll("-", "")}`)
						const project = yield* projectIdOf(given.project)
						const { reply } = yield* run(
							(options) =>
								client.IssueFile(
									{
										issueId,
										title: IssueTitle.plain(issueId, given.title),
										description: IssueDescription.plain(issueId, given.description ?? ""),
										status: given.status ?? "backlog",
										priority: given.priority ?? "none",
										assignee: assigneeOf(given.assignee, person),
										project,
									},
									options,
								),
							key,
						)
						return { done: `Filed ${ISSUE_PREFIX}-${reply.number}`, issue: `${reply.number}` }
					}
					case "IssueRename": {
						const given = yield* decode(Acts.IssueRename.input, input)
						const card = yield* findCard(given.issue)
						const was = yield* wasText(card.title, given.was)
						yield* run(
							(options) =>
								client.IssueRename(
									{ issueId: card.id, was, title: IssueTitle.plain(card.id, given.title) },
									options,
								),
							key,
						)
						return { done: `Renamed ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueDescribe": {
						const given = yield* decode(Acts.IssueDescribe.input, input)
						const card = yield* findCard(given.issue)
						const h = yield* headers
						const detail = yield* client.IssueDetail.get(card.id, { headers: h }).pipe(
							Effect.mapError(reasonOf),
						)
						const description = detail?.issue?.description
						if (description === undefined) {
							return yield* Effect.fail(refused("IssueNotFiled", "There's no such issue."))
						}
						const was = yield* wasText(description, given.was)
						yield* run(
							(options) =>
								client.IssueDescribe(
									{
										issueId: card.id,
										was,
										description: IssueDescription.plain(card.id, given.description),
									},
									options,
								),
							key,
						)
						return { done: `Described ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueSetStatus": {
						const given = yield* decode(Acts.IssueSetStatus.input, input)
						const card = yield* findCard(given.issue)
						yield* run(
							(options) =>
								client.IssueSetStatus(
									{ issueId: card.id, was: given.was ?? card.status, status: given.status },
									options,
								),
							key,
						)
						return { done: `Set the status of ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueSetPriority": {
						const given = yield* decode(Acts.IssueSetPriority.input, input)
						const card = yield* findCard(given.issue)
						yield* run(
							(options) =>
								client.IssueSetPriority(
									{
										issueId: card.id,
										was: given.was ?? card.priority,
										priority: given.priority,
									},
									options,
								),
							key,
						)
						return { done: `Set the priority of ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueAssign": {
						const given = yield* decode(Acts.IssueAssign.input, input)
						const card = yield* findCard(given.issue)
						const was = given.was === undefined ? card.assignee : assigneeOf(given.was, person)
						yield* run(
							(options) =>
								client.IssueAssign(
									{
										issueId: card.id,
										was,
										assignee: assigneeOf(given.assignee, person),
									},
									options,
								),
							key,
						)
						return { done: `Assigned ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueArchive": {
						const given = yield* decode(Acts.IssueArchive.input, input)
						const card = yield* findCard(given.issue)
						yield* run((options) => client.IssueArchive({ issueId: card.id }, options), key)
						return { done: `Archived ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueRestore": {
						const given = yield* decode(Acts.IssueRestore.input, input)
						const card = yield* findCard(given.issue)
						yield* run((options) => client.IssueRestore({ issueId: card.id }, options), key)
						return { done: `Restored ${keyOf(card)}`, issue: given.issue }
					}
					case "IssueSetProject": {
						const given = yield* decode(Acts.IssueSetProject.input, input)
						const card = yield* findCard(given.issue)
						const project = yield* projectIdOf(given.project)
						const was = given.was === undefined ? card.project : yield* projectIdOf(given.was)
						yield* run(
							(options) =>
								client.IssueSetProject(
									{ issueId: card.id, was: was === null ? null : ProjectId.make(was), project },
									options,
								),
							key,
						)
						return {
							done:
								project === null
									? `Took ${keyOf(card)} out of its project`
									: `Moved ${keyOf(card)} to ${given.project}`,
							issue: given.issue,
						}
					}
					case "IssueProjectCreate": {
						const given = yield* decode(Acts.IssueProjectCreate.input, input)
						const projectId = ProjectId.make(`project_${yield* newId(key)}`)
						yield* run(
							(options) =>
								client.IssueProjectCreate(
									{
										projectId,
										title: ProjectTitle.plain(projectId, given.name),
										description: ProjectDescription.plain(projectId, given.description ?? ""),
										status: given.status ?? "backlog",
										priority: given.priority ?? "none",
										lead: assigneeOf(given.lead, person),
										start: dayOf(given.start),
										target: dayOf(given.target),
									},
									options,
								),
							key,
						)
						return { done: `Created the project ${given.name}`, project: projectId }
					}
					case "IssueProjectRename": {
						const given = yield* decode(Acts.IssueProjectRename.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.IssueProjectRename(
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
					case "IssueProjectDescribe": {
						const given = yield* decode(Acts.IssueProjectDescribe.input, input)
						const project = yield* findProject(given.project)
						const h = yield* headers
						const detail = yield* client.IssueProjectDetail.get(project.id, { headers: h }).pipe(
							Effect.mapError(reasonOf),
						)
						const description = detail?.project?.description
						if (description === undefined) {
							return yield* Effect.fail(
								refused("IssueProjectNotCreated", "There's no such project."),
							)
						}
						const was = yield* wasText(description, given.was)
						yield* run(
							(options) =>
								client.IssueProjectDescribe(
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
					case "IssueProjectSetStatus": {
						const given = yield* decode(Acts.IssueProjectSetStatus.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.IssueProjectSetStatus(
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
					case "IssueProjectSetPriority": {
						const given = yield* decode(Acts.IssueProjectSetPriority.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.IssueProjectSetPriority(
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
					case "IssueProjectSetLead": {
						const given = yield* decode(Acts.IssueProjectSetLead.input, input)
						const project = yield* findProject(given.project)
						const was = given.was === undefined ? project.lead : assigneeOf(given.was, person)
						yield* run(
							(options) =>
								client.IssueProjectSetLead(
									{ projectId: project.id, was, lead: assigneeOf(given.lead, person) },
									options,
								),
							key,
						)
						return { done: `Set the lead of ${given.project}`, project: project.id }
					}
					case "IssueProjectSetStart": {
						const given = yield* decode(Acts.IssueProjectSetStart.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.IssueProjectSetStart(
									{ projectId: project.id, was: project.start, start: dayOf(given.start) },
									options,
								),
							key,
						)
						return { done: `Set the start of ${given.project}`, project: project.id }
					}
					case "IssueProjectSetTarget": {
						const given = yield* decode(Acts.IssueProjectSetTarget.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) =>
								client.IssueProjectSetTarget(
									{ projectId: project.id, was: project.target, target: dayOf(given.target) },
									options,
								),
							key,
						)
						return { done: `Set the target of ${given.project}`, project: project.id }
					}
					case "IssueProjectArchive": {
						const given = yield* decode(Acts.IssueProjectArchive.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) => client.IssueProjectArchive({ projectId: project.id }, options),
							key,
						)
						return { done: `Archived ${given.project}`, project: project.id }
					}
					case "IssueProjectRestore": {
						const given = yield* decode(Acts.IssueProjectRestore.input, input)
						const project = yield* findProject(given.project)
						yield* run(
							(options) => client.IssueProjectRestore({ projectId: project.id }, options),
							key,
						)
						return { done: `Restored ${given.project}`, project: project.id }
					}
				}
			})

		const projectById = (id: ProjectId) =>
			Effect.flatMap(projectCards, (projects) => {
				const project = projects.find((p) => p.id === id)
				return project === undefined
					? Effect.fail(refused("IssueProjectNotCreated", "There's no such project."))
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
			search: ({ text, status, project, assignee, archived, limit }) =>
				refusing(
					Effect.gen(function* () {
						const { person } = yield* who
						const { cards, projects, texts, nameOf } = yield* everything
						const words = (text ?? "").trim().toLowerCase()
						const byNumber = numberOfKey(words)
						const wanted = assignee === "me" ? person : assignee
						const inProject =
							project === undefined || project === "none" ? null : (yield* findProject(project)).id
						const found: Array<IssueSummary> = cards
							.filter((card) => archived === true || !card.archived)
							.filter((card) => status === undefined || card.status === status)
							.filter(
								(card) =>
									project === undefined ||
									(project === "none" ? card.project === null : card.project === inProject),
							)
							.filter(
								(card) =>
									wanted === undefined ||
									(wanted === "none" ? card.assignee === null : card.assignee === wanted),
							)
							.filter(
								(card) =>
									words === "" ||
									card.number === byNumber ||
									textOf(texts, card.title).toLowerCase().includes(words),
							)
							.map((card) => summaryOf(card, texts, nameOf))
						const max = limit ?? 50
						return {
							issues: found.slice(0, max),
							more: found.length > max,
							projects: projects
								.filter((p) => archived === true || !p.archived)
								.filter((p) => words === "" || textOf(texts, p.title).toLowerCase().includes(words))
								.map((p) => projectSummaryOf(p, texts, cards)),
						}
					}),
				),
			get: ({ key, project }) =>
				refusing(
					Effect.gen(function* () {
						if (key !== undefined) {
							return { issue: yield* inFull(yield* findCard(key)) }
						}
						if (project !== undefined) {
							return { project: yield* projectInFull(yield* findProject(project)) }
						}
						return yield* Effect.fail(
							refused("BadInput", "Give an issue's key, or a project's name."),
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
						const result = yield* act(command, input, key)
						if (result.project !== undefined) {
							return {
								done: result.done,
								project: yield* projectInFull(yield* projectById(result.project)),
							}
						}
						return {
							done: result.done,
							...(result.issue === undefined
								? {}
								: { issue: yield* inFull(yield* findCard(result.issue)) }),
						}
					}),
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
			instructions: `Kira is the team's issue tracker. Issues have keys like ${ISSUE_PREFIX}-12 and may be part of a project, named by its name. Use search and get to read, describe to see the commands, and act to change things. Every change is recorded as made by this agent for its person, and can be undone.`,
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
