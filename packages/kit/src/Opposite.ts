/**
 * What puts back what an event changed (ground rule 6): the command that
 * undoes it, built from the event and the record it happened to, or why
 * nothing can.
 */
export type Opposite<E> =
	| {
			readonly _tag: "UndoneBy"
			/** A method, so an event's opposite is also an opposite of any event: History looks it up by the event's tag. */
			undo(event: E, record: string): { readonly _tag: string }
	  }
	| { readonly _tag: "CannotBeUndone"; readonly why: string }

/** Every event of a set, by its tag, with its opposite. */
export type Opposites<Events extends { readonly _tag: string }> = {
	readonly [E in Events as E["_tag"]]: Opposite<E>
}

export const undoneBy = <E>(
	undo: (event: E, record: string) => { readonly _tag: string },
): Opposite<E> => ({ _tag: "UndoneBy", undo })

export const cannotBeUndone = <E>(why: string): Opposite<E> => ({ _tag: "CannotBeUndone", why })
