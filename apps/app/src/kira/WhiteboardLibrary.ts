import { Api } from "@kira/board/Api"
import { NewWhiteboardItem } from "@kira/board/WhiteboardItems"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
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
export class AddLibraryItem extends AppCommand.Service<AddLibraryItem>()("kira/AddLibraryItem", {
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
export class RenameLibraryItem extends UiRpc.CommandService<RenameLibraryItem>()(
	"kira/RenameLibraryItem",
	{
		group: Api,
		client: KiraClient,
		tag: "WhiteboardItemRename",
		invalidates: () => [LibraryItems],
	},
) {}

/** Takes an item out of the library, or puts it back. */
export class ArchiveLibraryItem extends UiRpc.CommandService<ArchiveLibraryItem>()(
	"kira/ArchiveLibraryItem",
	{
		group: Api,
		client: KiraClient,
		tag: "WhiteboardItemArchive",
		invalidates: () => [LibraryItems],
	},
) {}

/** This file's services, the whiteboard library. */
export const WhiteboardLibraryData = together(
	// read again by a refresh
	refreshed(LibraryItems, "WhiteboardItems"),
	// the rest: commands
	held(AddLibraryItem),
	held(RenameLibraryItem),
	held(ArchiveLibraryItem),
)
