import { Api } from "@kira/board/Api"
import { Id, Title } from "@kira/board/Values"
import { NewView } from "@kira/board/Views"
import { pipe, Effect, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

/** The signed-in person's saved views, oldest first. */
export class ViewsOf extends UiRpc.QueryService<ViewsOf>()("kira/Views", {
	group: Api,
	client: KiraClient,
	tag: "Views",
	staleTime: "1 minute",
}) {}

/** Saves a list as a view of the signed-in person's, under a new id, and answers the id. */
export class SaveView extends Command.Service<SaveView>()("kira/SaveView", {
	args: { view: NewView.mapFields(({ id: _, ...fields }) => fields) },
	success: Id,
	error: Failure,
	// no pulse moves for a view: this read is the one that shows it
	invalidates: () => [ViewsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ view }) =>
					Effect.tap(newId("view"), (id) => UiRpc.wrap(client.ViewSave({ view: { ...view, id } }))),
		),
	)
}

/** Renames one of the signed-in person's views. */
export class RenameView extends Command.Service<RenameView>()("kira/RenameView", {
	args: { id: Id, name: Title },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ViewsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, name }) =>
					UiRpc.wrap(client.ViewRename({ id, name })),
		),
	)
}

/** Deletes one of the signed-in person's views. */
export class DeleteView extends Command.Service<DeleteView>()("kira/DeleteView", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ViewsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id }) =>
					UiRpc.wrap(client.ViewDelete({ id })),
		),
	)
}

/** This file's services, saved views. */
export const ViewsData = pipe(
	// read again by a refresh
	refreshed(ViewsOf),
	// the rest: commands
	and(held(SaveView)),
	and(held(RenameView)),
	and(held(DeleteView)),
)
