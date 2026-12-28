import { MINE_TABS } from "@kira/board/Views"
import { UsageBy, UsagePeriod } from "@kira/board/Usage"
import { Route } from "effect/ui"
import { ChatId } from "@kira/board/HostedBots"
import type { MessageFound } from "@kira/board/Messages"
import { LAYOUTS_IN_ADDRESS, ViewLayout } from "@kira/board/IssueLayouts"
import { Schema } from "effect"
import { Zoom } from "./Timeline.ts"
import type { Issue } from "./Issue.ts"
import { issueKey } from "./Issue.ts"

/**
 * An issue list's filter as its address spells it: one optional string a field, which never fails
 * to decode, so no address is an error page. `chosenOf` (ListAddress.ts) reads what they say.
 */
export const ListSearch = {
	status: Schema.optional(Schema.String),
	priority: Schema.optional(Schema.String),
	assignee: Schema.optional(Schema.String),
	delegate: Schema.optional(Schema.String),
	project: Schema.optional(Schema.String),
	milestone: Schema.optional(Schema.String),
	cycle: Schema.optional(Schema.String),
	archived: Schema.optional(Schema.String),
	parent: Schema.optional(Schema.String),
	outside: Schema.optional(Schema.String),
	labels: Schema.optional(Schema.String),
	creator: Schema.optional(Schema.String),
	member: Schema.optional(Schema.String),
	due: Schema.optional(Schema.String),
	created: Schema.optional(Schema.String),
	updated: Schema.optional(Schema.String),
	title: Schema.optional(Schema.String),
	/** the fields turned round, "is not": their names */
	not: Schema.optional(Schema.String),
}
export type ListSearch = { readonly [K in keyof typeof ListSearch]?: string | undefined }

/**
 * The runs list's filter as its address holds it (`?state=failed,over_budget&started=7d`): plain
 * strings, which never fail; RunFilterBar.ts reads them.
 */
export const RunSearch = {
	automation: Schema.optional(Schema.String),
	state: Schema.optional(Schema.String),
	cause: Schema.optional(Schema.String),
	started: Schema.optional(Schema.String),
	tests: Schema.optional(Schema.String),
	/** "me": waiting for the reader's own yes */
	waiting: Schema.optional(Schema.String),
}
export type RunSearch = { readonly [K in keyof typeof RunSearch]?: string | undefined }

/** An issue list's layout as its address holds it: the list has none, the board says so. */
const LayoutInAddress = Schema.optional(Schema.Literals(LAYOUTS_IN_ADDRESS))

/** Which open pull requests the page of them shows. */
export const PullsShown = Schema.Literals(["open", "mine", "failing", "review"])
export type PullsShown = typeof PullsShown.Type

export const AppRoute = Route.union(
	{
		// `?view=board` is the board, and the filter rides along (`?status=todo`): a link and a
		// reload keep both
		Issues: Route.make("/", { search: { view: LayoutInAddress, ...ListSearch } }),
		MyIssues: Route.make("/my-issues", {
			search: {
				view: LayoutInAddress,
				tab: Schema.optional(Schema.Literals(MINE_TABS)),
				...ListSearch,
			},
		}),
		Inbox: Route.make("/inbox"),
		// a notice's record, or a held command, open beside the list
		InboxNotice: Route.make("/inbox/notice/:notice", {
			params: { notice: Schema.String },
		}),
		InboxApproval: Route.make("/inbox/approval/:approval", {
			params: { approval: Schema.String },
		}),
		Triage: Route.make("/triage"),
		Issue: Route.make("/issue/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
		IssueByKey: Route.make("/issue/:key", { params: { key: Schema.String } }),
		// links from when an issue was called a task, with and without the title after the key
		OldIssue: Route.make("/task/:key/:slug", {
			params: { key: Schema.String, slug: Schema.String },
		}),
		OldIssueByKey: Route.make("/task/:key", { params: { key: Schema.String } }),
		// `?view=timeline&zoom=quarter`: the projects over time; months when no zoom is said
		Projects: Route.make("/projects", {
			search: {
				view: Schema.optional(Schema.Literals(["timeline"])),
				zoom: Schema.optional(Zoom),
			},
		}),
		Project: Route.make("/project/:id", { params: { id: Schema.String } }),
		ProjectIssues: Route.make("/project/:id/issues", {
			params: { id: Schema.String },
			search: { view: LayoutInAddress, ...ListSearch },
		}),
		// a saved view of an issue list; `?layout=` is the layout chosen on its page, over the saved one
		View: Route.make("/view/:id", {
			params: { id: Schema.String },
			search: { layout: Schema.optional(ViewLayout) },
		}),
		// a project's updates, from when it had them: the address still opens the project
		OldProjectUpdates: Route.make("/project/:id/updates", { params: { id: Schema.String } }),
		ProjectDocs: Route.make("/project/:id/docs", { params: { id: Schema.String } }),
		Docs: Route.make("/docs"),
		Doc: Route.make("/doc/:id", { params: { id: Schema.String } }),
		// a row of a table, with its thread and history
		Row: Route.make("/row/:id", { params: { id: Schema.String } }),
		// a table's page, by its first view; `?view=` is another of them. `?layout=` draws whichever it
		// is as a board or a grid: the address a board had before layouts were kept with the view
		Table: Route.make("/table/:id", {
			params: { id: Schema.String },
			search: {
				view: Schema.optional(Schema.String),
				layout: Schema.optional(Schema.Literals(["grid", "board"])),
			},
		}),
		// `?state=on` is the turned-on ones: the sidebar's On; `?state=archived`, the archived ones;
		// `?state=built_in`, the rules kira comes with; `?state=bots`, the ones bots made
		Automations: Route.make("/automations", {
			search: {
				state: Schema.optional(Schema.Literals(["on", "archived", "built_in", "bots"])),
			},
		}),
		AutomationRuns: Route.make("/automations/runs", { search: RunSearch }),
		// `?from=<recipe>`: a recipe picked before the page opened, ready to fill in; `?trigger=<json>`:
		// what starts it, as "Automate…" on a record says it (AutomateLink.ts)
		AutomationNew: Route.make("/automations/new", {
			search: { from: Schema.optional(Schema.String), trigger: Schema.optional(Schema.String) },
		}),
		/** A new automation, begun as a copy of this one's newest draft. */
		AutomationCopy: Route.make("/automations/copy/:id", { params: { id: Schema.String } }),
		// `?tab=` is the page's part: what it does (build, the default), its runs, its versions, or
		// its settings (each run's bot and budget, its secrets, who it belongs to)
		Automation: Route.make("/automation/:id", {
			params: { id: Schema.String },
			search: {
				tab: Schema.optional(Schema.Literals(["build", "runs", "versions", "settings"])),
			},
		}),
		/** One of its runs, by its number: what started it, its steps, and running it again. */
		AutomationRun: Route.make("/automation/:id/run/:number", {
			params: { id: Schema.String, number: Schema.String },
		}),
		/** What one of its runs changed that still stands, to undo it all. */
		AutomationRunChanges: Route.make("/automation/:id/run/:number/changes", {
			params: { id: Schema.String, number: Schema.String },
		}),
		/** One of its versions, read; `?with=2`: what is different in it from version 2. */
		AutomationVersion: Route.make("/automation/:id/version/:number", {
			params: { id: Schema.String, number: Schema.String },
			search: { with: Schema.optional(Schema.String), step: Schema.optional(Schema.String) },
		}),
		Designs: Route.make("/designs"),
		// page, layer: a page of the file, and a layer on it, picked as it opens
		Design: Route.make("/design/:id", {
			params: { id: Schema.String },
			search: { page: Schema.optional(Schema.String), layer: Schema.optional(Schema.String) },
		}),
		/** One frame of it in use, with nothing round it. */
		DesignPlay: Route.make("/design/:id/play/:frame", {
			params: { id: Schema.String, frame: Schema.String },
		}),
		Whiteboards: Route.make("/whiteboards"),
		// shape: the shapes on the board to pick, their ids joined by commas, all brought into view as it opens
		Whiteboard: Route.make("/whiteboard/:id", {
			params: { id: Schema.String },
			search: { shape: Schema.optional(Schema.String) },
		}),
		Code: Route.make("/code"),
		/** Code's start for a new project: a repository's address pasted in. */
		CodeNew: Route.make("/code/new"),
		/** A project of Code: its sessions and its settings. */
		CodeProject: Route.make("/code/p/:project", { params: { project: Schema.String } }),
		/** Code's start in a project. pull: the number of the pull request it starts from */
		CodeInProject: Route.make("/code/project/:project", {
			params: { project: Schema.String },
			search: { pull: Schema.optional(Schema.String) },
		}),
		/** Code's start, with a message's words to begin from. */
		CodeFromMessage: Route.make("/code/from/:message", { params: { message: Schema.String } }),
		/** Code's start, for an issue: the session works on it. Named by the issue's key. */
		CodeFromIssue: Route.make("/code/issue/:key", { params: { key: Schema.String } }),
		/** Code's start, carrying on a session that is over: named by that session's id. */
		CodeAfter: Route.make("/code/after/:id", { params: { id: Schema.String } }),
		Chat: Route.make("/chat"),
		/** The channel threads a person follows. Before Channel, whose id would take it. */
		Threads: Route.make("/chat/threads"),
		// thread: a message of the thread opened beside the channel, so a link can land in one
		Channel: Route.make("/chat/:id", {
			params: { id: Schema.String },
			search: { thread: Schema.optional(Schema.String) },
		}),
		CodeMachines: Route.make("/code/machines"),
		/** Every open pull request; show: only some of them. */
		CodePulls: Route.make("/code/pulls", { search: { show: Schema.optional(PullsShown) } }),
		/** One pull request on a project's repository. */
		CodePull: Route.make("/code/pull/:owner/:name/:number", {
			params: { owner: Schema.String, name: Schema.String, number: Schema.FiniteFromString },
		}),
		// show: the dashboards tab, so a reload, the breadcrumb or a link lands on it; the views are the rest
		Dashboards: Route.make("/dashboards", {
			search: { show: Schema.optional(Schema.Literals(["dashboards"])) },
		}),
		// what the models cost: over which period, split by what
		Usage: Route.make("/usage", {
			search: { period: Schema.optional(UsagePeriod), by: Schema.optional(UsageBy) },
		}),
		// the periods issues are planned in, and one of them
		Cycles: Route.make("/cycles"),
		Cycle: Route.make("/cycle/:id", { params: { id: Schema.String } }),
		Dashboard: Route.make("/dashboard/:id", { params: { id: Schema.String } }),
		// turn: the turn it opens at, by the id of the message that opened it
		CodeSession: Route.make("/code/:id", {
			params: { id: Schema.String },
			search: { turn: Schema.optional(Schema.String) },
		}),
		/** What a session changed, over the whole page. */
		CodeChanges: Route.make("/code/:id/changes", { params: { id: Schema.String } }),
		Bots: Route.make("/bots"),
		BotsChanges: Route.make("/bots/changes/:by/:from", {
			params: { by: Schema.String, from: Schema.FiniteFromString },
		}),
		BotsImport: Route.make("/bots/import/:id", { params: { id: Schema.String } }),
		// the outside servers a person gave their bots, and the tools on each
		BotsConnections: Route.make("/bots/connections"),
		// how jobs are done, written once for any bot
		BotsSkills: Route.make("/bots/skills"),
		BotsSharedNotes: Route.make("/bots/shared-notes"),
		/** everything all of a person's bots did, newest first */
		BotsActivity: Route.make("/bots/activity"),
		/** every file their bots saved for them */
		BotsLibrary: Route.make("/bots/library"),
		// the bots that live in kira: a person's own, one of them, and a chat with one
		BotsYours: Route.make("/bots/yours"),
		HostedBot: Route.make("/bots/yours/:id", {
			params: { id: Schema.String },
			search: { write: Schema.optional(Schema.Literal("1")) },
		}),
		/** Everything one of them did, newest first. */
		HostedBotActivity: Route.make("/bots/yours/:id/activity", { params: { id: Schema.String } }),
		/** How one is set up: who can chat with it, what it may do and use, what it costs. */
		HostedBotSettings: Route.make("/bots/yours/:id/settings", { params: { id: Schema.String } }),
		// an address no chat could have matches nothing, and reads as a page not found
		BotChat: Route.make("/bots/chats/:id", {
			params: { id: ChatId },
			search: {
				reply: Schema.optional(Schema.String),
				turn: Schema.optional(Schema.String),
				write: Schema.optional(Schema.Literal("1")),
			},
		}),
		BotGroup: Route.make("/bots/groups/:id", {
			params: { id: Schema.String },
			search: { turn: Schema.optional(Schema.String) },
		}),
		// Settings is a dialog over the home list; these give it an address to link to and reload
		Settings: Route.make("/settings"),
		SettingsSection: Route.make("/settings/:section", { params: { section: Schema.String } }),
		NotFound: Route.make("/*"),
	},
	// tables are listed with the docs: the address a person would guess goes there
	Route.redirect("/tables", () => ({ _tag: "Docs" })),
	// from when the open pull requests were a page of reviews
	Route.redirect("/code/reviews", (_, { show }) => ({
		_tag: "CodePulls",
		search: Schema.is(PullsShown)(show) ? { show } : {},
	})),
	// from when Code's projects were called workspaces
	Route.redirect("/code/w/:project", ({ project }) => ({
		_tag: "CodeProject",
		params: { project },
	})),
	// the errors and the deploys are no pages of Code's: their addresses open Code
	Route.redirect("/errors", () => ({ _tag: "Code" })),
	Route.redirect("/deploys", () => ({ _tag: "Code" })),
	Route.redirect("/error/:id", () => ({ _tag: "Code" })),
	// saved views of issues are listed as dashboards: the address a person would guess goes there
	// with the search its route declares, as every redirect to a route with one gives (KIR-1254)
	Route.redirect("/views", (_, { show }) => ({
		_tag: "Dashboards",
		search: show === "dashboards" ? { show } : {},
	})),
	// the list of issues is the first page: the address a person would guess goes to it
	Route.redirect("/issues", (_, search) => ({
		_tag: "Issues",
		search: Object.fromEntries(
			Object.entries(search).filter(([key, value]) =>
				key === "view"
					? LAYOUTS_IN_ADDRESS.some((layout) => layout === value)
					: Object.hasOwn(ListSearch, key) && typeof value === "string",
			),
		),
	})),
	// links from when bots were called agents: each goes to the same page under /bots
	Route.redirect("/agents", () => ({ _tag: "Bots" })),
	// pages gone from Bots: the rest have another home, or the conversation list is the way in
	Route.redirect("/bots/session/:bot/:day", () => ({ _tag: "Bots" })),
	Route.redirect("/agents/session/:bot/:day", () => ({ _tag: "Bots" })),
	Route.redirect("/bots/refused", () => ({ _tag: "Bots" })),
	Route.redirect("/agents/refused", () => ({ _tag: "Bots" })),
	Route.redirect("/agents/skills", () => ({ _tag: "BotsSkills" })),
	// the groups' own list is gone: a group is a conversation in the one list
	Route.redirect("/bots/groups", () => ({ _tag: "Bots" })),
	Route.redirect("/agents/groups", () => ({ _tag: "Bots" })),
	Route.redirect("/bots/connected", () => ({
		_tag: "SettingsSection",
		params: { section: "mcp" },
	})),
	Route.redirect("/agents/connected", () => ({
		_tag: "SettingsSection",
		params: { section: "mcp" },
	})),
	// the page of connected apps had another word: a "connector" is the program on a machine
	Route.redirect("/bots/connectors", () => ({ _tag: "BotsConnections" })),
	Route.redirect("/agents/connections", () => ({ _tag: "BotsConnections" })),
	Route.redirect("/agents/changes/:by/:from", ({ by, from }) => ({
		_tag: "BotsChanges",
		params: { by, from: Number(from) },
	})),
	Route.redirect("/agents/import/:id", ({ id }) => ({ _tag: "BotsImport", params: { id } })),
	// the inbox's lists are one now: the addresses its filters had go there, and what was open
	// beside them opens beside it as it did
	Route.redirect("/inbox/:filter", () => ({ _tag: "Inbox" })),
	Route.redirect("/inbox/:filter/:notice", ({ notice }) => ({
		_tag: "InboxNotice",
		params: { notice },
	})),
	Route.redirect("/inbox/:filter/approval/:approval", ({ approval }) => ({
		_tag: "InboxApproval",
		params: { approval },
	})),
)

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

/**
 * A git branch for an issue: its key, then its title, by the same rule as its address, in plain
 * a–z and digits only. An accent goes and its letter stays; any other letter or emoji is a break.
 */
export const issueBranchName = (prefix: string, issue: Pick<Issue, "number" | "title">) =>
	slugOf(
		`${issueKey(prefix, issue)} ${issue.title}`
			.normalize("NFKD")
			.replaceAll(/\p{M}+/gu, "")
			.replaceAll(/\P{ASCII}+/gu, " "),
	)

export { numberOfKey, prefixOfKey } from "./Issue.ts"

export const projectHref = (id: string) => AppRoute.Project.href({ params: { id } })

export const projectIssuesHref = (id: string) => AppRoute.ProjectIssues.href({ params: { id } })

export const projectDocsHref = (id: string) => AppRoute.ProjectDocs.href({ params: { id } })

/** A project's pages, as its tabs name them. */
export const ProjectTab = Schema.Literals(["overview", "issues", "docs"])
export type ProjectTab = typeof ProjectTab.Type

/** A tab as a browser keeps it: "updates" from when a project had them, which is its Overview now. */
export const KeptTab = Schema.Literals([...ProjectTab.literals, "updates"])
export type KeptTab = typeof KeptTab.Type

/** A project's page at one of its tabs. */
export const projectTabHref = (id: string, tab: KeptTab): string => {
	switch (tab) {
		case "overview":
		case "updates":
			return projectHref(id)
		case "issues":
			return projectIssuesHref(id)
		case "docs":
			return projectDocsHref(id)
	}
}

/** The project a route is a page of, and which of its tabs; null for any other page. */
export const projectTabOf = (
	route: typeof AppRoute.Type,
): { readonly project: string; readonly tab: ProjectTab } | null => {
	switch (route._tag) {
		case "Project":
		case "OldProjectUpdates":
			return { project: route.params.id, tab: "overview" }
		case "ProjectIssues":
			return { project: route.params.id, tab: "issues" }
		case "ProjectDocs":
			return { project: route.params.id, tab: "docs" }
		default:
			return null
	}
}

export const docsHref = () => AppRoute.Docs.href()

export const docHref = (id: string) => AppRoute.Doc.href({ params: { id } })
export const rowHref = (id: string) => AppRoute.Row.href({ params: { id } })
export const tableHref = (id: string) => AppRoute.Table.href({ params: { id } })

export const designsHref = () => AppRoute.Designs.href()

export const designHref = (
	id: string,
	at: { readonly page?: string; readonly layer?: string } = {},
) =>
	AppRoute.Design.href({
		params: { id },
		search: {
			...(at.page === undefined ? {} : { page: at.page }),
			...(at.layer === undefined ? {} : { layer: at.layer }),
		},
	})

/** One frame of a design played in a tab of its own. */
export const designPlayHref = (id: string, frame: string) =>
	AppRoute.DesignPlay.href({ params: { id, frame } })

export const whiteboardsHref = () => AppRoute.Whiteboards.href()

/** A whiteboard's address, naming the shapes to pick as it opens: none for the board itself. */
export const whiteboardHref = (id: string, shapes: ReadonlyArray<string> = []) =>
	AppRoute.Whiteboard.href({
		params: { id },
		search: shapes.length === 0 ? {} : { shape: shapes.join(",") },
	})

export const codeHref = () => AppRoute.Code.href()

export const chatHref = () => AppRoute.Chat.href()
export const threadsHref = () => AppRoute.Threads.href()
/** A message's anchor on its page, for a link that lands on it. */
export const messageAnchor = (id: string) => `message-${id}`
/** The message an address's #hash opens its page at; null for none, or for another place in it. */
export const messageAt = (hash: string): string | null => /^#message-(.+)$/u.exec(hash)?.[1] ?? null

/** The #hash that opens a page at a message, or nothing when there is none to open at. */
export const atMessage = (message: string | null) =>
	message === null ? "" : `#${messageAnchor(message)}`

/**
 * The address that lands on one message: in a channel, the channel with the message's thread
 * beside it and the message in view; anywhere else a message is read, the page it is on, at its
 * anchor (one already at another message is moved to this one).
 */
export const messageLinkPath = (
	homeType: string,
	home: string,
	message: string,
	/** the page now: its path, and its query */
	page: string,
): string =>
	homeType === "channel"
		? channelAtHref(home, message)
		: `${page.replace(/#.*$/u, "")}${atMessage(message)}`

export const channelHref = (id: string, thread?: string) =>
	AppRoute.Channel.href({ params: { id }, search: thread === undefined ? {} : { thread } })
/** A channel opened at a message: the thread it is in beside the channel, the message in view. */
export const channelAtHref = (id: string, message: string) =>
	`${channelHref(id, message)}#${messageAnchor(message)}`

export const codeMachinesHref = () => AppRoute.CodeMachines.href()
export const codePullsHref = () => AppRoute.CodePulls.href({ search: {} })
/** A pull request's own page, by its repository (owner/name) and its number. */
export const pullHref = (repo: string, number: number) => {
	const [owner = "", name = ""] = repo.split("/")
	return AppRoute.CodePull.href({ params: { owner, name, number } })
}
/** Code's start in a project, on a pull request of its repository. */
export const codePullHref = (project: string, pull: number) =>
	AppRoute.CodeInProject.href({ params: { project }, search: { pull: String(pull) } })
export const codeNewHref = () => AppRoute.CodeNew.href()
export const codeProjectHref = (project: string) =>
	AppRoute.CodeProject.href({ params: { project } })
export const dashboardsHref = (show?: "dashboards") =>
	AppRoute.Dashboards.href(show === undefined ? {} : { search: { show } })
/** What the models cost, split one way: a bot's spend and a project's link to theirs. */
export const usageHref = (by?: UsageBy) =>
	AppRoute.Usage.href(by === undefined ? {} : { search: { by } })
export const cyclesHref = () => AppRoute.Cycles.href()
export const cycleHref = (id: string) => AppRoute.Cycle.href({ params: { id } })
export const automationsHref = () => AppRoute.Automations.href()
/** The automations that are turned on, failing or not. */
export const automationsOnHref = () => AppRoute.Automations.href({ search: { state: "on" } })
/** The ones a bot made from its chat. */
export const automationsFromBotsHref = () =>
	AppRoute.Automations.href({ search: { state: "bots" } })

/** Which of the lists the automations address asks for: every automation, the on ones, the ones a
 * bot made from its chat, or the archived ones. One of these, never flags that agree. */
export const ListView = Schema.Union([
	Schema.TaggedStruct("Every", {}),
	Schema.TaggedStruct("On", {}),
	Schema.TaggedStruct("FromBots", {}),
	Schema.TaggedStruct("Archived", {}),
])
export type ListView = typeof ListView.Type

/** The list a `?state=` asks for: one it doesn't name is every automation. */
export const listViewOf = (state: string | undefined): ListView =>
	state === "on"
		? { _tag: "On" }
		: state === "bots"
			? { _tag: "FromBots" }
			: state === "archived"
				? { _tag: "Archived" }
				: { _tag: "Every" }

/** The rules kira comes with, each with its switch. */
export const builtInRulesHref = () => AppRoute.Automations.href({ search: { state: "built_in" } })
/** The archived automations: off, and kept with their versions and runs. */
export const automationsArchivedHref = () =>
	AppRoute.Automations.href({ search: { state: "archived" } })
/** One version of an automation, to read. */
export const automationVersionHref = (id: string, number: number, step?: string) =>
	AppRoute.AutomationVersion.href({
		params: { id, number: String(number) },
		...(step === undefined ? {} : { search: { step } }),
	})
/** The runs list, narrowed as asked: every run when nothing is. */
export const automationRunsHref = (search: RunSearch = {}) =>
	AppRoute.AutomationRuns.href({ search })
export const automationNewHref = () => AppRoute.AutomationNew.href()
/** A new automation begun from a recipe, by its id. */
export const automationFromHref = (recipe: string) =>
	AppRoute.AutomationNew.href({ search: { from: recipe } })
export const automationCopyHref = (id: string) => AppRoute.AutomationCopy.href({ params: { id } })
export const automationHref = (id: string) => AppRoute.Automation.href({ params: { id } })
/** One of its runs, by its number. */
export const automationRunHref = (id: string, number: number | string) =>
	AppRoute.AutomationRun.href({ params: { id, number: String(number) } })
/** What one of its runs changed that still stands, to undo it all. */
export const runChangesHref = (id: string, number: number | string) =>
	AppRoute.AutomationRunChanges.href({ params: { id, number: String(number) } })
/** One of the automation page's parts, by `?tab=`: without it the page is its build. */
export const automationTabHref = (id: string, tab: "runs" | "versions" | "settings") =>
	AppRoute.Automation.href({ params: { id }, search: { tab } })

/** A machine on the machines page: an address to link and to talk about. */
export const machineHref = (id: string) => `${codeMachinesHref()}#${id}`

export const codeSessionHref = (id: string, turn?: string | null) =>
	AppRoute.CodeSession.href({
		params: { id },
		search: turn === undefined || turn === null ? {} : { turn },
	})

export const codeChangesHref = (id: string) => AppRoute.CodeChanges.href({ params: { id } })

/** A record, as far as its page needs it: its type, id, an issue's number and title, a doc's kind. */
export interface Placed {
	readonly type: string
	readonly id: string
	readonly number: number | null
	readonly title: string
	readonly kind?: string
}

/**
 * A record's own page, by its type: an issue by its key, a project, a channel, a doc (a design's
 * or a whiteboard's own page by its kind), a table's row, a table, an automation, a coding
 * session, a cycle, an error. Undefined for a record with no page of its own: no link rather than a wrong one. The
 * one place a record's type says where it opens: `placeHref` prints it, a palette pushes it.
 */
export const placeRoute = (prefix: string, record: Placed) => {
	switch (record.type) {
		case "issue":
			return record.number === null
				? undefined
				: issueRoute(prefix, { number: record.number, title: record.title })
		case "project":
			return AppRoute.Project({ params: { id: record.id } })
		case "channel":
			return AppRoute.Channel({ params: { id: record.id }, search: {} })
		case "doc":
			return record.kind === "design"
				? AppRoute.Design({ params: { id: record.id }, search: {} })
				: record.kind === "whiteboard"
					? AppRoute.Whiteboard({ params: { id: record.id }, search: {} })
					: AppRoute.Doc({ params: { id: record.id } })
		case "row":
			return AppRoute.Row({ params: { id: record.id } })
		case "table":
			return AppRoute.Table({ params: { id: record.id } })
		case "automation":
			return AppRoute.Automation({ params: { id: record.id } })
		case "code_session":
			return AppRoute.CodeSession({ params: { id: record.id } })
		case "cycle":
			return AppRoute.Cycle({ params: { id: record.id } })
		case "dashboard":
			return AppRoute.Dashboard({ params: { id: record.id } })
		default:
			return undefined
	}
}

/** A record's own page, as `placeRoute` finds it. */
export type PlaceRoute = NonNullable<ReturnType<typeof placeRoute>>

/** The address of a record's own page, as `placeRoute` finds it; undefined for none. */
export const placeHref = (prefix: string, record: Placed): string | undefined => {
	const route = placeRoute(prefix, record)
	return route === undefined ? undefined : AppRoute.print(route)
}

/**
 * Where a found message opens, at the message: on its issue, doc, row or project, or in its channel
 * with its thread beside it.
 */
export const messageHref = (
	prefix: string,
	message: Pick<MessageFound, "id" | "homeType" | "home" | "homeNumber" | "homeTitle">,
): string =>
	message.homeType === "channel" && message.homeNumber === null
		? channelAtHref(message.home, message.id)
		: `${
				placeHref(prefix, {
					type: message.homeNumber === null ? message.homeType : "issue",
					id: message.home,
					number: message.homeNumber,
					title: message.homeTitle,
				}) ?? projectHref(message.home)
			}${atMessage(message.id)}`

export const codeFromMessageHref = (message: string) =>
	AppRoute.CodeFromMessage.href({ params: { message } })

/** Code's start, for the issue with this key. */
export const codeFromIssueHref = (key: string) => AppRoute.CodeFromIssue.href({ params: { key } })

/** Code's start, carrying on the session with this id. */
export const codeAfterHref = (id: string) => AppRoute.CodeAfter.href({ params: { id } })

/** The inbox itself. */
export const inboxHref = () => AppRoute.print(AppRoute.Inbox())

/** What is open beside the inbox's list: nothing, a notice's record, or a held command to answer. */
export const InboxOpen = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Notice", { id: Schema.String }),
	Schema.TaggedStruct("Approval", { id: Schema.String }),
])
export type InboxOpen = typeof InboxOpen.Type

/** A held command open beside the inbox, which keeps showing the same rows. */
export const approvalHref = (approval: string) =>
	AppRoute.InboxApproval.href({ params: { approval } })

/** A notice open beside the inbox, which keeps showing the same rows. */
export const noticeHref = (notice: string) => AppRoute.InboxNotice.href({ params: { notice } })

/** Everything one person or bot changed since a moment, that still stands. */
/** What an import brought in that still stands, to undo it all. */
export const importChangesHref = (id: string) => AppRoute.BotsImport.href({ params: { id } })

export const changesSinceHref = (by: string, from: number) =>
	AppRoute.BotsChanges.href({ params: { by, from } })

/** The caller's own bots that live in kira. */
export const botsYoursHref = () => AppRoute.BotsYours.href()

/** One of the caller's bots: its chats, and what it was told. */
export const hostedBotHref = (id: string) => AppRoute.HostedBot.href({ params: { id } })

/** Its earlier conversations, by the id of their list on its page. */
export const botEarlierHref = (id: string) => `${hostedBotHref(id)}#earlier`

/** One group of bots. */
/** A turn id is local to one bot's conversation. */
export const groupTurn = (chat: string, turn: string) => `${chat}-${turn}`
export const botGroupHref = (id: string, turn?: string) =>
	AppRoute.BotGroup.href({ params: { id }, search: turn === undefined ? {} : { turn } })

/** Everything one of the caller's bots did, newest first. */
export const botActivityHref = (id: string) => AppRoute.HostedBotActivity.href({ params: { id } })

/** The places in a bot's settings that are linked to, by their ids there. The inbox links to two (Notices.ts). */
export type BotSetting = "runs-on" | "may-do" | "may-use" | "costs" | "chat-app"

/** How a bot is set up, at one place in it when given. */
export const botSettingsHref = (id: string, at?: BotSetting) =>
	`${AppRoute.HostedBotSettings.href({ params: { id } })}${at === undefined ? "" : `#${at}`}`

/** A chat with a bot. */
export const botChatHref = (id: string, reply?: number) =>
	AppRoute.BotChat.href({
		params: { id },
		search: reply === undefined ? {} : { reply: String(reply) },
	})

/** Where a doc, a design or a whiteboard opens, by its kind. */
export const fileHref = (kind: "doc" | "design" | "whiteboard", id: string): string => {
	switch (kind) {
		case "doc":
			return docHref(id)
		case "whiteboard":
			return whiteboardHref(id)
		case "design":
			return designHref(id)
	}
}
