import { Api } from "@kira/board/Api"
import { Id } from "@kira/board/Values"
import { Shape, WhiteboardChange, WhiteboardRead } from "@kira/board/Whiteboards"
import { Effect, Schema } from "effect"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { withClient, Failure, together, held, refreshed, untilAnswered } from "./Client.ts"

// A whiteboard's shapes. The whiteboard itself is a doc of kind "whiteboard": it is listed,
// made, renamed and put away with the doc services (Docs.ts).

/** How many whiteboards are held between reads: the newest read. */
const HELD_BOARDS = 10

/** A whiteboard as a screen holds it: its shapes in paint order, and the count of its steps. */
const WhiteboardHeld = Schema.Struct({
	shapes: Schema.Array(Shape),
	mark: Schema.Int,
	/** what it is drawn on, by name; left out for the plain sheet */
	background: WhiteboardRead.fields.background,
})

/**
 * A whiteboard: its shapes in paint order, and the count of its steps. Read again on every
 * change in the workspace, as a canvas is, so another person's step shows. The whiteboard last
 * read is held, and a read names the count it was held at: one nobody has changed since is
 * answered with no shapes, and what is held stands.
 */
export class Whiteboard extends Query.Service<Whiteboard>()("kira/Whiteboard", {
	args: { id: Id },
	success: WhiteboardHeld,
	error: UiRpc.schemas({ group: Api, tag: "WhiteboardGet" }).error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient((client) => {
			const held = new Map<string, typeof WhiteboardHeld.Type>()
			return ({ id }: { readonly id: string }) => {
				const before = held.get(id)
				return UiRpc.wrap(
					client.WhiteboardGet(before === undefined ? { id } : { id, since: before.mark }),
				).pipe(
					Effect.map((read) =>
						read.same === true && before !== undefined
							? before
							: {
									shapes: read.shapes,
									mark: read.mark,
									...(read.background !== undefined && { background: read.background }),
								},
					),
					Effect.tap((board) =>
						Effect.sync(() => {
							held.delete(id)
							held.set(id, board)
							for (const old of held.keys()) {
								if (held.size <= HELD_BOARDS) {
									break
								}
								held.delete(old)
							}
						}),
					),
				)
			}
		}),
	)
}

/**
 * Changes a whiteboard's shapes as one step: every change or none. It is sent under a key made
 * here, so sent again it is applied once, and it is sent again until the board is reached: only
 * the board's own refusal, or a call it can't take, fails it. Answers the count of the whiteboard's steps after;
 * the whiteboard is read again.
 */
export class ChangeWhiteboard extends AppCommand.Service<ChangeWhiteboard>()(
	"kira/ChangeWhiteboard",
	{
		args: { id: Id, changes: Schema.Array(WhiteboardChange) },
		success: Schema.Struct({ mark: Schema.Int }),
		error: Failure,
		invalidates: ({ id }) => [Whiteboard.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, changes }) =>
					keyed((key) => untilAnswered(UiRpc.wrap(client.WhiteboardChange({ id, changes, key })))),
		),
	)
}

/**
 * Reads a whiteboard again, now: for a page nudged because someone else changed it, so their
 * shapes show without waiting for the pulse's paced reading of everything.
 */
export class RereadWhiteboard extends AppCommand.Service<RereadWhiteboard>()(
	"kira/RereadWhiteboard",
	{
		args: { id: Id },
		success: Schema.Void,
	},
) {
	static readonly layer = this.toLayer(Effect.succeed((args) => Whiteboard.invalidate(args)))
}

/** This file's services, whiteboards. */
export const WhiteboardsData = together(
	// read again by a refresh
	refreshed(Whiteboard, "WhiteboardGet"),
	// the rest: commands
	held(ChangeWhiteboard),
	held(RereadWhiteboard),
)
