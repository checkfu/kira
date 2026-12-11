import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { expect, it } from "@effect/vitest"
import { Counter, ISSUES, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { WORKSPACE } from "@kira/core/Workspace"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Issue } from "@kira/issues/Issue.aggregate"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { IssueSearch } from "@kira/issues/IssueSearch.query"
import { IssueDetail } from "@kira/issues/IssueDetail.view"
import { IssueFile, IssueFiled } from "@kira/issues/IssueFile.command"
import { IssueProjectSet, IssueSetProject } from "@kira/issues/IssueSetProject.command"
import { IssueProject } from "@kira/issues/IssueProject.aggregate"
import { IssueProjectCreate, IssueProjectCreated } from "@kira/issues/IssueProjectCreate.command"
import {
	IssueProjectArchive,
	IssueProjectArchived,
	IssueProjectLeadSet,
	IssueProjectSetLead,
	IssueProjectSetStart,
	IssueProjectSetStatus,
	IssueProjectSetTarget,
	IssueProjectStartSet,
	IssueProjectStatusSet,
	IssueProjectTargetSet,
} from "@kira/issues/IssueProjectEdit.command"
import { IssueProjectDetail } from "@kira/issues/IssueProjectDetail.view"
import {
	IssueProjectAlreadyCreated,
	IssueProjectIsArchived,
	IssueProjectNotCreated,
	IssueTargetBeforeStart,
} from "@kira/issues/IssueProjectRejections"
import { IssueProjects } from "@kira/issues/IssueProjects.view"
import { ProjectId } from "@kira/issues/Project.id"
import { ProjectDescription, ProjectTitle } from "@kira/issues/Project.values"
import type { Day } from "@kira/issues/Project.values"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const counter = Counter.ref(ISSUES)
const launch = IssueProject.ref(ProjectId.make("project-1"))
const first = Issue.ref(IssueId.make("issue-1"))

const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))
const joined = (email: Email, name: string) =>
	new PersonJoined({
		name: Domain.sealedInTest(PersonName, email, name),
		stamp: personOnScreen(email),
	})

const create = (
	options: {
		readonly lead?: Email | null
		readonly start?: Day | null
		readonly target?: Day | null
	} = {},
) =>
	new IssueProjectCreate({
		projectId: launch.id,
		title: ProjectTitle.plain(launch.id, "Launch"),
		description: ProjectDescription.plain(launch.id, ""),
		status: "planned",
		priority: "high",
		lead: options.lead ?? null,
		start: options.start ?? null,
		target: options.target ?? null,
	})

const created = (
	options: {
		readonly lead?: Email | null
		readonly start?: Day | null
		readonly target?: Day | null
	} = {},
) =>
	new IssueProjectCreated({
		title: Domain.sealedInTest(ProjectTitle, launch.id, "Launch"),
		description: Domain.sealedInTest(ProjectDescription, launch.id, ""),
		status: "planned",
		priority: "high",
		lead: options.lead ?? null,
		start: options.start ?? null,
		target: options.target ?? null,
		stamp: personOnScreen(ada),
	})

const file = (project: ProjectId | null) =>
	new IssueFile({
		issueId: first.id,
		title: IssueTitle.plain(first.id, "Write the launch post"),
		description: IssueDescription.plain(first.id, ""),
		status: "backlog",
		priority: "none",
		assignee: null,
		project,
	})

const filed = new IssueFiled({
	counter: ISSUES,
	number: 1,
	title: Domain.sealedInTest(IssueTitle, first.id, "Write the launch post"),
	description: Domain.sealedInTest(IssueDescription, first.id, ""),
	status: "backlog",
	priority: "none",
	assignee: null,
	stamp: personOnScreen(ada),
})

const took = new NumberTaken({ from: 0, to: 1, stamp: personOnScreen(ada) })

it.effect("a project is created once, and lists show it", () =>
	story(
		as(ada),
		Story.when(create()),
		Story.then(launch, created()),
		Story.when(create()),
		Story.rejected(new IssueProjectAlreadyCreated()),
		Story.view(
			IssueProjects,
			WORKSPACE,
			(list) =>
				list.projects[launch.id]?.status === "planned" &&
				list.projects[launch.id]?.archived === false,
		),
	),
)

it.effect("a project's lead is a person who has joined", () =>
	story(
		as(ada),
		Story.when(create({ lead: grace })),
		Story.rejected(new NotActive({ email: grace })),
		Story.given(Person.ref(grace), joined(grace, "Grace")),
		Story.when(create({ lead: grace })),
		Story.then(launch, created({ lead: grace })),
		Story.when(new IssueProjectSetLead({ projectId: launch.id, was: grace, lead: null })),
		Story.then(
			launch,
			new IssueProjectLeadSet({ from: grace, to: null, stamp: personOnScreen(ada) }),
		),
		Story.when(new IssueProjectSetLead({ projectId: launch.id, was: grace, lead: null })),
		Story.rejected(new Changed({ found: null })),
	),
)

it.effect("a project never ends before it starts", () =>
	story(
		as(ada),
		Story.when(create({ start: 20_270_301, target: 20_270_201 })),
		Story.rejected(new IssueTargetBeforeStart()),
		Story.when(create({ start: 20_270_101, target: 20_270_201 })),
		Story.then(launch, created({ start: 20_270_101, target: 20_270_201 })),
		Story.when(
			new IssueProjectSetStart({ projectId: launch.id, was: 20_270_101, start: 20_270_315 }),
		),
		Story.then(
			launch,
			Story.inOrder(
				new IssueProjectStartSet({ from: 20_270_101, to: 20_270_315, stamp: personOnScreen(ada) }),
				new IssueProjectTargetSet({ from: 20_270_201, to: 20_270_315, stamp: personOnScreen(ada) }),
			),
		),
		Story.when(
			new IssueProjectSetTarget({ projectId: launch.id, was: 20_270_315, target: 20_270_310 }),
		),
		Story.then(
			launch,
			Story.inOrder(
				new IssueProjectTargetSet({ from: 20_270_315, to: 20_270_310, stamp: personOnScreen(ada) }),
				new IssueProjectStartSet({ from: 20_270_315, to: 20_270_310, stamp: personOnScreen(ada) }),
			),
		),
	),
)

it.effect("completing a project archives nothing", () =>
	story(
		Story.given(launch, created()),
		as(ada),
		Story.when(
			new IssueProjectSetStatus({ projectId: launch.id, was: "planned", status: "completed" }),
		),
		Story.then(
			launch,
			new IssueProjectStatusSet({ from: "planned", to: "completed", stamp: personOnScreen(ada) }),
		),
		Story.view(
			IssueProjectDetail,
			launch,
			(detail) =>
				detail.project?.status === "completed" &&
				detail.project.archived === false &&
				detail.activity.map((line) => line.kind).join() === "created,status",
		),
	),
)

it.effect("an issue is filed into a project, and moves out of it", () =>
	story(
		as(ada),
		Story.when(file(launch.id)),
		Story.rejected(new IssueProjectNotCreated()),
		Story.given(launch, created()),
		Story.when(file(launch.id)),
		Story.replied({ number: 1 }),
		Story.then(counter, took),
		Story.then(
			first,
			Story.inOrder(
				filed,
				new IssueProjectSet({ from: null, to: launch.id, stamp: personOnScreen(ada) }),
			),
		),
		Story.when(new IssueSetProject({ issueId: first.id, was: launch.id, project: null })),
		Story.then(
			first,
			new IssueProjectSet({ from: launch.id, to: null, stamp: personOnScreen(ada) }),
		),
		Story.query(IssueSearch, {}, (page) => {
			expect(page.entries.find((issue) => issue.id === first.id)?.project).toBeNull()
		}),
		Story.view(
			IssueDetail,
			first,
			(detail) => detail.activity.map((line) => line.kind).join() === "filed,project,project",
		),
	),
)

it.effect("an issue only joins a project that exists and isn't archived", () =>
	story(
		Story.given(counter, took),
		Story.given(first, filed),
		as(ada),
		Story.when(new IssueSetProject({ issueId: first.id, was: null, project: launch.id })),
		Story.rejected(new IssueProjectNotCreated()),
		Story.given(launch, created(), new IssueProjectArchived({ stamp: personOnScreen(ada) })),
		Story.when(new IssueSetProject({ issueId: first.id, was: null, project: launch.id })),
		Story.rejected(new IssueProjectIsArchived()),
	),
)

it.effect("an archived project takes no edits until it is restored", () =>
	story(
		Story.given(launch, created(), new IssueProjectArchived({ stamp: personOnScreen(ada) })),
		as(ada),
		Story.when(
			new IssueProjectSetStatus({ projectId: launch.id, was: "planned", status: "started" }),
		),
		Story.rejected(new Archived()),
		Story.when(new IssueProjectArchive({ projectId: launch.id })),
		Story.then(launch),
	),
)
