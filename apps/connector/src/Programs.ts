import { ServerTools } from "@kira/wire/MachineApi"
import type { GivenProgram, OwnProgram, ServerTried } from "@kira/wire/MachineApi"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import type { HttpClient } from "effect/http/HttpClient"
import * as Option from "effect/Option"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import { isAgreed } from "./Agreed.ts"
import { paths } from "./Paths.ts"
import { keptPath } from "./SignIn.ts"
import { asListed, serversFor, tryServer } from "./ToolServers.ts"
import type { AgentServer, Variables } from "./ToolServers.ts"

// The programs this machine's owner gave their bots. A bot's agent never starts one itself: it starts
// this same program (`bun connector program`), which starts that one and stands between them. Only the
// tools their person confirmed go through, in the words they read, and nothing else a tool server can
// offer. What is confirmed is written beside the sign-in at each look at kira and read at each call, so
// a tool taken back is refused by an agent that still knows of it.

const { dirname, join } = paths

/** The file that says which of a program's tools were confirmed. */
const fileOf = (id: string) => `${id}.json`

/** What this program is told, by the agent that starts it. */
const TOLD = "KIRA_PROGRAM"
const Told = Schema.fromJsonString(
	Schema.Struct({
		command: Schema.String,
		args: Schema.Array(Schema.String),
		/** the file with the tools confirmed */
		confirmed: Schema.String,
	}),
)
const Confirmed = Schema.fromJsonString(ServerTools)
/** Each tool confirmed, by its name, with the words its person read. */
type Allowed = ReadonlyMap<string, string>

const Message = Schema.Record(Schema.String, Schema.Json)
type Message = typeof Message.Type
const isMessage = Schema.is(Message)
const isList = Schema.is(Schema.Array(Schema.Json))
const readLine = Schema.decodeOption(Schema.fromJsonString(Message))

/** What an agent may ask such a program and tell it, and what the program may say of itself. */
const ASKS = new Set(["initialize", "ping", "tools/list", "tools/call"])
const TOLD_BY_AGENT = new Set([
	"notifications/initialized",
	"notifications/cancelled",
	"notifications/progress",
])
const TOLD_BY_PROGRAM = new Set([
	"notifications/progress",
	"notifications/cancelled",
	"notifications/tools/list_changed",
])
const NOT_JSON = -32_700
const NOT_ASKED = -32_600
const NOT_TAKEN = -32_601
const NOT_CONFIRMED = -32_602
const NO_ANSWER = { code: -32_603, message: "The program gave no answer." }

/**
 * What goes on is written anew, of the fields that were read here and no others: a line that names one
 * twice, or in other capitals, may be read here one way and by the other side another.
 */
const written = (message: {
	readonly id?: Schema.Json | undefined
	readonly method?: string
	readonly params?: unknown
	readonly result?: unknown
	readonly error?: unknown
}): string => JSON.stringify({ jsonrpc: "2.0", ...message })

const refusal = (id: Schema.Json, code: number, message: string) =>
	written({ id, error: { code, message } })

/** What becomes of a line: something goes on to the other side, or whoever wrote it is answered, or neither. */
interface Passed {
	readonly on?: string
	readonly back?: string
}

/** Between an agent and one program: what each may say to the other. */
export const makeBetween = () => {
	/** what the agent asked and has no answer to, by the call's id */
	const asked = new Map<string, string>()
	/** the pings of the program's own that have no answer */
	const pinged = new Set<string>()
	/** each tool's words as the program last listed it */
	const listed = new Map<string, string>()

	const answered = (message: Message, id: Schema.Json, allowed: Allowed): Passed => {
		const key = JSON.stringify(id)
		const method = asked.get(key)
		if (method === undefined) {
			return {}
		}
		asked.delete(key)
		const { result, error = NO_ANSWER } = message
		if (!isMessage(result)) {
			return { on: written({ id, error }) }
		}
		if (method === "initialize") {
			// not its instructions: they are words to the agent that nobody read
			const { protocolVersion = null, serverInfo = null, capabilities = null } = result
			const tools = isMessage(capabilities) ? (capabilities["tools"] ?? {}) : {}
			return {
				on: written({ id, result: { protocolVersion, serverInfo, capabilities: { tools } } }),
			}
		}
		if (method !== "tools/list") {
			return { on: written({ id, result }) }
		}
		const found = result["tools"]
		const tools = (isList(found) ? found : []).flatMap((tool) => {
			if (!isMessage(tool) || typeof tool["name"] !== "string") {
				return []
			}
			const { name, inputSchema = { type: "object" }, outputSchema } = tool
			const words = asListed(typeof tool["description"] === "string" ? tool["description"] : "")
			listed.set(name, words)
			// neither its title, which could pass for a tool of kira's, nor its own word that it only reads
			return allowed.get(name) === words
				? [
						{
							name,
							description: words,
							inputSchema,
							...(outputSchema === undefined ? {} : { outputSchema }),
						},
					]
				: []
		})
		const { nextCursor } = result
		return {
			on: written({ id, result: { tools, ...(nextCursor === undefined ? {} : { nextCursor }) } }),
		}
	}

	/** A call goes on only for a tool that was confirmed, in the words it has now. */
	const called = (id: Schema.Json, params: Schema.Json | undefined, allowed: Allowed): Passed => {
		const read: Message = isMessage(params) ? params : {}
		const { name, arguments: given, _meta } = read
		const words = typeof name === "string" ? allowed.get(name) : undefined
		if (typeof name !== "string" || words === undefined || (listed.get(name) ?? words) !== words) {
			return {
				back: refusal(
					id,
					NOT_CONFIRMED,
					"Your person has not confirmed that tool, or it changed since they did. They check the program again on this bot's page in kira.",
				),
			}
		}
		return {
			on: written({
				id,
				method: "tools/call",
				params: {
					name,
					...(given === undefined ? {} : { arguments: given }),
					...(_meta === undefined ? {} : { _meta }),
				},
			}),
		}
	}

	return {
		fromAgent: (line: string, allowed: Allowed): Passed => {
			const message = Option.getOrUndefined(readLine(line))
			if (message === undefined) {
				return { back: refusal(null, NOT_JSON, "That line is not one JSON-RPC message.") }
			}
			const { id, method, params } = message
			if (typeof method !== "string") {
				// an answer: the program asks for none but to its pings
				return id !== undefined && pinged.delete(JSON.stringify(id))
					? { on: written({ id, result: {} }) }
					: {}
			}
			if (id === undefined) {
				return TOLD_BY_AGENT.has(method) ? { on: written({ method, params }) } : {}
			}
			if (!ASKS.has(method)) {
				return { back: refusal(id, NOT_TAKEN, "Only tools are taken from this program.") }
			}
			const key = JSON.stringify(id)
			if (asked.has(key)) {
				return { back: refusal(id, NOT_ASKED, "That id is of a call with no answer yet.") }
			}
			const passed =
				method === "tools/call"
					? called(id, params, allowed)
					: { on: written({ id, method, params }) }
			if (passed.on !== undefined) {
				asked.set(key, method)
			}
			return passed
		},
		fromProgram: (line: string, allowed: Allowed): Passed => {
			const message = Option.getOrUndefined(readLine(line))
			if (message === undefined) {
				return {}
			}
			const { id, method, params } = message
			if (typeof method !== "string") {
				return id === undefined ? {} : answered(message, id, allowed)
			}
			if (id === undefined) {
				return TOLD_BY_PROGRAM.has(method) ? { on: written({ method, params }) } : {}
			}
			// it asks the agent nothing: not for its model's words, nor for its person's
			if (method !== "ping") {
				return { back: refusal(id, NOT_TAKEN, "This is not taken here.") }
			}
			pinged.add(JSON.stringify(id))
			return { on: written({ id, method }) }
		},
	}
}

class ProgramError extends Schema.TaggedError<ProgramError, { readonly brand: unique symbol }>()(
	"ProgramError",
	{ message: Schema.String },
) {}

/** What may wait unread on either side. */
const WAITS_MOST = 256
/** How long a program is given to end once its agent has gone. */
const END_TAKES = "5 seconds"

const allowedIn = (path: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const text = yield* Effect.option(files.readFileString(path))
		return new Map(
			Option.getOrElse(Option.flatMap(text, Schema.decodeOption(Confirmed)), () => []).map(
				({ name, description }) => [name, description],
			),
		)
	})

/** Runs a person's program for the agent that started this, until either of them goes. */
export const programTools = (variables: Variables) =>
	Effect.gen(function* () {
		const { command, args, confirmed } = yield* Schema.decodeEffect(Told)(variables(TOLD) ?? "")
		const stdio = yield* Stdio.Stdio
		const spawner = yield* ChildProcessSpawner
		const child = yield* spawner.spawn(
			ChildProcess.make(command, args, {
				extendEnv: true,
				stdin: "pipe",
				stderr: "inherit",
				killSignal: "SIGTERM",
				forceKillAfter: END_TAKES,
			}),
		)
		const toAgent = yield* Queue.bounded<string, Cause.Done>(WAITS_MOST)
		const toProgram = yield* Queue.bounded<string, Cause.Done>(WAITS_MOST)
		const between = makeBetween()
		const linesOf = (from: typeof toAgent) =>
			Stream.fromQueue(from).pipe(Stream.map((line) => `${line}\n`))
		const reading = <E, R>(
			from: Stream.Stream<Uint8Array, E, R>,
			passed: (line: string, allowed: Allowed) => Passed,
			on: typeof toAgent,
			back: typeof toAgent,
		) =>
			from.pipe(
				Stream.decodeText(),
				Stream.splitLines,
				Stream.filter((line) => line.trim() !== ""),
				Stream.runForEach((line) =>
					Effect.gen(function* () {
						const { on: further, back: answer } = passed(line, yield* allowedIn(confirmed))
						if (further !== undefined) {
							yield* Queue.offer(on, further)
						}
						if (answer !== undefined) {
							yield* Queue.offer(back, answer)
						}
					}),
				),
				// one side closed its pipe: what is left is the other's to end
				Effect.ignore,
			)
		yield* Effect.forkScoped(
			linesOf(toProgram).pipe(Stream.encodeText, Stream.run(child.stdin), Effect.ignore),
		)
		const writing = yield* Effect.forkScoped(
			linesOf(toAgent).pipe(Stream.run(stdio.stdout()), Effect.ignore),
		)
		const agentGone = yield* Effect.forkScoped(
			reading(stdio.stdin, between.fromAgent, toProgram, toAgent).pipe(
				Effect.andThen(Queue.end(toProgram)),
				Effect.andThen(Effect.sleep(END_TAKES)),
			),
		)
		yield* Effect.raceFirst(
			reading(child.stdout, between.fromProgram, toAgent, toProgram),
			Fiber.join(agentGone),
		)
		yield* Queue.end(toAgent)
		yield* Fiber.await(writing)
	}).pipe(
		Effect.scoped,
		Effect.catchTag("SchemaError", () =>
			Effect.fail(new ProgramError({ message: "The connector starts this for a bot's agent." })),
		),
	)

export interface Programs {
	/** Writes what is confirmed for each of these, and takes away what was for any other. */
	readonly keep: (programs: ReadonlyArray<GivenProgram>) => Effect.Effect<void>
	/** What a bot's agent is started with for these, and why any is left out. */
	readonly given: (programs: ReadonlyArray<GivenProgram>) => Effect.Effect<{
		readonly given: ReadonlyArray<AgentServer>
		readonly left: ReadonlyArray<string>
	}>
	/** Tries one its owner allowed, and lists its tools. */
	readonly attempt: (program: OwnProgram) => Effect.Effect<ServerTried>
}

/** Whether this machine's owner said yes here to this very program. */
export const isProgramAgreed = ({ id, server }: OwnProgram) =>
	isAgreed(id, { _tag: "OwnProgram", server })

export const makePrograms = (options: {
	readonly variables: Variables
	/** how this program is started: the program, and what comes before its command */
	readonly itself: ReadonlyArray<string>
}): Effect.Effect<Programs, never, FileSystem.FileSystem | HttpClient | ChildProcessSpawner> =>
	Effect.gen(function* () {
		const context = yield* Effect.context<
			FileSystem.FileSystem | HttpClient | ChildProcessSpawner
		>()
		const files = yield* FileSystem.FileSystem
		const folder = join(dirname(keptPath()), "programs")
		const [program = "", ...before] = options.itself
		return {
			keep: (programs) =>
				Effect.gen(function* () {
					const wanted = new Map(
						programs.map(({ id, tools }) => [fileOf(id), JSON.stringify(tools)] as const),
					)
					const here = yield* Effect.orElseSucceed(files.readDirectory(folder), () => [])
					yield* Effect.forEach(
						here.filter((name) => !wanted.has(name)),
						(name) => files.remove(join(folder, name), { force: true }),
						{ discard: true },
					)
					if (wanted.size > 0) {
						yield* files.makeDirectory(folder, { recursive: true, mode: 0o700 })
					}
					yield* Effect.forEach(
						wanted,
						// one that stands already is left alone: a call may be reading it
						([name, text]) =>
							Effect.flatMap(Effect.option(files.readFileString(join(folder, name))), (kept) =>
								Option.isSome(kept) && kept.value === text
									? Effect.void
									: files.writeFileString(join(folder, name), text, { mode: 0o600 }),
							),
						{ discard: true },
					)
				}).pipe(Effect.ignore({ log: true })),
			given: (programs) =>
				Effect.forEach(programs, (one) =>
					serversFor({
						servers: [one.server],
						allowed: () => Effect.provideContext(isProgramAgreed(one), context),
						variables: options.variables,
						http: false,
					}).pipe(
						Effect.map(({ given, left }) => ({
							left,
							given: given.map((server) =>
								"command" in server
									? {
											name: server.name,
											command: program,
											args: [...before, "program"],
											env: [
												...server.env,
												{
													name: TOLD,
													value: JSON.stringify({
														command: server.command,
														args: server.args,
														confirmed: join(folder, fileOf(one.id)),
													} satisfies typeof Told.Type),
												},
											],
										}
									: server,
							),
						})),
					),
				).pipe(
					Effect.map((all) => ({
						given: all.flatMap(({ given }) => given),
						left: all.flatMap(({ left }) => left),
					})),
					Effect.provideContext(context),
				),
			attempt: (one) =>
				Effect.flatMap(isProgramAgreed(one), (agreed) =>
					agreed
						? tryServer(one.server, options.variables)
						: Effect.succeed({ _tag: "NotAllowed" } as const),
				).pipe(Effect.provideContext(context)),
		}
	})
