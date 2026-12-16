import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { Data, Deferred, Effect, FileSystem, Ref, Schedule, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { ChildProcess } from "effect/process"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { stripVTControlCharacters } from "node:util"
import { BEA } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { seeded } from "../apps/app/scenes/index.ts"
import { memory } from "../packages/board/test/sqlite.ts"

// A workspace of its own on this machine, holding one scene: a local stage started empty, and the
// scene put in it as a backup, the one way a whole workspace goes in.

/** A look that could not be taken, and why. */
export class LookFailed extends Data.TaggedError("LookFailed")<{ readonly message: string }> {}

const ROOT = new URL("..", import.meta.url).pathname

/** Where a local stage keeps what its workers stored, one folder for each store. */
const STORED = `${ROOT}.alchemy/local`

/** The app's address in what `dev` prints once it is up: `{ app: "http://…", door: … }`. */
export const addressIn = (printed: string): string | undefined =>
	/\bapp["']?\s*[:=]\s*["']?(https?:\/\/[^\s"',}]+)/u.exec(stripVTControlCharacters(printed))?.[1]

/** Takes away what an earlier look left in this stage: a scene goes only into an empty workspace. */
const emptied = (stage: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		if (!(yield* files.exists(STORED))) {
			return
		}
		const named = `-${stage.replaceAll("_", "-")}-`
		const left = (yield* files.readDirectory(STORED)).filter((each) => each.includes(named))
		yield* Effect.forEach(left, (each) => files.remove(`${STORED}/${each}`, { recursive: true }))
	})

/** A local stage of this name, running until the scope closes; answers the app's address. */
const started = (stage: string, standin: boolean) =>
	Effect.gen(function* () {
		yield* emptied(stage)
		const withKeys = standin
			? {
					// the stand-in answers as an agent service under keys it makes up: a look at the
					// pages whose keys live there holds nobody's
					CHECKFU_URL: "http://localhost:4390",
					CHECKFU_API_KEY: "look",
				}
			: {}
		if (standin) {
			const up = yield* Deferred.make<void, LookFailed>()
			const said = yield* Ref.make("")
			const service = yield* ChildProcess.make(
				"bun",
				["apps/server/tools/host-standin.ts", "4_390"],
				{ cwd: ROOT, extendEnv: true },
			)
			yield* service.all.pipe(
				Stream.decodeText(),
				Stream.runForEach((text) =>
					Ref.updateAndGet(said, (before) => (before + text).slice(-4_000)).pipe(
						Effect.flatMap((all) =>
							all.includes("agent-service stand-in on")
								? Deferred.succeed(up, undefined)
								: Effect.void,
						),
					),
				),
				// it stopped, or was never heard from: what it said last is why
				Effect.andThen(Ref.get(said)),
				Effect.flatMap((all) =>
					Deferred.fail(up, new LookFailed({ message: `The stand-in stopped.\n${all}` })),
				),
				Effect.forkScoped,
			)
			yield* Deferred.await(up).pipe(
				Effect.timeoutOrElse({
					duration: "2 minutes",
					orElse: () =>
						Effect.flatMap(Ref.get(said), (all) =>
							Effect.fail(new LookFailed({ message: `The stand-in did not come up.\n${all}` })),
						),
				}),
			)
		}
		const dev = yield* ChildProcess.make(
			"node",
			// no .env: a look holds nobody's keys, and is the same on every machine
			["node_modules/alchemy/bin/cli.js", "dev", "--stage", stage, "--env-file", "/dev/null"],
			{
				cwd: ROOT,
				env: {
					KIRA_OWNER_EMAIL: BEA,
					CI: "1",
					npm_execpath: undefined,
					...withKeys,
				},
				extendEnv: true,
			},
		)
		const address = yield* Deferred.make<string, LookFailed>()
		const said = yield* Ref.make("")
		yield* dev.all.pipe(
			Stream.decodeText(),
			Stream.runForEach((text) =>
				Ref.updateAndGet(said, (before) => (before + text).slice(-20_000)).pipe(
					Effect.flatMap((all) => {
						const found = addressIn(all)
						return found === undefined ? Effect.void : Deferred.succeed(address, found)
					}),
				),
			),
			// it stopped, or was never heard from: what it said last is why
			Effect.andThen(Ref.get(said)),
			Effect.flatMap((all) =>
				Deferred.fail(
					address,
					new LookFailed({ message: `The stage stopped.\n${all.slice(-4000)}` }),
				),
			),
			Effect.forkScoped,
		)
		return yield* Deferred.await(address).pipe(
			Effect.timeoutOrElse({
				duration: "3 minutes",
				orElse: () =>
					Effect.flatMap(Ref.get(said), (all) =>
						Effect.fail(
							new LookFailed({ message: `The stage did not come up.\n${all.slice(-4000)}` }),
						),
					),
			}),
		)
	})

/**
 * A running stage that holds these scenes and nothing else; answers the app's address. With
 * `standin`, the agent service stand-in runs beside it, so pages that read a workspace's model
 * keys show them as the stand-in holds them.
 */
export const staged = (
	name: string,
	scenes: ReadonlyArray<Scene>,
	options?: { readonly standin?: boolean },
) =>
	Effect.gen(function* () {
		const app = yield* started(`look_${name.replaceAll("-", "_")}`, options?.standin === true)
		const backup = seeded(makeBoard(memory()), scenes).backup()
		const at = new URL("/api/rpc", app).href
		yield* Effect.gen(function* () {
			const client = yield* RpcClient.make(Api)
			yield* client.BackupRestore({ backup })
		}).pipe(
			Effect.scoped,
			// the address is printed a moment before the workers behind it answer
			Effect.retry({
				while: (error) => error._tag === "RpcClientError",
				times: 20,
				schedule: Schedule.spaced("1 second"),
			}),
			Effect.provide(
				RpcClient.layerProtocolHttp({
					url: at,
					// the app takes a command only from its own page, by the origin it names (ScreensDoor.ts)
					transformClient: HttpClient.mapRequest(
						HttpClientRequest.setHeader("origin", new URL(app).origin),
					),
				}),
			),
			Effect.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer]),
			Effect.mapError(
				(error) => new LookFailed({ message: `${at} did not take the scene: ${error.message}` }),
			),
		)
		return app
	})
