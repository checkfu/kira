import { Automation } from "@kira/board/Automations"
import { Repeat } from "@kira/board/Repeats"
import { Id } from "@kira/board/Values"
import { Effect } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { AutomationGlancesOf, AutomationsOf } from "./Automations.ts"
import { Failure, held, withClient } from "./Client.ts"
import { IssueGet } from "./Issues.ts"

/** Makes an issue repeat: the automation that files it again, made and turned on. */
export class RepeatIssue extends AppCommand.Service<RepeatIssue>()("kira/RepeatIssue", {
	args: { issue: Id, bot: Id, repeat: Repeat },
	success: Automation,
	error: Failure,
	invalidates: () => [IssueGet, AutomationsOf, AutomationGlancesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ issue, bot, repeat }) =>
					Effect.flatMap(newId("automation"), (automation) =>
						UiRpc.wrap(keyed((key) => client.IssueRepeat({ issue, automation, bot, repeat, key }))),
					),
		),
	)
}

export const RepeatsData = held(RepeatIssue)
