import { Command, Query, UiRpc } from "effect/ui"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { MachineHarness } from "@kira/board/CodeSessions"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { MachineId } from "@kira/board/Machines"
import { SecureRandom } from "effect/crypto"
import { CodeSessions, KiraClient, Machines, TeamCodeSessions } from "./Kira.ts"
import { Failure, problemOf } from "./kira/Client.ts"

// Code's side of the screen: start a session in a terminal on one of your machines, and see how
// the sessions on machines stand. Kira starts nothing itself and holds none of a tool's sign-ins.

/** The coding tools a person runs on their own machine, on their own sign-in there. */
const HARNESS_LABELS: Record<MachineHarness, string> = {
	"claude-code": "Claude Code",
	codex: "Codex",
}

/** The tools to pick from, in the order the board names them. */
export const HARNESSES = MachineHarness.literals.map((id) => ({ id, label: HARNESS_LABELS[id] }))

/** Sends a request; a refusal becomes the server's words for it. */
export const call = <S extends Schema.Top & { readonly DecodingServices: never }>(
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	success: S,
) =>
	http.execute(request).pipe(
		Effect.mapError(() => "Couldn't reach the server."),
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.mapError(
						HttpClientResponse.schemaBodyJson(success)(response),
						() => "The server answered something unexpected.",
					)
				: Effect.flatMap(problemOf(response), (said) =>
						Effect.fail(said ?? `The server answered ${response.status}.`),
					),
		),
	)

/** A coding tool's name as people know it. */
export const harnessLabel = (harness: MachineHarness) => HARNESS_LABELS[harness]

/** A session that was started: where to go to see it. */
export const CodeStarted = Schema.Struct({ id: Schema.String })

/** A title from the first line of the prompt, as the session is first called. */
export const titleOf = (prompt: string) => {
	const line = prompt.trim().split("\n")[0]?.trim() ?? ""
	return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "New session"
}

/** Start a session in a terminal on one of your machines. Its first words go to its coding agent. */
export class StartCode extends Command.Service<StartCode>()("kira/StartCode", {
	args: {
		prompt: Schema.String,
		project: Schema.NullOr(Schema.String),
		machine: MachineId,
		harness: MachineHarness,
	},
	success: CodeStarted,
	error: Failure,
	invalidates: () => [CodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ prompt, project, machine, harness }) =>
				Effect.gen(function* () {
					const id = `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					const asked = prompt.trim()
					yield* client.CodeStart({
						session: {
							id,
							title: titleOf(asked),
							project,
							machine,
							harness,
							...(asked === "" ? {} : { prompt: asked }),
						},
						key,
					})
					return { id }
				}).pipe(UiRpc.wrap)
		}),
	)
}

/**
 * Reads the sessions again. How a session stands on its machine is a reading
 * the machine sends, not a change, so no pulse tells a page of it: the screens
 * that show it ask again while a session may still move.
 */
export class RefreshCode extends Command.Service<RefreshCode>()("kira/RefreshCode", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.asVoid(Effect.all([TeamCodeSessions.invalidate(), CodeSessions.invalidate()])),
		),
	)
}

/** How often a screen asks how the sessions on machines stand. */
export const CODE_WATCH = "5 seconds"

/** Disconnect one of your machines: its sign-in ends, and its sessions close to everyone. */
export class RevokeMachine extends Command.Service<RevokeMachine>()("kira/RevokeMachine", {
	args: { id: MachineId },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [Machines, MachinesOnline, CodeSessions, TeamCodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			KiraClient,
			(client) =>
				({ id }) =>
					UiRpc.wrap(Effect.asVoid(client.MachineRevoke({ id }))),
		),
	)
}

/** The machines whose line to Kira is up right now. */
export class MachinesOnline extends Query.Service<MachinesOnline>()("kira/MachinesOnline", {
	success: Schema.Array(Schema.String),
	error: Schema.String,
	staleTime: "15 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () =>
				call(
					http,
					HttpClientRequest.get("/api/machines/online"),
					Schema.Struct({ online: Schema.Array(Schema.String) }),
				).pipe(Effect.map(({ online }) => online)),
		),
	)
}

/** "now", "5m", "3h", "2d" */
export const ageOf = (at: number, now: number | null) => {
	// before the shared clock's first reading there is no age to say
	if (now === null) {
		return ""
	}
	const minutes = Math.max(0, Math.round((now - at) / 60_000))
	if (minutes < 1) {
		return "now"
	}
	if (minutes < 60) {
		return `${minutes}m`
	}
	const hours = Math.round(minutes / 60)
	if (hours < 24) {
		return `${hours}h`
	}
	return `${Math.round(hours / 24)}d`
}

type SessionsResult = AsyncResult.AsyncResult<ReadonlyArray<CodeSessionListed>, unknown>

/** The signed-in person's sessions, the last changed first. */
export const codeSessionsOf = (result: SessionsResult): ReadonlyArray<CodeSessionListed> =>
	Option.match(AsyncResult.value(result), {
		onNone: () => [],
		onSome: (sessions) => sessions.toSorted((a, b) => b.updatedAt - a.updatedAt),
	})
