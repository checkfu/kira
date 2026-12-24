import { Api } from "@kira/board/Api"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Failure, held, KiraClient, refreshed, together, withClient } from "./Client.ts"
import { DocGet, Docs } from "./Docs.ts"
import { SkillOf, SkillsOf } from "./Skills.ts"
import { BotNames } from "./Workspace.ts"
import { HostedBots, HostedBotVersions } from "./HostedBots.ts"
import { IssueCounts, IssueGet, Issues, ProjectGet, Projects } from "./Issues.ts"

// What a bot made or changed in kira from one of the caller's chats, and putting it back.

/** What the acts of a chat made, by their receipts: each record as it is now. */
export class BotChatMadeOf extends UiRpc.QueryService<BotChatMadeOf>()("kira/BotChatMade", {
	group: Api,
	client: KiraClient,
	tag: "BotChatMade",
	staleTime: "30 seconds",
}) {}

/**
 * Puts back lines of history one after another, in the order given: the newest first, as each was
 * written over the one before it. One refused stops there, and what went back stays back.
 */
export class UndoMade extends AppCommand.Service<UndoMade>()("kira/UndoMade", {
	args: { seqs: Schema.Array(Schema.Int) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [
		BotChatMadeOf,
		Issues,
		IssueCounts,
		IssueGet,
		Projects,
		ProjectGet,
		Docs,
		DocGet,
		HostedBots,
		HostedBotVersions,
		BotNames,
		SkillsOf,
		SkillOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ seqs }) =>
					Effect.forEach(seqs, (seq) => UiRpc.wrap(keyed((key) => client.Undo({ seq, key }))), {
						discard: true,
					}),
		),
	)
}

/** What a chat's cards read and do. */
export const ChatMadeData = together(refreshed(BotChatMadeOf, "BotChatMade"), held(UndoMade))
