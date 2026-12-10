import { Story } from "@alchemy.run/domain/Story"
import * as Verify from "@alchemy.run/domain/Verify"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"
import { WorkspaceApi } from "../src/WorkspaceApi.api.ts"

const story = Story.make(Kira, { layer: KiraHandlers })

const STANDING = {
	"Team.NumbersAreNeverNegative": "proved",
	"Team.NumbersOnlyGoUp": "proved",
	"Issue.AFiledIssueHasANumber": "proved",
	"Issue.AFiledIssueStaysFiled": "proved",
	"Issue.WasGuardsTheWrite": "proved",
	"Issue.AnIssueKeepsItsNumber": "proved",
	"Member.AMemberStaysJoined": "proved",
	"FileIssue.TheIssueTakesTheNextNumber": "proved",
	"FileIssue.OnlyANewIssueIsFiled": "proved",
	"AssignIssue.WasGuardsTheWrite": "proved",
	"Kira.AnIssuesNumberWasGivenOut": "proved",
	"Kira.TwoIssuesNeverShareANumber": "proved",
	"Kira.NoTwoIssuesShareANumber": "checked",
	"Kira.AnIssueIsFiled": "reached",
	"Kira.AnIssueIsAssigned": "reached",
} as const

const PROVED = Object.entries(STANDING).flatMap(([name, standing]) =>
	standing === "proved" ? [name] : [],
)

it.effect(
	"Kira keeps its rules",
	() =>
		Effect.gen(function* () {
			const report = yield* Verify.model(Kira, {
				apis: [WorkspaceApi],
				story,
				lock: "./Kira.lock.json",
				require: { proved: PROVED },
			})
			expect(Object.fromEntries(report.rules.map((rule) => [rule.name, rule.standing]))).toEqual(
				STANDING,
			)
			expect(report.undone).toEqual([])
			expect(report.explored.disagreements).toEqual([])
		}).pipe(Effect.provide(NodeServices.layer)),
	600_000,
)
