import {
	answering,
	COMMANDS,
	DoorRefused,
	makeDoor,
	ProjectInFull,
	ProjectSummary,
	TaskInFull,
	TaskSummary,
} from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import type { Board } from "@kira/board/Board"
import type { CallerHeaders } from "@kira/board/Handlers"
import { Status } from "@kira/board/Tasks"
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * The MCP tools that carry the door's answers (see @kira/board/Door): a
 * fixed five, so the list an agent sees stays the same as commands are added.
 */

/** The header the door's worker names the app's origin in, so links open in the app. */
export const APP_URL_HEADER = "x-kira-app-url"

const Whoami = Tool.make("whoami", {
	description: "Which agent this is, the person it acts for, and its session today.",
	success: Schema.Struct({
		agent: Schema.String,
		for: Schema.Struct({ email: Schema.String, name: Schema.String }),
		session: Schema.String,
		door: Schema.String,
	}),
	failure: DoorRefused,
	failureMode: "return",
})
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true)
	.annotate(Tool.OpenWorld, false)

const Search = Tool.make("search", {
	description: `Find tasks by words in the title or by key (such as KIR-12), newest first, and the projects whose names match. Leave text out to list every task the filters allow, and the newest projects. Pass the cursor of one answer as after to read the next page.`,
	parameters: Schema.Struct({
		text: Schema.optional(Schema.String),
		status: Schema.optional(
			Schema.Union([Status, Schema.Literal("open")]).annotate({
				description: 'One status, or "open" for every task not done, canceled or a duplicate',
			}),
		),
		project: Schema.optional(
			Schema.String.annotate({ description: 'Only tasks in this project, or "none"' }),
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
	failure: DoorRefused,
	failureMode: "return",
})
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true)
	.annotate(Tool.OpenWorld, false)

const Get = Tool.make("get", {
	description:
		"Read one task in full by its key, or one project by its name: description, fields, activity, and a project's tasks.",
	parameters: Schema.Struct({
		key: Schema.optional(
			Schema.String.annotate({
				description: "A task's key: the workspace's prefix and the task's number, such as KIR-12",
			}),
		),
		project: Schema.optional(
			Schema.String.annotate({ description: "A project's name, as search shows it" }),
		),
	}),
	success: Schema.Struct({
		task: Schema.optional(TaskInFull),
		project: Schema.optional(ProjectInFull),
	}),
	failure: DoorRefused,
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
	failure: DoorRefused,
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
	failure: DoorRefused,
	failureMode: "return",
})
	// Nothing an act does destroys anything: every change can be undone, and archive is restored.
	.annotate(Tool.Destructive, false)
	.annotate(Tool.OpenWorld, false)

export const DoorTools = Toolkit.make(Whoami, Search, Get, Describe, Act)

/** The door's MCP endpoint over a board: request-scoped, so nothing outlives a request. */
export const doorMcp = (board: Board, names: CallerHeaders) => {
	const door = makeDoor(board)
	/** The agent calling, admitted by the board on every call, with how its links and ids are made. */
	const call = Effect.gen(function* () {
		const request = yield* Effect.serviceOption(HttpServerRequest)
		const headers = Option.match(request, {
			onNone: () => Headers.empty,
			onSome: (found) => found.headers,
		})
		const at = yield* Clock.currentTimeMillis
		const seed = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
		const origin = Option.getOrUndefined(Headers.get(headers, APP_URL_HEADER))
		const answered = answering((): DoorCall => {
			const person = Option.getOrUndefined(Headers.get(headers, names.actor))
			const agent = Option.getOrUndefined(Headers.get(headers, names.agent))
			if (person === undefined || agent === undefined) {
				throw new Error("The door was called without its gate")
			}
			return {
				actor: board.agents.admit(person, agent, "mcp", at),
				link: (path) => (origin === undefined ? path : new URL(path, origin).toString()),
				newId: (type) => `${type}_${seed}`,
			}
		})
		return yield* Effect.fromResult(answered)
	}).pipe(Effect.provide(SecureRandom.layerWebCrypto))
	/** One of the door's answers, or its refusal as the tool's failure. */
	const answer = <A>(work: (caller: DoorCall) => A) =>
		Effect.flatMap(call, (caller) => Effect.fromResult(answering(() => work(caller))))

	const handlers = DoorTools.toLayer({
		whoami: () => answer((caller) => door.whoami(caller)),
		search: (given) => answer((caller) => door.search(given, caller)),
		get: (given) => answer((caller) => door.get(given, caller)),
		describe: () => Effect.succeed(door.describe()),
		act: (given) => answer((caller) => door.act(given, caller)),
	})
	return McpServer.toolkit(DoorTools).pipe(
		Layer.provide(handlers),
		Layer.provideMerge(
			McpServer.layerHttpRequestScoped({
				name: "kira",
				version: "0.1.0",
				instructions: `Kira is the team's task tracker. Tasks have keys like KIR-12 (the workspace's prefix, then the task's number) and may be part of a project, named by its name. Use search and get to read, describe to see the commands, and act to change things. Every change is recorded as made by this agent for its person, and can be undone.`,
				path: "/mcp",
				protocols: [McpProtocol.v2026_07_28],
			}),
		),
	)
}
