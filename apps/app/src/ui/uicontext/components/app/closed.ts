import type { Effect } from "effect"
import type { Component, View } from "effect/ui"

/**
 * An app made by `createApp` leaves what its pages need open in its type (`unknown`), since any
 * page may ask for any service. A test that draws the whole app has to say its layer meets them
 * all before it can run the play: this is the one place that is said. Drawing with a need unmet
 * still fails, at run time, naming the service.
 */
export const closed = <A, E>(effect: Effect.Effect<A, E, unknown>): Effect.Effect<A, E> =>
	effect as Effect.Effect<A, E>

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
): Component.Members<Name, Props, Model, Msg, Events, never, V, L> =>
	component as unknown as Component.Members<Name, Props, Model, Msg, Events, never, V, L>
