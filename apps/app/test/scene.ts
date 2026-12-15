import { Context, Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { Component } from "effect/ui"
import type { View } from "effect/ui"
import type { world } from "./world.ts"

// no service at all, said to be every one a page may ask for
const open = Context.makeUnsafe<unknown>(new Map())

/**
 * An app made by `createApp` leaves what its pages need open in its type (`unknown`), since any
 * page may ask for any service. A test that draws the whole app has to say its layer meets them
 * all before it can run the play: this is the one place that is said. Drawing with a need unmet
 * still fails, at run time, naming the service.
 */
export const closed = <A, E>(effect: Effect.Effect<A, E, unknown>): Effect.Effect<A, E> =>
	Effect.provideContext(effect, open)

/**
 * The same, said of the app's root component, so a test's play of it asks for nothing beyond what
 * a play does: no expression in the test carries the open `unknown`.
 */
export const closedComponent = <
	Name extends string,
	Props,
	Model,
	Msg,
	Events,
	V extends View.Elements,
	L,
>(
	component: Component.Members<Name, Props, Model, Msg, Events, unknown, V, L>,
) => component.pipe(Component.provide(Layer.succeedContext(open)))

/**
 * Runs a scene on the world's board with a test clock. What a page needs is open in its type
 * (`unknown`) where its pieces may ask for any service; the world's layer meets it, which
 * `closed` says in its one place. Drawing with a need unmet still fails, naming it.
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
