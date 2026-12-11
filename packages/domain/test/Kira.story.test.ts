import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { expect, it } from "@effect/vitest"
import { Counter, ISSUES, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Directory } from "@kira/core/Person/Directory.view"
import {
	JoinWorkspace,
	NotYou,
	PersonJoined,
	PersonName,
} from "@kira/core/Person/JoinWorkspace.command"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { WORKSPACE } from "@kira/core/Workspace"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Issue } from "@kira/issues/Issue.aggregate"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import {
	IssueArchive,
	IssueArchived,
	IssueRestore,
	IssueRestored,
} from "@kira/issues/IssueArchive.command"
import { IssueAssign, IssueAssigned } from "@kira/issues/IssueAssign.command"
import { IssueSearch } from "@kira/issues/IssueSearch.query"
import { IssueDescribe, IssueDescribed } from "@kira/issues/IssueDescribe.command"
import { IssueDetail } from "@kira/issues/IssueDetail.view"
import { IssueFile, IssueFiled } from "@kira/issues/IssueFile.command"
import { IssueAlreadyFiled, IssueNotFiled } from "@kira/issues/IssueRejections"
import { IssueRename, IssueRenamed } from "@kira/issues/IssueRename.command"
import { IssuePrioritySet, IssueSetPriority } from "@kira/issues/IssueSetPriority.command"
import { IssueSetStatus, IssueStatusSet } from "@kira/issues/IssueSetStatus.command"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const counter = Counter.ref(ISSUES)
const first = Issue.ref(IssueId.make("issue-1"))
const second = Issue.ref(IssueId.make("issue-2"))

const typed = (text: string, issueId: IssueId = first.id) => IssueTitle.plain(issueId, text)
const titled = (text: string, issueId: IssueId = first.id) =>
	Domain.sealedInTest(IssueTitle, issueId, text)
const written = (text: string, issueId: IssueId = first.id) => IssueDescription.plain(issueId, text)
const described = (text: string, issueId: IssueId = first.id) =>
	Domain.sealedInTest(IssueDescription, issueId, text)

const named = (text: string, email: Email) => Domain.sealedInTest(PersonName, email, text)
const joined = (email: Email, name: string) =>
	new PersonJoined({ name: named(name, email), stamp: personOnScreen(email) })
const took = (number: number) =>
	new NumberTaken({ from: number - 1, to: number, stamp: personOnScreen(ada) })

const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))

const file = (issueId: IssueId, title: string, assignee: Email | null = null) =>
	new IssueFile({
		issueId,
		title: typed(title, issueId),
		description: written("", issueId),
		status: "backlog",
		priority: "none",
		assignee,
		project: null,
	})

const filed = (
	number: number,
	title: string,
	assignee: Email | null = null,
	issueId: IssueId = number === 2 ? second.id : first.id,
) =>
	new IssueFiled({
		counter: ISSUES,
		number,
		title: titled(title, issueId),
		description: described("", issueId),
		status: "backlog",
		priority: "none",
		assignee,
		stamp: personOnScreen(ada),
	})

it.effect("someone joins as themselves, once", () =>
	story(
		as(ada),
		Story.when(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") })),
		Story.then(Person.ref(ada), joined(ada, "Ada")),
		Story.when(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") })),
		Story.then(Person.ref(ada)),
		Story.view(Directory, WORKSPACE, {
			people: { [ada]: { email: ada, name: named("Ada", ada) } },
		}),
	),
)

it.effect("nobody joins as someone else", () =>
	story(
		as(ada),
		Story.when(new JoinWorkspace({ email: grace, name: PersonName.plain(grace, "Grace") })),
		Story.rejected(new NotYou()),
	),
)

it.effect("each issue a team files takes its next number", () =>
	story(
		as(ada),
		Story.when(file(first.id, "Add search")),
		Story.replied({ number: 1 }),
		Story.then(counter, took(1)),
		Story.then(first, filed(1, "Add search")),
		Story.when(file(second.id, "Fix the sidebar")),
		Story.replied({ number: 2 }),
		Story.then(counter, took(2)),
		Story.then(second, filed(2, "Fix the sidebar")),
		Story.query(IssueSearch, {}, (page) => {
			expect(page.entries.map((issue) => issue.number)).toEqual([2, 1])
			expect(page.entries.every((issue) => !Object.hasOwn(issue, "description"))).toBe(true)
		}),
	),
)

it.effect("an issue is filed once", () =>
	story(
		Story.given(first, filed(1, "Add search")),
		Story.given(counter, took(1)),
		as(ada),
		Story.when(file(first.id, "Add search again")),
		Story.rejected(new IssueAlreadyFiled()),
	),
)

it.effect("an issue is assigned only to an active person", () =>
	story(
		as(ada),
		Story.when(file(first.id, "Add search", grace)),
		Story.rejected(new NotActive({ email: grace })),
		Story.given(Person.ref(grace), joined(grace, "Grace")),
		Story.when(file(first.id, "Add search", grace)),
		Story.then(counter, took(1)),
		Story.then(first, filed(1, "Add search", grace)),
	),
)

it.effect("each edit records what changed and who changed it", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		Story.given(Person.ref(grace), joined(grace, "Grace")),
		as(ada),
		Story.when(
			new IssueRename({
				issueId: first.id,
				was: titled("Add search").box,
				title: typed("Add issue search"),
			}),
		),
		Story.then(
			first,
			new IssueRenamed({
				from: titled("Add search"),
				to: titled("Add issue search"),
				stamp: personOnScreen(ada),
			}),
		),
		Story.when(new IssueSetStatus({ issueId: first.id, was: "backlog", status: "in_progress" })),
		Story.then(
			first,
			new IssueStatusSet({ from: "backlog", to: "in_progress", stamp: personOnScreen(ada) }),
		),
		Story.when(new IssueSetPriority({ issueId: first.id, was: "none", priority: "high" })),
		Story.then(
			first,
			new IssuePrioritySet({ from: "none", to: "high", stamp: personOnScreen(ada) }),
		),
		Story.when(
			new IssueDescribe({
				issueId: first.id,
				was: described("").box,
				description: written("By title or key."),
			}),
		),
		Story.then(
			first,
			new IssueDescribed({
				from: described(""),
				to: described("By title or key."),
				stamp: personOnScreen(ada),
			}),
		),
		Story.when(new IssueAssign({ issueId: first.id, was: null, assignee: grace })),
		Story.then(first, new IssueAssigned({ from: null, to: grace, stamp: personOnScreen(ada) })),
		Story.when(new IssueAssign({ issueId: first.id, was: grace, assignee: null })),
		Story.then(first, new IssueAssigned({ from: grace, to: null, stamp: personOnScreen(ada) })),
		Story.view(
			IssueDetail,
			first,
			(detail) =>
				detail.issue?.title.box === titled("Add issue search").box &&
				detail.issue.status === "in_progress" &&
				detail.issue.priority === "high" &&
				detail.issue.description.box === described("By title or key.").box &&
				detail.issue.assignee === null &&
				detail.activity.map((line) => line.kind).join() ===
					"filed,title,status,priority,assignee,assignee",
		),
	),
)

it.effect("an edit that changes nothing records nothing", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(
			new IssueRename({
				issueId: first.id,
				was: titled("Add search").box,
				title: typed("Add search"),
			}),
		),
		Story.then(first),
		Story.when(new IssueSetStatus({ issueId: first.id, was: "backlog", status: "backlog" })),
		Story.then(first),
		Story.when(new IssueAssign({ issueId: first.id, was: null, assignee: null })),
		Story.then(first),
	),
)

it.effect("an edit made from a stale value is refused and changes nothing", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		Story.given(
			first,
			new IssueRenamed({
				from: titled("Add search"),
				to: titled("Add issue search"),
				stamp: personOnScreen(grace),
			}),
		),
		as(ada),
		Story.when(
			new IssueRename({ issueId: first.id, was: titled("Add search").box, title: typed("Search") }),
		),
		Story.rejected(new Changed({ found: titled("Add issue search").box })),
		Story.when(new IssueSetStatus({ issueId: first.id, was: "todo", status: "done" })),
		Story.rejected(new Changed({ found: "backlog" })),
		Story.when(new IssueAssign({ issueId: first.id, was: grace, assignee: null })),
		Story.rejected(new Changed({ found: null })),
		Story.then(first),
	),
)

it.effect("an issue that was never filed can't be edited", () =>
	story(
		as(ada),
		Story.when(
			new IssueRename({
				issueId: first.id,
				was: titled("Add search").box,
				title: typed("Add search"),
			}),
		),
		Story.rejected(new IssueNotFiled()),
		Story.when(new IssueAssign({ issueId: first.id, was: null, assignee: null })),
		Story.rejected(new IssueNotFiled()),
	),
)

it.effect("an issue already filed is assigned only to an active person", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(new IssueAssign({ issueId: first.id, was: null, assignee: grace })),
		Story.rejected(new NotActive({ email: grace })),
	),
)

it.effect("an archived issue keeps its number and takes no edit until it is restored", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(new IssueArchive({ issueId: first.id })),
		Story.then(first, new IssueArchived({ stamp: personOnScreen(ada) })),
		Story.when(new IssueArchive({ issueId: first.id })),
		Story.then(first),
		Story.when(new IssueSetStatus({ issueId: first.id, was: "backlog", status: "done" })),
		Story.rejected(new Archived()),
		Story.when(new IssueAssign({ issueId: first.id, was: null, assignee: ada })),
		Story.rejected(new Archived()),
		Story.query(IssueSearch, { archived: true }, (page) => {
			expect(page.entries.find((issue) => issue.id === first.id)?.archived).toBe(true)
		}),
		Story.when(file(second.id, "Fix the sidebar")),
		Story.then(counter, took(2)),
		Story.then(second, filed(2, "Fix the sidebar")),
		Story.when(new IssueRestore({ issueId: first.id })),
		Story.then(first, new IssueRestored({ stamp: personOnScreen(ada) })),
		Story.when(new IssueSetStatus({ issueId: first.id, was: "backlog", status: "done" })),
		Story.then(
			first,
			new IssueStatusSet({ from: "backlog", to: "done", stamp: personOnScreen(ada) }),
		),
		Story.view(
			IssueDetail,
			first,
			(detail) =>
				detail.issue?.archived === false &&
				detail.issue.number === 1 &&
				detail.activity.map((line) => line.kind).join() === "filed,archived,restored,status",
		),
	),
)

it.effect("an issue that was never filed can't be archived or restored", () =>
	story(
		as(ada),
		Story.when(new IssueArchive({ issueId: first.id })),
		Story.rejected(new IssueNotFiled()),
		Story.when(new IssueRestore({ issueId: first.id })),
		Story.rejected(new IssueNotFiled()),
	),
)
