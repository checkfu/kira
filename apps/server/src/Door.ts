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
	description: `Find issues by words in the title or by key (${ISSUE_PREFIX}-12), newest first.`,
	parameters: Schema.Struct({
		text: Schema.optional(Schema.String),
		status: Schema.optional(Status),
		assignee: Schema.optional(Schema.String.annotate({ description: '"me", an email, or "none"' })),
		archived: Schema.optional(
			Schema.Boolean.annotate({ description: "Include archived issues. Default false." }),
		),
		limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
	}),
	success: Schema.Struct({ issues: Schema.Array(IssueSummary), more: Schema.Boolean }),
	failure: Refused,
	failureMode: "return",
}).annotate(Tool.Readonly, true)

const Get = Tool.make("get", {
	description: "Read one issue in full: title, description, fields and its activity.",
	parameters: Schema.Struct({ key: Key }),
	success: Schema.Struct({ issue: IssueInFull }),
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
		"Run one command (see describe). Answers with the issue as it is now. Send the same `key` again and the command runs once.",
	parameters: Schema.Struct({
		command: Schema.Literals(COMMANDS),
		input: Schema.Record(Schema.String, Schema.Unknown),
		key: Schema.optional(
			Schema.String.annotate({ description: "Any string; a retry with the same key runs once" }),
		),
	}),
	success: Schema.Struct({ done: Schema.String, issue: IssueInFull }),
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
	archived: "archived it",
	restored: "restored it",
}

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

		const open = (sealed: ReadonlyArray<Sealed>) =>
			sealed.length === 0
				? Effect.succeed<Readonly<Record<string, string>>>({})
				: Effect.flatMap(headers, (h) =>
						client.OpenTexts(
							{ texts: sealed.map(({ subject, box }) => ({ subject, box })) },
							{ headers: h },
						),
					)

		const findCard = (key: string) =>
			Effect.flatMap(board, (cards) => {
				const number = numberOfKey(key)
				const card = cards.find((c) => c.number === number)
				return card === undefined
					? Effect.fail(refused("IssueNotFiled", `There's no issue ${key}.`))
					: Effect.succeed(card)
			})

		const inFull = (card: IssueCard) =>
			Effect.gen(function* () {
				const h = yield* headers
				const detail = yield* client.IssueDetail.get(card.id, { headers: h })
				const issue: IssueDetails | undefined = detail?.issue ?? undefined
				const activity: ReadonlyArray<ActivityEntry> = detail?.activity ?? []
				const sealed = [
					card.title,
					...(issue === undefined ? [] : [issue.description]),
					...activity.flatMap(({ from, to }) => [from, to].filter(isSealed)),
				]
				const texts = yield* open(sealed)
				const shown = (value: string | Sealed | null) =>
					value === null ? null : isSealed(value) ? textOf(texts, value) : value
				const full: IssueInFull = {
					key: keyOf(card),
					title: textOf(texts, card.title),
					status: card.status,
					priority: card.priority,
					assignee: card.assignee,
					archived: card.archived,
					description: issue === undefined ? "" : textOf(texts, issue.description),
					filedAt: DateTime.formatIso(card.filedAt),
					updatedAt: DateTime.formatIso(card.updatedAt),
					activity: activity.map((line) => ({
						by: line.by,
						did: said[line.kind],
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
									},
									options,
								),
							key,
						)
						return { done: `Filed ${ISSUE_PREFIX}-${reply.number}`, key: `${reply.number}` }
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
						return { done: `Renamed ${keyOf(card)}`, key: given.issue }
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
						return { done: `Described ${keyOf(card)}`, key: given.issue }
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
						return { done: `Set the status of ${keyOf(card)}`, key: given.issue }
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
						return { done: `Set the priority of ${keyOf(card)}`, key: given.issue }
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
						return { done: `Assigned ${keyOf(card)}`, key: given.issue }
					}
					case "IssueArchive": {
						const given = yield* decode(Acts.IssueArchive.input, input)
						const card = yield* findCard(given.issue)
						yield* run((options) => client.IssueArchive({ issueId: card.id }, options), key)
						return { done: `Archived ${keyOf(card)}`, key: given.issue }
					}
					case "IssueRestore": {
						const given = yield* decode(Acts.IssueRestore.input, input)
						const card = yield* findCard(given.issue)
						yield* run((options) => client.IssueRestore({ issueId: card.id }, options), key)
						return { done: `Restored ${keyOf(card)}`, key: given.issue }
					}
				}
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
			search: ({ text, status, assignee, archived, limit }) =>
				refusing(
					Effect.gen(function* () {
						const { person } = yield* who
						const cards = (yield* board).toSorted((a, b) => b.number - a.number)
						const texts = yield* open(cards.map((card) => card.title))
						const words = (text ?? "").trim().toLowerCase()
						const byNumber = numberOfKey(words)
						const wanted = assignee === "me" ? person : assignee
						const found: Array<IssueSummary> = cards
							.filter((card) => archived === true || !card.archived)
							.filter((card) => status === undefined || card.status === status)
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
							.map((card) => ({
								key: keyOf(card),
								title: textOf(texts, card.title),
								status: card.status,
								priority: card.priority,
								assignee: card.assignee,
								archived: card.archived,
							}))
						const max = limit ?? 50
						return { issues: found.slice(0, max), more: found.length > max }
					}),
				),
			get: ({ key }) =>
				refusing(Effect.map(Effect.flatMap(findCard(key), inFull), (issue) => ({ issue }))),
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
						const { done, key: issueKey } = yield* act(command, input, key)
						const card = yield* findCard(issueKey)
						return { done, issue: yield* inFull(card) }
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
			instructions: `Kira is the team's issue tracker. Issues have keys like ${ISSUE_PREFIX}-12. Use search and get to read, describe to see the commands, and act to change things. Every change is recorded as made by this agent for its person, and can be undone.`,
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
