/**
 * Handle some of a child's events: `onEmit: only({ Saved: () => Message.Saved() })`. Events without
 * a handler do nothing. A plain `onEmit: { ... }` map must name every event.
 */
export const only =
	<Events extends { readonly _tag: string }, Msg>(handlers: {
		readonly [T in Events["_tag"]]?: (
			event: Extract<Events, { readonly _tag: T }>,
		) => Msg | undefined
	}) =>
	(event: Events): Msg | undefined => {
		const handler = handlers[event._tag as Events["_tag"]] as
			| ((event: Events) => Msg | undefined)
			| undefined
		return handler === undefined ? undefined : handler(event)
	}
