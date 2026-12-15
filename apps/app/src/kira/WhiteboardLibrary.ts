import { Api } from "@kira/board/Api"
import { NewWhiteboardItem } from "@kira/board/WhiteboardItems"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { Failure, held, KiraClient, refreshed, together, withClient } from "./Client.ts"

// The whiteboard library: shapes put aside to use again, the same for everyone in the workspace.

/** Every item in the library, the newest first. */
export class LibraryItems extends UiRpc.QueryService<LibraryItems>()("kira/LibraryItems", {
	group: Api,
	client: KiraClient,
	tag: "WhiteboardItems",
	staleTime: "1 minute",
}) {}

/** Puts shapes in the library under a name. */
export class AddLibraryItem extends Command.Service<AddLibraryItem>()("kira/AddLibraryItem", {
	args: { name: NewWhiteboardItem.fields.name, shapes: NewWhiteboardItem.fields.shapes },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [LibraryItems],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ name, shapes }) =>
					Effect.gen(function* () {
						const id = yield* newId("item")
						yield* UiRpc.wrap(client.WhiteboardItemAdd({ item: { id, name, shapes } }))
					}),
		),
	)
}

/** Gives an item of the library another name. */
export class RenameLibraryItem extends Command.Service<RenameLibraryItem>()(
	"kira/RenameLibraryItem",
	{
		args: { id: Id, name: NewWhiteboardItem.fields.name },
		success: Schema.Void,
		error: Failure,
		invalidates: () => [LibraryItems],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, name }) =>
					UiRpc.wrap(client.WhiteboardItemRename({ id, name })),
		),
	)
}

/** Takes an item out of the library, or puts it back. */
export class ArchiveLibraryItem extends Command.Service<ArchiveLibraryItem>()(
	"kira/ArchiveLibraryItem",
	{
		args: { id: Id, archived: Schema.Boolean },
		success: Schema.Void,
		error: Failure,
		invalidates: () => [LibraryItems],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, archived }) =>
					UiRpc.wrap(client.WhiteboardItemArchive({ id, archived })),
		),
	)
}

/** This file's services, the whiteboard library. */
export const WhiteboardLibraryData = together(
	// read again by a refresh
	refreshed(LibraryItems),
	// the rest: commands
	held(AddLibraryItem),
	held(RenameLibraryItem),
	held(ArchiveLibraryItem),
)
