import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, FileSystem, Option } from "effect"
import { SecureRandom } from "effect/crypto"
import {
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
	HttpServerRequest,
	HttpServerResponse,
} from "effect/http"
import { assert, it } from "vitest"
import { readFileSync, mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { deliverToAgent, makePictures } from "../../connector/src/Pictures.ts"
import { here } from "../../connector/test/machine.ts"
import { makeMachineRoutes } from "../../server/src/MachineRoutes.ts"
import { NOT_CONNECTED } from "../../server/test/offlineMachine.ts"
import { sendCode } from "../src/CodeSending.ts"

it("sends Local pictures from the app through the message route to a recording agent without a hosted upload", async () => {
	const root = mkdtempSync(join(tmpdir(), "kira-local-send-"))
	try {
		await Effect.runPromise(
			Effect.gen(function* () {
				const board = makeBoard(memory())
				const owner = "bea@example.com"
				const who = person(owner, 1)
				const machine = "machine_" + "a".repeat(32)
				board.people.join(owner, "Bea", who)
				board.machines.connect({ id: machine, name: "Studio" }, who)
				board.machines.saidAcp(machine, true)
				board.code.start(
					{ id: "s1", title: "Review", machine, harness: "acp", agent: "codex" },
					who,
					"k1",
				)
				board.code.placed("s1", "acp", who, "k2")
				board.code.told("s1", "idle", who, 4)
				const storage = yield* makePictures(root).pipe(
					Effect.provideService(FileSystem.FileSystem, here.files),
				)
				const prompts: Array<{ text: string; bytes: ReadonlyArray<ReadonlyArray<number>> }> = []
				const gate = makeMachineRoutes<never, never, never>(
					board,
					{ get: () => Effect.succeed(null), put: () => Effect.void, delete: () => Effect.void },
					undefined,
					{
						...NOT_CONNECTED,
						say: (_, session, said) =>
							deliverToAgent(
								{
									say: (text, _attached, paths = []) =>
										Effect.sync(() => {
											prompts.push({ text, bytes: paths.map((path) => [...readFileSync(path)]) })
											return true
										}),
								},
								{ session, ...said },
								storage,
							).pipe(
								Effect.match({
									onSuccess: () => ({ _tag: "Answered", outcome: "sent" }) as const,
									onFailure: () => ({ _tag: "Answered", outcome: "failed" }) as const,
								}),
							),
					},
				)
				const http = HttpClient.make((request, url) =>
					Effect.gen(function* () {
						assert.strictEqual(url.pathname, "/api/code/sessions/s1/messages")
						if (request.body._tag !== "Uint8Array") {
							return yield* Effect.die("Expected a JSON message")
						}
						const incoming = new Request(url, {
							method: "POST",
							headers: { [ACTOR_HEADER]: owner },
							body: new TextDecoder().decode(request.body.body),
						})
						const response = yield* Option.getOrThrow(gate.act(url.pathname, "POST")).pipe(
							Effect.provideService(
								HttpServerRequest.HttpServerRequest,
								HttpServerRequest.fromWeb(incoming),
							),
							Effect.provide(SecureRandom.layerWebCrypto),
						)
						return HttpClientResponse.fromWeb(request, HttpServerResponse.toWeb(response))
					}),
				).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
				const file = new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" })
				for (const text of ["", "Review"]) {
					yield* sendCode(http)({ id: "s1", local: true, text, files: [file] })
				}
				assert.deepStrictEqual(prompts, [
					{ text: "", bytes: [[1, 2, 3]] },
					{ text: "Review", bytes: [[1, 2, 3]] },
				])
			}),
		)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})
