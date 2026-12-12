import { Route } from "effect/ui"
import { Schema } from "effect"
import type { Issue } from "./Issue.ts"
import { issueKey } from "./Issue.ts"

/** An issue list's layout as its address holds it: the list has none, the board says so. */
const LayoutInAddress = Schema.optional(Schema.Literals(["board"]))

export const AppRoute = Route.union({
	// `?view=board` is the board: a link and a reload keep the layout
	Issues: Route.make("/", { search: { view: LayoutInAddress } }),
	MyIssues: Route.make("/my-issues", { search: { view: LayoutInAddress } }),
	Inbox: Route.make("/inbox"),
	InboxFilter: Route.make("/inbox/:filter", {
		params: { filter: Schema.Literals(["mentions", "assigned", "approvals"]) },
	}),
	InboxNotice: Route.make("/inbox/:filter/:notice", {
		params: { filter: Schema.Literals(["all", "mentions", "assigned"]), notice: Schema.String },
	}),
	Triage: Route.make("/triage"),
	Issue: Route.make("/issue/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
	IssueByKey: Route.make("/issue/:key", { params: { key: Schema.String } }),
	// links from when an issue was called a task, with and without the title after the key
	OldIssue: Route.make("/task/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
	OldIssueByKey: Route.make("/task/:key", { params: { key: Schema.String } }),
	Projects: Route.make("/projects"),
	Project: Route.make("/project/:id", { params: { id: Schema.String } }),
	ProjectIssues: Route.make("/project/:id/issues", {
		params: { id: Schema.String },
		search: { view: LayoutInAddress },
	}),
	// a saved view of an issue list; `?layout=` is the layout chosen on its page, over the saved one
	View: Route.make("/view/:id", {
		params: { id: Schema.String },
		search: { layout: Schema.optional(Schema.Literals(["list", "board"])) },
	}),
	ProjectUpdates: Route.make("/project/:id/updates", { params: { id: Schema.String } }),
	Docs: Route.make("/docs"),
	Doc: Route.make("/doc/:id", { params: { id: Schema.String } }),
	Designs: Route.make("/designs"),
	Design: Route.make("/design/:id", { params: { id: Schema.String } }),
	Code: Route.make("/code"),
	CodeInProject: Route.make("/code/project/:project", { params: { project: Schema.String } }),
	/** Code's start, with a message's words to begin from. */
	CodeFromMessage: Route.make("/code/from/:message", { params: { message: Schema.String } }),
	Chat: Route.make("/chat"),
	Channel: Route.make("/chat/:id", { params: { id: Schema.String } }),
	CodeMachines: Route.make("/code/machines"),
	CodeSession: Route.make("/code/:id", { params: { id: Schema.String } }),
	Agents: Route.make("/agents"),
	AgentSession: Route.make("/agents/session/:agent/:day", {
		params: { agent: Schema.String, day: Schema.String },
	}),
	AgentsChanges: Route.make("/agents/changes/:by/:from", {
		params: { by: Schema.String, from: Schema.FiniteFromString },
	}),
	AgentsImport: Route.make("/agents/import/:id", { params: { id: Schema.String } }),
	AgentsRefused: Route.make("/agents/refused"),
	AgentsConnected: Route.make("/agents/connected"),
	// Settings is a dialog over the home list; these give it an address to link to and reload
	Settings: Route.make("/settings"),
	SettingsSection: Route.make("/settings/:section", { params: { section: Schema.String } }),
	NotFound: Route.make("/*"),
})

const slugOf = (title: string) =>
	title
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-+|-+$/gu, "")
		.slice(0, 60)
		.replace(/-+$/u, "")

/** Where an issue opens: its key, then its title, so a link reads as what it names. */
export const issueRoute = (prefix: string, issue: Pick<Issue, "number" | "title">) =>
	AppRoute.Issue({ params: { key: issueKey(prefix, issue), slug: slugOf(issue.title) || "issue" } })

export const issueHref = (prefix: string, issue: Pick<Issue, "number" | "title">) =>
	AppRoute.print(issueRoute(prefix, issue))

export { numberOfKey } from "./Issue.ts"

export const projectHref = (id: string) => AppRoute.print(AppRoute.Project({ params: { id } }))

export const projectIssuesHref = (id: string) =>
	AppRoute.print(AppRoute.ProjectIssues({ params: { id } }))

export const projectUpdatesHref = (id: string) =>
	AppRoute.print(AppRoute.ProjectUpdates({ params: { id } }))

export const docsHref = () => AppRoute.print(AppRoute.Docs())

export const docHref = (id: string) => AppRoute.print(AppRoute.Doc({ params: { id } }))

export const designsHref = () => AppRoute.print(AppRoute.Designs())

export const designHref = (id: string) => AppRoute.print(AppRoute.Design({ params: { id } }))

export const codeHref = () => AppRoute.print(AppRoute.Code())

export const chatHref = () => AppRoute.print(AppRoute.Chat())

export const channelHref = (id: string) => AppRoute.print(AppRoute.Channel({ params: { id } }))

export const codeMachinesHref = () => AppRoute.print(AppRoute.CodeMachines())

/** A machine on the machines page: an address to link and to talk about. */
export const machineHref = (id: string) => `${codeMachinesHref()}#${id}`

export const codeSessionHref = (id: string) =>
	AppRoute.print(AppRoute.CodeSession({ params: { id } }))

export const codeFromMessageHref = (message: string) =>
	AppRoute.print(AppRoute.CodeFromMessage({ params: { message } }))

export const codeInProjectHref = (project: string) =>
	AppRoute.print(AppRoute.CodeInProject({ params: { project } }))

/** Which rows the inbox shows: all of them, or one reason's. */
export type InboxShows = "all" | "mentions" | "assigned"
/** The inbox's lists: those rows, or the held commands waiting for a person's yes. */
export type InboxList = InboxShows | "approvals"

/** The inbox showing these rows. */
export const inboxHref = (shows: InboxList) =>
	AppRoute.print(
		shows === "all" ? AppRoute.Inbox() : AppRoute.InboxFilter({ params: { filter: shows } }),
	)

/** A notice open beside the inbox, which keeps showing the same rows. */
export const noticeHref = (shows: InboxShows, notice: string) =>
	AppRoute.print(AppRoute.InboxNotice({ params: { filter: shows, notice } }))

/** Everything one person or agent changed since a moment, that still stands. */
/** What an import brought in that still stands, to undo it all. */
export const importChangesHref = (id: string) =>
	AppRoute.print(AppRoute.AgentsImport({ params: { id } }))

export const changesSinceHref = (by: string, from: number) =>
	AppRoute.print(AppRoute.AgentsChanges({ params: { by, from } }))

/** One agent's session: what it changed in a day. */
export const agentSessionHref = (agent: string, day: string) =>
	AppRoute.print(AppRoute.AgentSession({ params: { agent, day } }))
