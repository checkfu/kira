import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { it } from "@effect/vitest"
import { Changed } from "../src/Changed.rejection.ts"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Email } from "../src/Email.ts"
import { AssignIssue, IssueAssigned } from "../src/Issue/AssignIssue.command.ts"
import { DescribeIssue, IssueDescribed } from "../src/Issue/DescribeIssue.command.ts"
import {
	AlreadyFiled,
	FileIssue,
	IssueFiled,
	IssueNumbered,
} from "../src/Issue/FileIssue.command.ts"
import { Issue } from "../src/Issue/Issue.aggregate.ts"
import { IssueId } from "../src/Issue/Issue.id.ts"
import { IssueDescription, IssueTitle } from "../src/Issue/Issue.values.ts"
import { IssueBoard } from "../src/Issue/IssueBoard.view.ts"
import { IssueDetail } from "../src/Issue/IssueDetail.view.ts"
import { IssueMoved, MoveIssue } from "../src/Issue/MoveIssue.command.ts"
import { NotFiled } from "../src/Issue/NotFiled.rejection.ts"
import { IssuePrioritized, PrioritizeIssue } from "../src/Issue/PrioritizeIssue.command.ts"
import { IssueRenamed, RenameIssue } from "../src/Issue/RenameIssue.command.ts"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"
import { Directory } from "../src/Member/Directory.view.ts"
import { JoinWorkspace, MemberJoined, NotYou } from "../src/Member/JoinWorkspace.command.ts"
import { Member } from "../src/Member/Member.aggregate.ts"
import { NotAMember } from "../src/Member/NotAMember.rejection.ts"
import { Team } from "../src/Team/Team.aggregate.ts"
import { KIR } from "../src/Team/Team.id.ts"
import { WORKSPACE } from "../src/Workspace.ts"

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
