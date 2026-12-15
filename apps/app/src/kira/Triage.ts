import { Api } from "@kira/board/Api"
import { RulePlace } from "@kira/board/TriageOrder"
import { NewTriageRule, TriageRulesShown } from "@kira/board/TriageRules"
import { Id } from "@kira/board/Values"
import { Effect, pipe, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { AutomationGlancesOf, AutomationsOf } from "./Automations.ts"
import { and, Failure, held, KiraClient, refreshed, withClient } from "./Client.ts"

// Triage's rules as its page reads and changes them, and who takes turns there.

/** The rules, in the order they are tried, and who is on triage. */
export class TriageRulesOf extends UiRpc.QueryService<TriageRulesOf>()("kira/TriageRules", {
	group: Api,
	client: KiraClient,
	tag: "TriageRules",
	staleTime: "1 minute",
}) {}

/** Adds a rule after the others, on from the start. */
export class AddTriageRule extends Command.Service<AddTriageRule>()("kira/AddTriageRule", {
	args: { rule: NewTriageRule.mapFields(({ automation: _, ...fields }) => fields) },
	success: TriageRulesShown,
	error: Failure,
	invalidates: () => [TriageRulesOf, AutomationsOf, AutomationGlancesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ rule }) =>
					Effect.flatMap(newId("automation"), (automation) =>
						UiRpc.wrap(
							keyed((key) => client.TriageRuleAdd({ rule: { ...rule, automation }, key })),
						),
					),
		),
	)
}

/** Puts the rules in an order, each with what follows it. */
export class ArrangeTriageRules extends Command.Service<ArrangeTriageRules>()(
	"kira/ArrangeTriageRules",
	{
		args: { rules: Schema.Array(RulePlace) },
		success: TriageRulesShown,
		error: Failure,
		invalidates: () => [TriageRulesOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ rules }) =>
					UiRpc.wrap(keyed((key) => client.TriageRulesArrange({ rules, key }))),
		),
	)
}

/** Takes a rule away: its automation is turned off and archived. */
export class RemoveTriageRule extends Command.Service<RemoveTriageRule>()("kira/RemoveTriageRule", {
	args: { automation: Id },
	success: TriageRulesShown,
	error: Failure,
	invalidates: () => [TriageRulesOf, AutomationsOf, AutomationGlancesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ automation }) =>
					UiRpc.wrap(keyed((key) => client.TriageRuleRemove({ automation, key }))),
		),
	)
}

/** Says who takes turns at Triage, a week each from this one. */
export class TakeTriageTurns extends Command.Service<TakeTriageTurns>()("kira/TakeTriageTurns", {
	args: { people: Schema.Array(Schema.String) },
	success: TriageRulesShown,
	error: Failure,
	invalidates: () => [TriageRulesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ people }) =>
					UiRpc.wrap(keyed((key) => client.TriageTurns({ people, key }))),
		),
	)
}

export const TriageData = pipe(
	refreshed(TriageRulesOf),
	and(held(AddTriageRule)),
	and(held(ArrangeTriageRules)),
	and(held(RemoveTriageRule)),
	and(held(TakeTriageTurns)),
)
