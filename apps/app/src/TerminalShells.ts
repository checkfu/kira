import { ShellId, ShellsTold } from "@kira/board/MachineWords"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Query } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread } from "./CodeRun.ts"

// The shells a person has open in a session's folder, on their own machine. The machine has them, and
// is asked each time: kira keeps nothing of them.

const shellsPath = (id: string) => `/api/code/sessions/${id}/shells`

/**
 * The shells of a session. Read again now and then while they are looked at: one may have ended, or
 * been opened from another page, and it tells the machine that somebody still has them open.
 */
export class ShellsOf extends Query.Service<ShellsOf>()("kira/ShellsOf", {
	args: { id: Schema.String },
	success: ShellsTold,
	/** the server's words for why not */
	error: Unread,
	staleTime: 0,
	refetchInterval: "10 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					readFrom(http, HttpClientRequest.get(shellsPath(id)), ShellsTold),
		),
	)
}

/** Opens one more, and says which. */
export class StartShell extends AppCommand.Service<StartShell>()("kira/StartShell", {
	args: { id: Schema.String },
	success: ShellId,
	error: Schema.String,
	invalidates: () => [ShellsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }) =>
				Effect.gen(function* () {
					const shell = `shell_${(yield* random.uuidV4()).replaceAll("-", "")}`
					yield* call(
						http,
						HttpClientRequest.post(shellsPath(id)).pipe(
							HttpClientRequest.bodyJsonUnsafe({ shell }),
						),
						ShellsTold,
					)
					return shell
				})
		}),
	)
}

/** Closes one: what runs in it ends. */
export class CloseShell extends AppCommand.Service<CloseShell>()("kira/CloseShell", {
	args: { id: Schema.String, shell: ShellId },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [ShellsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, shell }) =>
					Effect.asVoid(
						call(http, HttpClientRequest.delete(`${shellsPath(id)}/${shell}`), ShellsTold),
					),
		),
	)
}

export const ShellLayers = Layer.mergeAll(
	ShellsOf.layer,
	StartShell.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	CloseShell.layer,
)
