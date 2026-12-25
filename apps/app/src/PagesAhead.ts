import { Schema } from "effect"
import { Router } from "effect/ui"
import type { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { IssuesPage } from "./IssuesPage.ts"
import * as Pages from "./Pages.ts"
import { AppRoute } from "./routes.ts"

// A link pointed at, focused or touched is most often followed. The page it opens has its file
// fetched then, and the pages opened most have what they show read too, so a press finds them
// ready. A page read a moment ago is not read again when it opens: each read stays fresh for a
// while (its `staleTime`).

/** Fetches a page's file alone. One that fails is fetched again when the page is opened. */
const fileOf = (page: Component.Lazy.Any) => () => {
	void page.preload()
	return []
}

const AHEAD = AppRoute.subset([
	"Issues",
	"MyIssues",
	"ProjectIssues",
	"Issue",
	"IssueByKey",
	"Project",
	"Doc",
	"Channel",
	"Inbox",
	"InboxNotice",
	"InboxApproval",
	"ProjectDocs",
	"Docs",
	"Table",
	"Row",
	"Designs",
	"Design",
	"Whiteboards",
	"Whiteboard",
	"Chat",
	"Threads",
	"Code",
	"CodeNew",
	"CodeSession",
	"CodeChanges",
	"CodeMachines",
	"CodePulls",
	"CodePull",
	"Automations",
	"Automation",
	"AutomationNew",
	"AutomationRuns",
	"AutomationRun",
	"Usage",
	"Cycles",
	"Cycle",
	"Dashboards",
	"Dashboard",
	"Bots",
	"BotsYours",
	"BotGroup",
	"HostedBot",
	"HostedBotSettings",
	"BotChat",
])

/** Reads ahead for the whole app. It shows nothing. */
export const PagesAhead = Html.component({
	name: "PagesAhead",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	subscriptions: () => [
		Router.prefetch(AHEAD, {
			Issues: (route) => [Router.page(IssuesPage, Pages.issuesProps(route))],
			MyIssues: (route) => [Router.page(IssuesPage, Pages.myIssuesProps(route))],
			// the list itself waits for how this person keeps it (its order and groups), so what goes
			// with it is read ahead and the list is not
			ProjectIssues: (route) => [Router.page(IssuesPage, Pages.projectIssuesProps(route))],
			Issue: ({ params }) => [Router.page(Pages.IssuePage, Pages.issueProps(params.key))],
			IssueByKey: ({ params }) => [Router.page(Pages.IssuePage, Pages.issueProps(params.key))],
			Project: ({ params }) => [Router.page(Pages.ProjectPage, { id: params.id })],
			Doc: (route) => [Router.page(Pages.DocPage, Pages.docProps(route, location.origin))],
			Channel: (route) => [Router.page(Pages.ChatPage, Pages.channelProps(route))],
			Inbox: fileOf(Pages.InboxPage),
			InboxNotice: fileOf(Pages.InboxPage),
			InboxApproval: fileOf(Pages.InboxPage),
			ProjectDocs: fileOf(Pages.ProjectDocs),
			Docs: fileOf(Pages.DocsPage),
			Table: fileOf(Pages.TablePage),
			Row: fileOf(Pages.RowPage),
			Designs: fileOf(Pages.DocsPage),
			Design: fileOf(Pages.DesignPage),
			Whiteboards: fileOf(Pages.DocsPage),
			Whiteboard: fileOf(Pages.WhiteboardPage),
			Chat: fileOf(Pages.ChatPage),
			Threads: fileOf(Pages.ThreadsPage),
			Code: fileOf(Pages.CodeHome),
			CodeNew: fileOf(Pages.CodeNewPage),
			CodeSession: fileOf(Pages.CodeSessionPage),
			CodeChanges: fileOf(Pages.CodeChangesPage),
			CodeMachines: fileOf(Pages.CodeMachinesPage),
			CodePulls: fileOf(Pages.CodePullsPage),
			CodePull: fileOf(Pages.PullPage),
			Automations: fileOf(Pages.AutomationsPage),
			Automation: fileOf(Pages.AutomationPage),
			AutomationNew: fileOf(Pages.AutomationNewPage),
			AutomationRuns: fileOf(Pages.AutomationRunsPage),
			AutomationRun: fileOf(Pages.AutomationRunPage),
			Usage: fileOf(Pages.UsagePage),
			Cycles: fileOf(Pages.CyclesPage),
			Cycle: fileOf(Pages.CyclePage),
			Dashboards: fileOf(Pages.DashboardsPage),
			Dashboard: fileOf(Pages.DashboardPage),
			Bots: fileOf(Pages.BotsPage),
			BotsYours: fileOf(Pages.Yours),
			BotsSkills: fileOf(Pages.Skills),
			BotsSharedNotes: fileOf(Pages.SharedNotes),
			BotsLibrary: fileOf(Pages.BotsFiles),
			BotsActivity: fileOf(Pages.BotActivity),
			BotGroup: fileOf(Pages.BotGroupPage),
			HostedBot: fileOf(Pages.BotHome),
			HostedBotSettings: fileOf(Pages.BotSettings),
			BotChat: fileOf(Pages.BotChatPage),
		}),
	],
	update: ($) => $.model,
	view: (h) => h.span.attrs({ hidden: "" }),
})
