import { Schema } from "effect"

// Permissions are data: a component takes what the viewer may do as `can`, a list of the actions it
// knows, never one boolean prop per action. An action missing from `can` is hidden or disabled, and
// agents can't take it either.

/** The schema of a `can` list over a component's own actions. */
export const Can = <const A extends ReadonlyArray<string>>(actions: A) =>
	Schema.Array(Schema.Literals(actions))

/** Whether `action` is in `can`. */
export const allows = <A extends string>(can: ReadonlyArray<A> | undefined, action: A) =>
	can?.includes(action) === true
