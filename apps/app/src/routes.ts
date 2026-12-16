import { Route } from "effect/ui"
import { ChatId } from "@kira/board/HostedBots"
import type { MessageFound } from "@kira/board/Messages"
import { LAYOUTS_IN_ADDRESS, ViewLayout } from "@kira/board/IssueLayouts"
import { Schema } from "effect"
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

/** The personal Issues page's pills, as its address holds them (`?tab=created`); Assigned is the page itself. */
export const MINE_TABS = ["assigned", "created", "subscribed", "activity"] as const
export type MineTab = (typeof MINE_TABS)[number]

/** An issue list's layout as its address holds it: the list has none, the board says so. */
const LayoutInAddress = Schema.optional(Schema.Literals(LAYOUTS_IN_ADDRESS))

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
		InboxFilter: Route.make("/inbox/:filter", {
			params: { filter: Schema.Literals(["mentions", "assigned", "bots", "approvals"]) },
		}),
		InboxNotice: Route.make("/inbox/:filter/:notice", {
			params: {
				filter: Schema.Literals(["all", "mentions", "assigned", "bots"]),
				notice: Schema.String,
			},
		}),
		// a held command open beside the inbox, or beside its Approvals alone
		InboxApproval: Route.make("/inbox/:filter/approval/:approval", {
			params: { filter: Schema.Literals(["all", "approvals"]), approval: Schema.String },
		}),
		Triage: Route.make("/triage"),
		Issue: Route.make("/issue/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
		IssueByKey: Route.make("/issue/:key", { params: { key: Schema.String } }),
		// links from when an issue was called a task, with and without the title after the key
		OldIssue: Route.make("/task/:key/:slug", {
			params: { key: Schema.String, slug: Schema.String },
		}),
		OldIssueByKey: Route.make("/task/:key", { params: { key: Schema.String } }),
		Projects: Route.make("/projects"),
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
		// `?state=built_in`, the rules Kira comes with
		Automations: Route.make("/automations", {
			search: { state: Schema.optional(Schema.Literals(["on", "archived", "built_in"])) },
		}),
		AutomationRuns: Route.make("/automations/runs", { search: RunSearch }),
		// `?from=<recipe>`: a recipe picked before the page opened, ready to fill in; `?trigger=<json>`:
		// what starts it, as "Automate…" on a record says it (AutomateLink.ts)
		AutomationNew: Route.make("/automations/new", {
			search: { from: Schema.optional(Schema.String), trigger: Schema.optional(Schema.String) },
		}),
		/** A new automation, begun as a copy of this one's newest draft. */
		AutomationCopy: Route.make("/automations/copy/:id", { params: { id: Schema.String } }),
		// `?drafting=<chat>`: just made by asking a bot to draft it, in that chat. The page says the
		// bot is at work until a version is saved, then drops it from the address
		Automation: Route.make("/automation/:id", {
			params: { id: Schema.String },
			search: { drafting: Schema.optional(Schema.String) },
		}),
		/** One of its runs, by its number: what started it, its steps, and running it again. */
		AutomationRun: Route.make("/automation/:id/run/:number", {
			params: { id: Schema.String, number: Schema.String },
		}),
		/** One of its versions, read; `?with=2`: what is different in it from version 2. */
		AutomationVersion: Route.make("/automation/:id/version/:number", {
			params: { id: Schema.String, number: Schema.String },
			search: { with: Schema.optional(Schema.String) },
		}),
		Designs: Route.make("/designs"),
		// page, layer: a page of the file, and a layer on it, picked as it opens
		Design: Route.make("/design/:id", {
			params: { id: Schema.String },
			search: { page: Schema.optional(Schema.String), layer: Schema.optional(Schema.String) },
		}),
		Whiteboards: Route.make("/whiteboards"),
		// shape: the shapes on the board to pick, their ids joined by commas; the first is brought into view as it opens
		Whiteboard: Route.make("/whiteboard/:id", {
			params: { id: Schema.String },
			search: { shape: Schema.optional(Schema.String) },
		}),
		Code: Route.make("/code"),
		CodeInProject: Route.make("/code/project/:project", { params: { project: Schema.String } }),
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
		/** The open pull requests waiting on a person. */
		CodeReviews: Route.make("/code/reviews"),
		// errors from the team's own Workers, and one kind of them
		Errors: Route.make("/errors"),
		Deploys: Route.make("/deploys"),
		Dashboards: Route.make("/dashboards"),
		Dashboard: Route.make("/dashboard/:id", { params: { id: Schema.String } }),
		Error: Route.make("/error/:id", { params: { id: Schema.String } }),
		CodeSession: Route.make("/code/:id", { params: { id: Schema.String } }),
		/** What a session changed, over the whole page. */
		CodeChanges: Route.make("/code/:id/changes", { params: { id: Schema.String } }),
		Bots: Route.make("/bots"),
		BotSession: Route.make("/bots/session/:bot/:day", {
			params: { bot: Schema.String, day: Schema.String },
		}),
		BotsChanges: Route.make("/bots/changes/:by/:from", {
			params: { by: Schema.String, from: Schema.FiniteFromString },
		}),
		BotsImport: Route.make("/bots/import/:id", { params: { id: Schema.String } }),
		/** What one run of an automation changed. */
		BotsRun: Route.make("/bots/run/:id", { params: { id: Schema.String } }),
		BotsRefused: Route.make("/bots/refused"),
		BotsConnected: Route.make("/bots/connected"),
		// the outside servers a person gave their bots, and the tools on each
		BotsConnections: Route.make("/bots/connections"),
		// the bots that live in Kira: a person's own, one of them, and a chat with one
		BotsYours: Route.make("/bots/yours"),
		HostedBot: Route.make("/bots/yours/:id", { params: { id: Schema.String } }),
		/** Everything one of them did, newest first. */
		HostedBotActivity: Route.make("/bots/yours/:id/activity", { params: { id: Schema.String } }),
		// an address no chat could have matches nothing, and reads as a page not found
		BotChat: Route.make("/bots/chats/:id", { params: { id: ChatId } }),
		// a person's groups of their own bots, and one of them
		BotsGroups: Route.make("/bots/groups"),
		// how jobs are done, written once for any bot
		BotsSkills: Route.make("/bots/skills"),
		BotGroup: Route.make("/bots/groups/:id", { params: { id: Schema.String } }),
		// Settings is a dialog over the home list; these give it an address to link to and reload
		Settings: Route.make("/settings"),
		SettingsSection: Route.make("/settings/:section", { params: { section: Schema.String } }),
		NotFound: Route.make("/*"),
	},
	// tables are listed with the docs: the address a person would guess goes there
	Route.redirect("/tables", () => ({ _tag: "Docs" })),
	// saved views of issues are listed as dashboards: the address a person would guess goes there
	Route.redirect("/views", () => ({ _tag: "Dashboards" })),
	// the list of issues is the first page: the address a person would guess goes to it
	Route.redirect("/issues", () => ({ _tag: "Issues", search: {} })),
	// links from when bots were called agents: each goes to the same page under /bots
	Route.redirect("/agents", () => ({ _tag: "Bots" })),
	Route.redirect("/agents/refused", () => ({ _tag: "BotsRefused" })),
	Route.redirect("/agents/connected", () => ({ _tag: "BotsConnected" })),
	Route.redirect("/agents/session/:bot/:day", ({ bot, day }) => ({
		_tag: "BotSession",
		params: { bot, day },
	})),
	Route.redirect("/agents/changes/:by/:from", ({ by, from }) => ({
		_tag: "BotsChanges",
		params: { by, from: Number(from) },
	})),
	Route.redirect("/agents/import/:id", ({ id }) => ({ _tag: "BotsImport", params: { id } })),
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

export { numberOfKey } from "./Issue.ts"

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
export const codeReviewsHref = () => AppRoute.CodeReviews.href()
export const errorsHref = () => AppRoute.Errors.href()
export const deploysHref = () => AppRoute.Deploys.href()
export const dashboardsHref = () => AppRoute.Dashboards.href()
export const automationsHref = () => AppRoute.Automations.href()
/** The automations that are turned on, failing or not. */
export const automationsOnHref = () => AppRoute.Automations.href({ search: { state: "on" } })
/** The rules Kira comes with, each with its switch. */
export const builtInRulesHref = () => AppRoute.Automations.href({ search: { state: "built_in" } })
/** The archived automations: off, and kept with their versions and runs. */
export const automationsArchivedHref = () =>
	AppRoute.Automations.href({ search: { state: "archived" } })
/** One version of an automation, to read. */
export const automationVersionHref = (id: string, number: number) =>
	AppRoute.AutomationVersion.href({ params: { id, number: String(number) } })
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
/** One just made by asking a bot to draft it, in chat `chat`: its page says the bot is at work. */
export const automationDraftingHref = (id: string, chat: string) =>
	AppRoute.Automation.href({ params: { id }, search: { drafting: chat } })
export const errorHref = (id: string) => AppRoute.Error.href({ params: { id } })

/** A machine on the machines page: an address to link and to talk about. */
export const machineHref = (id: string) => `${codeMachinesHref()}#${id}`

export const codeSessionHref = (id: string) => AppRoute.CodeSession.href({ params: { id } })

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
 * session, an error. Undefined for a record with no page of its own: no link rather than a wrong one. The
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
		case "error":
			return AppRoute.Error({ params: { id: record.id } })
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

export const codeFromIssueHref = (key: string) => AppRoute.CodeFromIssue.href({ params: { key } })

/** Code's start, carrying on the session with this id. */
export const codeAfterHref = (id: string) => AppRoute.CodeAfter.href({ params: { id } })

export const codeInProjectHref = (project: string) =>
	AppRoute.CodeInProject.href({ params: { project } })

/** Which rows the inbox shows: all of them, or one reason's. */
export type InboxShows = "all" | "mentions" | "assigned" | "bots"
/** The inbox's lists: those rows, or the held commands waiting for a person's yes. */
export type InboxList = InboxShows | "approvals"

/** The inbox showing these rows. */
export const inboxHref = (shows: InboxList) =>
	AppRoute.print(
		shows === "all" ? AppRoute.Inbox() : AppRoute.InboxFilter({ params: { filter: shows } }),
	)

/** What is open beside the inbox's list: nothing, a notice's record, or a held command to answer. */
export const InboxOpen = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Notice", { id: Schema.String }),
	Schema.TaggedStruct("Approval", { id: Schema.String }),
])
export type InboxOpen = typeof InboxOpen.Type

/** A held command open beside the inbox, which keeps showing the same rows. */
export const approvalHref = (shows: "all" | "approvals", approval: string) =>
	AppRoute.InboxApproval.href({ params: { filter: shows, approval } })

/** A notice open beside the inbox, which keeps showing the same rows. */
export const noticeHref = (shows: InboxShows, notice: string) =>
	AppRoute.InboxNotice.href({ params: { filter: shows, notice } })

/** Everything one person or bot changed since a moment, that still stands. */
/** What an import brought in that still stands, to undo it all. */
export const importChangesHref = (id: string) => AppRoute.BotsImport.href({ params: { id } })

/** What a run of an automation changed that still stands, to undo it all. */
export const runChangesHref = (run: string) => AppRoute.BotsRun.href({ params: { id: run } })

export const changesSinceHref = (by: string, from: number) =>
	AppRoute.BotsChanges.href({ params: { by, from } })

/** One bot's session: what it changed in a day. */
export const botSessionHref = (bot: string, day: string) =>
	AppRoute.BotSession.href({ params: { bot, day } })

/** The caller's own bots that live in Kira. */
export const botsYoursHref = () => AppRoute.BotsYours.href()

/** One of the caller's bots: its chats, and what it was told. */
export const hostedBotHref = (id: string) => AppRoute.HostedBot.href({ params: { id } })

/** The caller's groups of their own bots. */
export const botsGroupsHref = () => AppRoute.BotsGroups.href()

/** The workspace's skills. */
export const botsSkillsHref = () => AppRoute.print(AppRoute.BotsSkills())

/** One group of bots. */
export const botGroupHref = (id: string) => AppRoute.BotGroup.href({ params: { id } })

/** Everything one of the caller's bots did, newest first. */
export const botActivityHref = (id: string) => AppRoute.HostedBotActivity.href({ params: { id } })

/** A chat with a bot. */
export const botChatHref = (id: string) => AppRoute.BotChat.href({ params: { id } })
