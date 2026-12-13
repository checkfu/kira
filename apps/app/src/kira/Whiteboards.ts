import { Api } from "@kira/board/Api"
import { Id } from "@kira/board/Values"
import { WhiteboardChange } from "@kira/board/Whiteboards"
import { pipe, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

// A whiteboard's shapes. The whiteboard itself is a doc of kind "whiteboard": it is listed,
// made, renamed and put away with the doc services (Docs.ts).

/**
 * A whiteboard: its shapes in paint order, and the count of its steps. Read again on every
 * change in the workspace, as a canvas is, so another person's step shows.
 */
export class Whiteboard extends UiRpc.QueryService<Whiteboard>()("kira/Whiteboard", {
	group: Api,
	client: KiraClient,
	tag: "WhiteboardGet",
	staleTime: "30 seconds",
}) {}

/**
 * Changes a whiteboard's shapes as one step: every change or none. It is sent under a key made
 * here, so sent again it is applied once. Answers the count of the whiteboard's steps after;
 * the whiteboard is read again.
 */
export class ChangeWhiteboard extends Command.Service<ChangeWhiteboard>()("kira/ChangeWhiteboard", {
	args: { id: Id, changes: Schema.Array(WhiteboardChange) },
	success: Schema.Struct({ mark: Schema.Int }),
	error: Failure,
	invalidates: ({ id }) => [Whiteboard.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, changes }) =>
					UiRpc.wrap(keyed((key) => client.WhiteboardChange({ id, changes, key }))),
		),
	)
}

/** This file's services, whiteboards. */
export const WhiteboardsData = pipe(
	// read again by a refresh
	refreshed(Whiteboard),
	// the rest: commands
	and(held(ChangeWhiteboard)),
)
