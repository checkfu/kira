import { Api } from "@kira/board/Api"
import { Dashboard, DashboardField, NewDashboard } from "@kira/board/Dashboards"
import { Value } from "@kira/board/Sql"
import { Id } from "@kira/board/Values"
import { Effect } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

// Dashboards as the screens read and change them: the list, one with its charts answered, a new
// one, a change to one, and a question asked before it is saved as a chart.

/** The workspace's dashboards, newest first. */
export class DashboardsOf extends UiRpc.QueryService<DashboardsOf>()("kira/Dashboards", {
	group: Api,
	client: KiraClient,
	tag: "DashboardList",
	staleTime: "1 minute",
}) {}

/** One dashboard, each chart with what it answers now. */
export class DashboardOf extends UiRpc.QueryService<DashboardOf>()("kira/Dashboard", {
	group: Api,
	client: KiraClient,
	tag: "DashboardGet",
	staleTime: "30 seconds",
}) {}

/** Makes a dashboard under a new id. */
export class CreateDashboard extends AppCommand.Service<CreateDashboard>()("kira/CreateDashboard", {
	args: { dashboard: NewDashboard.mapFields(({ id: _, ...fields }) => fields) },
	success: Dashboard,
	error: Failure,
	invalidates: () => [DashboardsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ dashboard }) =>
					Effect.flatMap(newId("dash"), (id) =>
						UiRpc.wrap(
							keyed((key) => client.DashboardCreate({ dashboard: { ...dashboard, id }, key })),
						),
					),
		),
	)
}

/** This page's minutes from UTC: a chart's days and weeks are the reader's own. */
export const offsetHere = () => -new Date().getTimezoneOffset()

/** Keep the numeric offset for today's date filters and readers without named zones. */
export const chartTimeHere = () => ({
	offset: offsetHere(),
	zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
})

/** Renames a dashboard, changes its description or its charts, or archives it. */
export class EditDashboard extends AppCommand.Service<EditDashboard>()("kira/EditDashboard", {
	args: { id: Id, field: DashboardField, was: Value, to: Value },
	success: Dashboard,
	error: Failure,
	invalidates: ({ id }) => [DashboardsOf, DashboardOf.entry({ id, ...chartTimeHere() })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.DashboardEdit({ id, field, was, to, key }))),
		),
	)
}

/** What a question answers now: a chart's rows, while it is made. */
export class AskQuestion extends UiRpc.CommandService<AskQuestion>()("kira/AskQuestion", {
	group: Api,
	client: KiraClient,
	tag: "QuestionAsk",
	mode: "switch",
}) {}

/** What a question answers now, read as a screen shows it: how many records a queue matches. */
export class QuestionAnswerOf extends UiRpc.QueryService<QuestionAnswerOf>()(
	"kira/QuestionAnswer",
	{ group: Api, client: KiraClient, tag: "QuestionAsk", staleTime: "30 seconds" },
) {}

/** What the models cost over a period, split one way. */
export class UsageOf extends UiRpc.QueryService<UsageOf>()("kira/Usage", {
	group: Api,
	client: KiraClient,
	tag: "Usage",
	staleTime: "30 seconds",
}) {}

/** Everything dashboards need, read and changed. */
export const DashboardsData = together(
	refreshed(DashboardsOf, "DashboardList"),
	refreshed(DashboardOf, "DashboardGet"),
	held(CreateDashboard),
	held(EditDashboard),
	held(AskQuestion),
	refreshed(QuestionAnswerOf, "QuestionAsk"),
	refreshed(UsageOf, "Usage"),
)
