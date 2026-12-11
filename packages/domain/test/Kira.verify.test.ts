import { Story } from "@alchemy.run/domain/Story"
import * as Verify from "@alchemy.run/domain/Verify"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"
import { WorkspaceApi } from "../src/WorkspaceApi.api.ts"

const story = Story.make(Kira, { layer: KiraInMemory })

const STANDING = {
	"Counter.TheCounterNeverGoesBelowZero": "proved",
	"Counter.TheCounterOnlyGoesUp": "proved",
	"Person.APersonStaysActive": "proved",
	"Agent.TheOwnerNeverChanges": "proved",
	"Agent.ADisconnectedAgentStaysDisconnected": "proved",
	"Issue.AnIssueHasANumber": "proved",
	"Issue.NothingIsLost": "proved",
	"Issue.FollowsLifecycle": "proved",
	"Issue.ArchivedIsFrozen": "proved",
	"Issue.WasGuardsTheWrite": "proved",
	"Issue.TheNumberNeverChanges": "proved",
	"IssueFile.AFiledIssueTakesTheNextNumber": "proved",
	"IssueFile.OnlyANewIssueIsFiled": "proved",
	"IssueAssign.WasGuardsTheWrite": "proved",
	"IssueSetProject.WasGuardsTheWrite": "proved",
	"IssueSetProject.ProjectIsAProject": "proved",
	"IssueProject.StartsBeforeItsTarget": "proved",
	"IssueProject.NothingIsLost": "proved",
	"IssueProject.FollowsLifecycle": "proved",
	"IssueProject.ArchivedIsFrozen": "proved",
	"IssueProject.FinishingArchivesNothing": "proved",
	"IssueProject.WasGuardsTheWrite": "proved",
	"IssueProjectCreate.OnlyANewProjectIsCreated": "proved",
	"IssueProjectSetLead.WasGuardsTheWrite": "proved",
	"CodeSession.NothingIsLost": "proved",
	"CodeSession.TheOwnerNeverChanges": "proved",
	"CodeSession.ItsCheckfuSessionNeverChanges": "proved",
	"CodeSession.AnAttachedRunHasNoFailure": "proved",
	"CodeSession.ArchivedIsFrozen": "proved",
	"CodeSession.WasGuardsTheWrite": "proved",
	"Kira.AnIssuesNumberWasGivenOut": "proved",
	"Kira.TwoIssuesNeverShareANumber": "proved",
	"Kira.AnIssueIsLive": "reached",
	"Kira.AnIssueIsArchived": "reached",
	"Kira.AnIssueIsAssigned": "reached",
	"Kira.AnIssueIsInAProject": "reached",
	"Kira.AProjectIsLed": "reached",
	"Kira.AProjectIsArchived": "reached",
	"Kira.AnAgentIsDisconnected": "reached",
	"Kira.ACodeSessionIsInAProject": "reached",
	"Kira.ACodeSessionIsArchived": "reached",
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
