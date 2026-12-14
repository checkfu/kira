import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { closed } from "../src/ui/uicontext/components/app/closed.ts"
import type { world } from "./world.ts"

/**
 * Runs a scene on the world's board with a test clock. What a page needs is open in its type
 * (`unknown`) where its pieces may ask for any service; the world's layer meets it, which the
 * kit's `closed` says in its one place. Drawing with a need unmet still fails, naming it.
 */
export const sceneIn =
	(layer: ReturnType<typeof world>["layer"]) =>
	<A, E, R>(body: Effect.Effect<A, E, R>): Promise<A> =>
		Effect.runPromise(
			closed(body.pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())))),
		)

/**
 * The person a scene's page reads as signed in, for the "me" query a form reads its unsaved words
 * under: load it with `.loaded("me", SCENE_ME)`.
 */
export const SCENE_ME = { email: "bea@example.com", name: "Bea", prefix: "KIR" }
