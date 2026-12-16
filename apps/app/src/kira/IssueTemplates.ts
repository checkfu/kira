import { Api } from "@kira/board/Api"
import { NewIssueTemplate } from "@kira/board/IssueTemplates"
import { Id } from "@kira/board/Values"
import { Effect } from "effect"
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
		// no pulse moves for a template: this read is the one that shows it
		invalidates: () => [IssueTemplatesOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ template }) =>
					Effect.tap(newId("template"), (id) =>
						UiRpc.wrap(client.IssueTemplateSave({ template: { ...template, id } })),
					),
		),
	)
}

/** Removes a template from the workspace's list. */
export class DeleteIssueTemplate extends UiRpc.CommandService<DeleteIssueTemplate>()(
	"kira/DeleteIssueTemplate",
	{
		group: Api,
		client: KiraClient,
		tag: "IssueTemplateDelete",
		invalidates: () => [IssueTemplatesOf],
	},
) {}

/** This file's services, issue templates. */
export const IssueTemplatesData = together(
	// read again by a refresh
	refreshed(IssueTemplatesOf),
	// the rest: commands
	held(SaveIssueTemplate),
	held(DeleteIssueTemplate),
)
