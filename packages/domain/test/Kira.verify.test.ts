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
	"Task.ATaskHasANumber": "proved",
	"Task.NothingIsLost": "proved",
	"Task.FollowsLifecycle": "proved",
	"Task.ArchivedIsFrozen": "proved",
	"Task.WasGuardsTheWrite": "proved",
	"Task.TheNumberNeverChanges": "proved",
	"Task.TopsHaveNoHome": "proved",
	"Task.TypeNeverChanges": "proved",
	"Task.UnlessChangedSinceGuards": "proved",
	"Task.FromIsWhatWasThere": "proved",
	"TaskFile.AFiledTaskTakesTheNextNumber": "proved",
	"TaskFile.OnlyANewTaskIsFiled": "proved",
	"TaskImport.AnImportedTaskTakesTheNextNumber": "proved",
	"TaskImport.OnlyANewTaskIsImported": "proved",
	"TaskAssign.WasGuardsTheWrite": "proved",
	"TaskSetProject.WasGuardsTheWrite": "proved",
	"TaskSetProject.ProjectIsAProject": "proved",
	"Project.StartsBeforeItsTarget": "proved",
	"Project.NothingIsLost": "proved",
	"Project.FollowsLifecycle": "proved",
	"Project.ArchivedIsFrozen": "proved",
	"Project.FinishingArchivesNothing": "proved",
	"Project.WasGuardsTheWrite": "proved",
	"Project.TopsHaveNoHome": "proved",
	"Project.TypeNeverChanges": "proved",
	"Project.UnlessChangedSinceGuards": "proved",
	"Project.FromIsWhatWasThere": "proved",
	"ProjectCreate.OnlyANewProjectIsCreated": "proved",
	"ProjectSetLead.WasGuardsTheWrite": "proved",
	"CodeSession.NothingIsLost": "proved",
	"CodeSession.TheOwnerNeverChanges": "proved",
	"CodeSession.ItsCheckfuSessionNeverChanges": "proved",
	"CodeSession.AnAttachedRunHasNoFailure": "proved",
	"CodeSession.ArchivedIsFrozen": "proved",
	"CodeSession.WasGuardsTheWrite": "proved",
	"Kira.ATasksNumberWasGivenOut": "proved",
	"Kira.TwoTasksNeverShareANumber": "proved",
	"Kira.ATaskIsLive": "reached",
	"Kira.ATaskIsArchived": "reached",
	"Kira.ATaskIsAssigned": "reached",
	"Kira.ATaskIsInAProject": "reached",
	"Kira.AProjectIsLed": "reached",
	"Kira.AProjectIsArchived": "reached",
	"Kira.AProjectIsPurged": "reached",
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
				// importing a task is one more way to take a number: every pair of commands still fits
				budget: 400_000,
				// archiving and restoring may name a version, and most picked at random are refused: more walks
				// still reach the steps three commands deep (a task moved between projects)
				walks: { count: 400 },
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
