import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import { APP_URL_HEADER } from "@kira/core/Address"
import { AgentClient, AgentConnect } from "@kira/core/Agent/AgentConnect.command"
import { Agent } from "@kira/core/Agent/Agent.aggregate"
import { AgentId } from "@kira/core/Agent/Agent.id"
import { Email } from "@kira/core/Email"
import { JoinWorkspace, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { MembershipLive } from "@kira/core/Person/Membership.live"
import { Directory } from "@kira/core/Person/Directory.view"
import { Person } from "@kira/core/Person/Person.aggregate"
import { WORKSPACE } from "@kira/core/Workspace"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/core/Session.middleware"
import { Kira, KiraInMemory } from "@kira/domain/Kira.model"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { TextStoreInMemory, TextVault } from "@kira/kit/Text"
import { McpClient, McpProtocol } from "effect/ai"
import type { McpSchema } from "effect/ai"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { DoorMcp } from "../src/Door.ts"
import { SessionLive } from "../src/Session.ts"

/**
 * The door as an MCP client meets it: the server's own MCP router over HTTP,
 * on an in-memory Kira, through Effect's Streamable HTTP client. What the
 * door worker adds in production (who the agent is, and the app's origin)
 * comes as the same headers.
 */

const ada = Email.make("ada@example.com")
const agent = AgentId.make("agent_0123456789abcdef0123456789abcdef")
const APP = "https://kira.example.com"

const KiraTest = Layer.mergeAll(SessionLive, MembershipLive).pipe(
	Layer.provideMerge(Kira.layer(KiraInMemory)),
	Layer.provideMerge(TextVault),
	Layer.provide(TextStoreInMemory),
	Layer.provide(Domain.VaultTest),
	Layer.provide(Domain.InMemory),
)

/** Ada joins and connects her agent, as she would in the app. */
const adaAndHerAgent = Effect.gen(function* () {
	const joined = yield* (yield* Person)
		.send(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada Lovelace") }))
		.pipe(Effect.provideService(CurrentStamp, personOnScreen(ada)))
	// The directory is a view: wait until it has her, as a page that just joined would.
	yield* (yield* Directory).get(WORKSPACE, { atLeast: joined })
	yield* (yield* Agent)
		.send(
			new AgentConnect({ agentId: agent, owner: ada, client: AgentClient.plain(agent, "Claude") }),
		)
		.pipe(Effect.provideService(CurrentStamp, personOnScreen(ada)))
})

/** An MCP client connected to the door, acting as Ada's agent. */
const door = Effect.gen(function* () {
	const kira = yield* Layer.build(KiraTest)
	yield* adaAndHerAgent.pipe(Effect.provide(kira))
	const { handler, dispose } = HttpRouter.toWebHandler(
		DoorMcp.pipe(Layer.provide(Layer.succeedContext(kira))),
		{ disableLogger: true },
	)
	yield* Effect.addFinalizer(() => Effect.promise(dispose))
	const client = yield* Layer.build(
		McpClient.layerHttp({
			name: "door-test",
			version: "1.0.0",
			protocol: McpProtocol.v2026_07_28,
			url: "http://kira.test/mcp",
			headers: { [ACTOR_HEADER]: ada, [AGENT_HEADER]: agent, [APP_URL_HEADER]: APP },
		}).pipe(
			Layer.provide(FetchHttpClient.layer),
			Layer.provide(
				Layer.succeed(FetchHttpClient.Fetch, ((input: RequestInfo | URL, init?: RequestInit) =>
					handler(new Request(input, init))) as typeof globalThis.fetch),
			),
		),
	)
	return yield* McpClient.McpClient.pipe(Effect.provide(client))
})

const Task = Schema.Struct({
	key: Schema.String,
	status: Schema.String,
	assignee: Schema.NullOr(Schema.String),
	url: Schema.String,
})
const Me = Schema.Struct({ for: Schema.Struct({ email: Schema.String, name: Schema.String }) })
const Done = Schema.Struct({ done: Schema.String, task: Task })
const Refused = Schema.Struct({ refused: Schema.String, reason: Schema.String })
const Found = Schema.Struct({ tasks: Schema.Array(Task) })
const InFull = Schema.Struct({
	task: Schema.Struct({
		activity: Schema.Array(Schema.Struct({ by: Schema.String, did: Schema.String })),
	}),
})
const Commands = Schema.Struct({ commands: Schema.Array(Schema.Struct({ name: Schema.String })) })

/** What a tool is called with, as the MCP client sends it. */
type Arguments = NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]>

/** A tool's answer, as the agent reads it: the text of the result, as JSON. */
const call = <S extends Schema.Top & { readonly DecodingServices: never }>(
	client: McpClient.McpClient,
	name: string,
	answer: S,
	args: Arguments = {},
) =>
	Effect.gen(function* () {
		const tool = (yield* client.listTools()).find((each) => each.name === name)
		if (tool === undefined) {
			return assert.fail(`the door has no ${name} tool`)
		}
		const result = yield* client.callTool({ tool, arguments: args })
		const [first] = result.content
		if (first?.type !== "text") {
			return assert.fail(`${name} answered with no text`)
		}
		return yield* Schema.decodeEffect(Schema.fromJsonString(answer))(first.text)
	})

it.live(
	"an agent reads, changes and links to tasks through the door",
	() =>
		Effect.gen(function* () {
			const client = yield* door

			const tools = yield* client.listTools()
			assert.deepStrictEqual(
				tools.map((tool) => tool.name),
				["whoami", "search", "get", "describe", "act"],
			)
			const act = tools.find((tool) => tool.name === "act")
			assert.strictEqual(act?.annotations?.destructiveHint, false)

			const me = yield* call(client, "whoami", Me)
			assert.strictEqual(me.for.email, ada)
			assert.strictEqual(me.for.name, "Ada Lovelace")

			const file = {
				command: "TaskFile",
				input: { title: "Sign in does nothing on Safari", assignee: "ada lovelace" },
				key: "file-1",
			}
			const filed = yield* call(client, "act", Done, file)
			assert.strictEqual(filed.done, "Filed KIR-1")
			assert.strictEqual(filed.task.assignee, ada)
			assert.strictEqual(filed.task.url, `${APP}/task/KIR-1`)
			const again = yield* call(client, "act", Done, file)
			assert.strictEqual(again.task.key, "KIR-1", "a retry with the same key files nothing new")

			const found = yield* call(client, "search", Found, { text: "safari sign in" })
			assert.deepStrictEqual(
				found.tasks.map((task) => task.key),
				["KIR-1"],
			)

			yield* call(client, "act", Done, {
				command: "TaskSetStatus",
				input: { task: "kir-1", status: "in_progress" },
			})
			const open = yield* call(client, "search", Found, { status: "open", assignee: "me" })
			assert.deepStrictEqual(
				open.tasks.map((task) => task.status),
				["in_progress"],
			)

			const read = yield* call(client, "get", InFull, { key: "KIR-1" })
			assert.deepStrictEqual(
				read.task.activity.map((line) => line.did),
				["filed the task", "set the status"],
			)
			assert.deepStrictEqual(
				read.task.activity.map((line) => line.by),
				["Ada Lovelace via Claude", "Ada Lovelace via Claude"],
			)

			const refused = yield* call(client, "act", Refused, {
				command: "TaskAssign",
				input: { task: "KIR-1", assignee: "bob" },
			})
			assert.strictEqual(refused.refused, "NotAMember")
			assert.include(refused.reason, "Ada Lovelace <ada@example.com>")

			const commands = yield* call(client, "describe", Commands)
			assert.include(
				commands.commands.map((command) => command.name),
				"ProjectSetTarget",
			)
		}).pipe(Effect.scoped),
	60_000,
)
