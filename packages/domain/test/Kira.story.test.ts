import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { it } from "@effect/vitest"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Email } from "@kira/kernel/Email"
import { AssignIssue, IssueAssigned } from "@kira/issues/AssignIssue.command"
import { DescribeIssue, IssueDescribed } from "@kira/issues/DescribeIssue.command"
import { AlreadyFiled, FileIssue, IssueFiled, IssueNumbered } from "@kira/issues/FileIssue.command"
import { Issue } from "@kira/issues/Issue.aggregate"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { IssueBoard } from "@kira/issues/IssueBoard.view"
import { IssueDetail } from "@kira/issues/IssueDetail.view"
import { IssueMoved, MoveIssue } from "@kira/issues/MoveIssue.command"
import { NotFiled } from "@kira/issues/NotFiled.rejection"
import { IssuePrioritized, PrioritizeIssue } from "@kira/issues/PrioritizeIssue.command"
import { IssueRenamed, RenameIssue } from "@kira/issues/RenameIssue.command"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"
import { Directory } from "@kira/kernel/Member/Directory.view"
import { JoinWorkspace, MemberJoined, NotYou } from "@kira/kernel/Member/JoinWorkspace.command"
import { Member } from "@kira/kernel/Member/Member.aggregate"
import { NotAMember } from "@kira/kernel/Member/NotAMember.rejection"
import { Team } from "@kira/kernel/Team/Team.aggregate"
import { KIR } from "@kira/kernel/Team/Team.id"
import { WORKSPACE } from "@kira/kernel/Workspace"

const story = Story.make(Kira, { layer: KiraHandlers.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const kir = Team.ref(KIR)
const first = Issue.ref(IssueId.make("issue-1"))
const second = Issue.ref(IssueId.make("issue-2"))

const typed = (text: string, issueId: IssueId = first.id) => IssueTitle.plain(issueId, text)
const titled = (text: string, issueId: IssueId = first.id) =>
	Domain.sealedInTest(IssueTitle, issueId, text)
const written = (text: string, issueId: IssueId = first.id) => IssueDescription.plain(issueId, text)
const described = (text: string, issueId: IssueId = first.id) =>
	Domain.sealedInTest(IssueDescription, issueId, text)

const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))

const file = (issueId: IssueId, title: string, assignee: Email | null = null) =>
	new FileIssue({
		issueId,
		team: kir.id,
		title: typed(title, issueId),
		description: written("", issueId),
		status: "backlog",
		priority: "none",
		assignee,
	})

const filed = (
	number: number,
	title: string,
	assignee: Email | null = null,
	issueId: IssueId = number === 2 ? second.id : first.id,
) =>
	new IssueFiled({
		team: kir.id,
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
		Story.when(new JoinWorkspace({ email: ada, name: "Ada" })),
		Story.then(Member.ref(ada), new MemberJoined({ name: "Ada", stamp: personOnScreen(ada) })),
		Story.when(new JoinWorkspace({ email: ada, name: "Ada" })),
		Story.then(Member.ref(ada)),
		Story.view(Directory, WORKSPACE, { people: { [ada]: { email: ada, name: "Ada" } } }),
	),
)

it.effect("nobody joins as someone else", () =>
	story(
		as(ada),
		Story.when(new JoinWorkspace({ email: grace, name: "Grace" })),
		Story.rejected(new NotYou()),
	),
)

it.effect("each issue a team files takes its next number", () =>
	story(
		as(ada),
		Story.when(file(first.id, "Add search")),
		Story.replied({ number: 1 }),
		Story.then(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
		Story.then(first, filed(1, "Add search")),
		Story.when(file(second.id, "Fix the sidebar")),
		Story.replied({ number: 2 }),
		Story.then(kir, new IssueNumbered({ number: 2, stamp: personOnScreen(ada) })),
		Story.then(second, filed(2, "Fix the sidebar")),
		Story.view(
			IssueBoard,
			WORKSPACE,
			(board) =>
				Object.values(board.issues)
					.map((issue) => issue.number)
					.toSorted((a, b) => a - b)
					.join() === "1,2" &&
				Object.values(board.issues).every((issue) => !Object.hasOwn(issue, "description")),
		),
	),
)

it.effect("an issue is filed once", () =>
	story(
		Story.given(first, filed(1, "Add search")),
		Story.given(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
		as(ada),
		Story.when(file(first.id, "Add search again")),
		Story.rejected(new AlreadyFiled()),
	),
)

it.effect("an issue is assigned only to a member", () =>
	story(
		as(ada),
		Story.when(file(first.id, "Add search", grace)),
		Story.rejected(new NotAMember({ email: grace })),
		Story.given(
			Member.ref(grace),
			new MemberJoined({ name: "Grace", stamp: personOnScreen(grace) }),
		),
		Story.when(file(first.id, "Add search", grace)),
		Story.then(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
		Story.then(first, filed(1, "Add search", grace)),
	),
)

it.effect("each edit records what changed and who changed it", () =>
	story(
		Story.given(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
		Story.given(first, filed(1, "Add search")),
		Story.given(
			Member.ref(grace),
			new MemberJoined({ name: "Grace", stamp: personOnScreen(grace) }),
		),
		as(ada),
		Story.when(
			new RenameIssue({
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
		Story.when(new MoveIssue({ issueId: first.id, was: "backlog", status: "in_progress" })),
		Story.then(
			first,
			new IssueMoved({ from: "backlog", to: "in_progress", stamp: personOnScreen(ada) }),
		),
		Story.when(new PrioritizeIssue({ issueId: first.id, was: "none", priority: "high" })),
		Story.then(
			first,
			new IssuePrioritized({ from: "none", to: "high", stamp: personOnScreen(ada) }),
		),
		Story.when(
			new DescribeIssue({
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
		Story.when(new AssignIssue({ issueId: first.id, was: null, assignee: grace })),
		Story.then(first, new IssueAssigned({ from: null, to: grace, stamp: personOnScreen(ada) })),
		Story.when(new AssignIssue({ issueId: first.id, was: grace, assignee: null })),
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
		Story.given(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(
			new RenameIssue({
				issueId: first.id,
				was: titled("Add search").box,
				title: typed("Add search"),
			}),
		),
		Story.then(first),
		Story.when(new MoveIssue({ issueId: first.id, was: "backlog", status: "backlog" })),
		Story.then(first),
		Story.when(new AssignIssue({ issueId: first.id, was: null, assignee: null })),
		Story.then(first),
	),
)

it.effect("an edit made from a stale value is refused and changes nothing", () =>
	story(
		Story.given(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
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
			new RenameIssue({ issueId: first.id, was: titled("Add search").box, title: typed("Search") }),
		),
		Story.rejected(new Changed({ found: titled("Add issue search").box })),
		Story.when(new MoveIssue({ issueId: first.id, was: "todo", status: "done" })),
		Story.rejected(new Changed({ found: "backlog" })),
		Story.when(new AssignIssue({ issueId: first.id, was: grace, assignee: null })),
		Story.rejected(new Changed({ found: null })),
		Story.then(first),
	),
)

it.effect("an issue that was never filed can't be edited", () =>
	story(
		as(ada),
		Story.when(
			new RenameIssue({
				issueId: first.id,
				was: titled("Add search").box,
				title: typed("Add search"),
			}),
		),
		Story.rejected(new NotFiled()),
		Story.when(new AssignIssue({ issueId: first.id, was: null, assignee: null })),
		Story.rejected(new NotFiled()),
	),
)

it.effect("an issue is assigned only to someone who has joined", () =>
	story(
		Story.given(kir, new IssueNumbered({ number: 1, stamp: personOnScreen(ada) })),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(new AssignIssue({ issueId: first.id, was: null, assignee: grace })),
		Story.rejected(new NotAMember({ email: grace })),
	),
)
