import * as Domain from "@alchemy.run/domain"
import * as Layer from "effect/Layer"
import { Assignment } from "./Issue/Assignment.decision.ts"
import { Filing } from "./Issue/Filing.decision.ts"
import { Issue } from "./Issue/Issue.aggregate.ts"
import { IssueBoard, IssueBoardLive } from "./Issue/IssueBoard.view.ts"
import { IssueDetail, IssueDetailLive } from "./Issue/IssueDetail.view.ts"
import { OpenTexts, OpenTextsLive } from "./Issue/OpenTexts.query.ts"
import { Directory, DirectoryLive } from "./Member/Directory.view.ts"
import { Member } from "./Member/Member.aggregate.ts"
import { Team } from "./Team/Team.aggregate.ts"

export class Kira extends Domain.Model("Kira", {
	aggregates: [Team, Issue, Member],
	decisions: [Filing, Assignment],
	views: [IssueBoard, IssueDetail, Directory],
	queries: [OpenTexts],
	relations: {
		AnIssuesNumberWasGivenOut: Domain.Relation({
			over: { team: Team, issue: Issue },
			holds: ({ team, issue }) =>
				issue.state._tag !== "Filed" ||
				issue.state.team !== team.id ||
				issue.state.number <= team.state.lastNumber,
		}),
		TwoIssuesNeverShareANumber: Domain.Relation({
			over: { first: Issue, second: Issue },
			holds: ({ first, second }) =>
				first.state._tag !== "Filed" ||
				second.state._tag !== "Filed" ||
				first.state.team !== second.state.team ||
				first.state.number !== second.state.number,
		}),
	},
	invariants: {
		NoTwoIssuesShareANumber: (kira) =>
			kira.Issue.every((a) => {
				const first = a.state
				return (
					first._tag !== "Filed" ||
					kira.Issue.every(
						(b) =>
							b.id === a.id ||
							b.state._tag !== "Filed" ||
							b.state.team !== first.team ||
							b.state.number !== first.number,
					)
				)
			}),
	},
	sometimes: {
		AnIssueIsFiled: (kira) => kira.Issue.some((issue) => issue.state._tag === "Filed"),
		AnIssueIsAssigned: (kira) =>
			kira.Issue.some((issue) => issue.state._tag === "Filed" && issue.state.assignee !== null),
	},
}) {}

export const KiraHandlers = Layer.mergeAll(
	IssueBoardLive,
	IssueDetailLive,
	DirectoryLive,
	OpenTextsLive,
)
