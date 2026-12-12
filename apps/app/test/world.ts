import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router, UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { KiraData } from "../src/Kira.ts"
import { AppRoute } from "../src/routes.ts"

/** The person every test world starts with: joined, and the one signed in. */
export const BEA = "bea@example.com"

/**
 * A whole Kira in memory for a screen under test: a real board on a real
 * database, answered by the real handlers, reached through the app's own
 * client as Bea. Nothing is mocked, so a screen that passes here asks the
 * board for what the board gives.
 */
export const world = (
	seed: (board: Board) => void = () => {},
	/** The machines whose line is up. The board does not know: a line is held outside it, so a test says. */
	up: ReadonlyArray<string> = [],
) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	seed(board)
	const client = Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			Api.toLayer(
				Effect.sync(() =>
					handlers(board, PLAIN_HEADERS, undefined, (machines) =>
						Effect.succeed(new Set(machines.filter((id) => up.includes(id)))),
					),
				),
			),
		),
	)
	const layer = KiraData.pipe(
		Layer.provideMerge(client),
		Layer.provide(SecureRandom.layerWebCrypto),
		// what goes round the board (uploads, a terminal's line) has no server here: it fails if asked
		Layer.provide(FetchHttpClient.layer),
		Layer.provideMerge(TestHost.layer()),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)
	return { board, layer }
}

/**
 * The message of a test's stage. A page test draws its page in a small component of its
 * own, inside what the shell gives every page (the words, the clock, the toasts), written
 * out in the test: a shared helper would hide from the compiler which services the page
 * needs, and the point of a stage is that it knows. See IssuesPage.test.ts.
 */
export const StageMessage = UiSchema.TaggedEnum({ Noop: {} })
