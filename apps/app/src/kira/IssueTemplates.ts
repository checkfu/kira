import { Api } from "@kira/board/Api"
import { NewIssueTemplate } from "@kira/board/IssueTemplates"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

/** The workspace's issue templates, oldest first. */
export class IssueTemplatesOf extends UiRpc.QueryService<IssueTemplatesOf>()(
	"kira/IssueTemplates",
	{
		group: Api,
		client: KiraClient,
		tag: "IssueTemplates",
		staleTime: "1 minute",
	},
) {}

/** Keeps a template for the workspace, under a new id, and answers the id. */
export class SaveIssueTemplate extends AppCommand.Service<SaveIssueTemplate>()(
	"kira/SaveIssueTemplate",
	{
		args: { template: NewIssueTemplate.mapFields(({ id: _, ...fields }) => fields) },
		success: Id,
		error: Failure,
		invalidates: () => [IssueTemplatesOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ template }) =>
					Effect.tap(newId("template"), (id) =>
						UiRpc.wrap(
							keyed((key) => client.IssueTemplateSave({ template: { ...template, id }, key })),
						),
					),
		),
	)
}

/** Removes a template from the workspace's list, or brings a removed one back. */
export class ArchiveIssueTemplate extends AppCommand.Service<ArchiveIssueTemplate>()(
	"kira/ArchiveIssueTemplate",
	{
		args: { id: Id, archived: Schema.Boolean },
		success: Schema.Void,
		error: Failure,
		invalidates: () => [IssueTemplatesOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(keyed((key) => client.IssueTemplateArchive({ id, archived, key }))),
		),
	)
}

/** This file's services, issue templates. */
export const IssueTemplatesData = together(
	// read again by a refresh
	refreshed(IssueTemplatesOf, "IssueTemplates"),
	// the rest: commands
	held(SaveIssueTemplate),
	held(ArchiveIssueTemplate),
)
