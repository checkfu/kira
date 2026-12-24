import type { Board } from "@kira/board/Board"
import { PushApi, pushDeviceId } from "@kira/wire/PushApi"
import type { PushDeviceGiven } from "@kira/wire/PushApi"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import { Answered, askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { orNotOurs } from "./RouteCalls.ts"
import type { PushTending } from "./PushTending.ts"

/** Where a member turns notices on and off for their own devices (`PushApi`). */
export const makePushRoutes = (board: Board, keys: PushTending["keys"]) => {
	const list = Effect.gen(function* () {
		const actor = yield* memberCalling(board)
		const own = yield* keys
		return {
			publicKey: own?.publicKey ?? null,
			devices: yield* askBoard(() => board.push.mine(actor)),
		}
	})
	const turnOn = (given: PushDeviceGiven) =>
		Effect.gen(function* () {
			const actor = yield* memberCalling(board)
			if ((yield* keys) === undefined) {
				return yield* new Answered({
					status: 501,
					message: "This deployment has no key to send notices with: deploy it again.",
				})
			}
			const id = yield* pushDeviceId(given.endpoint)
			yield* askBoard(() => {
				board.push.turnOn({ ...given, id }, actor)
			})
			return { id }
		})
	const turnOff = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* memberCalling(board)
			yield* askBoard(() => {
				board.push.turnOff(id, actor)
			})
		})
	const group = HttpApiBuilder.group(PushApi, "push", (handlers) =>
		handlers
			.handle("list", () =>
				Effect.andThen(unkeptAnswer, declared(list, "push: reading a person's devices failed")),
			)
			.handle("turnOn", ({ payload }) =>
				declared(turnOn(payload), "push: turning a device on failed"),
			)
			.handle("turnOff", ({ params }) =>
				declared(turnOff(params.id), "push: turning a device off failed"),
			),
	)
	const routes = HttpApiBuilder.layer(PushApi).pipe(
		Layer.provide(group),
		Layer.provide(HttpServer.layerServices),
	)
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
