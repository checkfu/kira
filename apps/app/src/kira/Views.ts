import { Api } from "@kira/board/Api"
import { Id, Title } from "@kira/board/Values"
import { NewView, ViewField } from "@kira/board/Views"
import { Value } from "@kira/board/Sql"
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

/** One change to a view: a field, from what it was to what it is to be. */
const ViewChange = Schema.Struct({ field: ViewField, was: Value, now: Value })

/**
 * Changes what a view shows, one field after another: the signed-in person's own, or a shared
 * one, where each change is a line of history.
 */
export class EditView extends Command.Service<EditView>()("kira/EditView", {
	args: { id: Id, changes: Schema.Array(ViewChange) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ViewsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, changes }) =>
					Effect.forEach(
						changes,
						({ field, was, now }) =>
							keyed((key) => UiRpc.wrap(client.ViewEdit({ id, field, was, now, key }))),
						{ discard: true },
					),
		),
	)
}

/** Renames a view: the signed-in person's own, or a shared one. */
export class RenameView extends Command.Service<RenameView>()("kira/RenameView", {
	args: { id: Id, was: Schema.String, name: Title },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ViewsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, name }) =>
					keyed((key) => UiRpc.wrap(client.ViewEdit({ id, field: "name", was, now: name, key }))),
		),
	)
}

/** Shares one of the signed-in person's views with the workspace, or takes it back. */
export class ShareView extends Command.Service<ShareView>()("kira/ShareView", {
	args: { id: Id, shared: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ViewsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, shared }) =>
					UiRpc.wrap(client.ViewShare({ id, shared })),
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
	and(held(EditView)),
	and(held(ShareView)),
	and(held(DeleteView)),
)
