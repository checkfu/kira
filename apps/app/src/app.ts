import { LIST_ROW } from "./Density.ts"
import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { createApp } from "./ui/uicontext/components/app/createApp.ts"
import { createAppTheme } from "./ui/uicontext/components/AppTheme.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { AppShell } from "./ui/uicontext/components/AppShell.ts"
import { LocaleProvider } from "./ui/uicontext/components/Locale.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NowProvider } from "./Now.ts"
import { staying } from "./PageStays.ts"
import { SavedViewPage } from "./SavedViewPage.ts"
import { SavedViewLinks } from "./SavedViews.ts"
import { KIRA_WORDS } from "./words.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { ChatSidebar } from "./ChatSidebar.ts"
import { newAutomationProps } from "./AutomateLink.ts"
import { AutomationsSidebar } from "./AutomationsSidebar.ts"
import { runsChosenOf, runsViewOf } from "./RunFilterBar.ts"
import { CodeSidebar } from "./CodeSidebar.ts"
import { BotsSidebar } from "./bots/Sidebar.ts"
import { KeysSheet } from "./KeysSheet.ts"
import { CodeKeys } from "./CodeKeys.ts"
import { BotKeys } from "./bots/BotKeys.ts"
import { BotsNeedYou } from "./bots/NeedYou.ts"
import { AutomationsOnRecord } from "./AutomationsOnRecord.ts"
import { RepeatDialog } from "./RepeatDialog.ts"
import { recordOfRoute } from "./AutomationsOnAsked.ts"
import { arriving, lazyPage } from "./LazyPage.ts"
import { LiveIssues } from "./LiveIssues.ts"
import { UpdatingNote } from "./UpdatingNote.ts"
import { NewIssueKey, shellTakesC } from "./NewIssueKey.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { chosenOf } from "./ListAddress.ts"
import { ProjectsPage } from "./ProjectsPage.ts"
import { WhiteboardSaver } from "./whiteboard/Saver.ts"
import { DocsSidebar } from "./DocsSidebar.ts"
import { Search } from "./Search.ts"
import { sidebar, sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { Settings, settingsTitle } from "./Settings.ts"
import { ForMembers } from "./Welcome.ts"
import { UndoKey, undoInside, workspaceUndoOn } from "./UndoKey.ts"
import { UndoDocToast } from "./doc/Moving.ts"
import { TriageCount } from "./TriageCount.ts"
import { InboxDot } from "./InboxCount.ts"
import { SessionsMark } from "./SessionsMark.ts"
import { InboxSidebar } from "./InboxSidebar.ts"
import { StarredLinks } from "./Stars.ts"
import { AppRoute, numberOfKey, projectTabOf } from "./routes.ts"
import { RailMore } from "./RailMore.ts"
import { ON_THE_BAR, SECTIONS } from "./Sections.ts"
import type { Section } from "./Sections.ts"
import type { InboxList, InboxOpen } from "./routes.ts"

// Every page but the issue lists, which a person lands on, is in a file of its own, fetched when one is
// first opened
const DesignPage = lazyPage("DesignPage", () =>
	// with what saves and copies its layers, so a design open since before a deploy can still do both
	Promise.all([import("./design/DesignPage.ts"), import("./kira/DesignExportMade.ts")]).then(
		([module]) => module.DesignPage,
	),
)
const WhiteboardPage = lazyPage("WhiteboardPage", () =>
	import("./whiteboard/WhiteboardPage.ts").then((module) => module.WhiteboardPage),
)
const CodeSessionPage = lazyPage("CodeSessionPage", () =>
	import("./CodeSessionPage.ts").then((module) => module.CodeSessionPage),
)
const TablePage = lazyPage("TablePage", () =>
	import("./TablePage.ts").then((module) => module.TablePage),
)
const DashboardPage = lazyPage("DashboardPage", () =>
	import("./DashboardPage.ts").then((module) => module.DashboardPage),
)
const AutomationsPage = lazyPage("AutomationsPage", () =>
	import("./AutomationsPage.ts").then((module) => module.AutomationsPage),
)
const AutomationPage = lazyPage("AutomationPage", () =>
	import("./AutomationPage.ts").then((module) => module.AutomationPage),
)
const AutomationRunPage = lazyPage("AutomationRunPage", () =>
	import("./AutomationRunPage.ts").then((module) => module.AutomationRunPage),
)
const AutomationVersionPage = lazyPage("AutomationVersionPage", () =>
	import("./AutomationVersionPage.ts").then((module) => module.AutomationVersionPage),
)
const AutomationRunsPage = lazyPage("AutomationRunsPage", () =>
	import("./AutomationRunsPage.ts").then((module) => module.AutomationRunsPage),
)
const AutomationNewPage = lazyPage("AutomationNewPage", () =>
	import("./AutomationNewPage.ts").then((module) => module.AutomationNewPage),
)
const AutomationCopyPage = lazyPage("AutomationCopyPage", () =>
	import("./AutomationCopyPage.ts").then((module) => module.AutomationCopyPage),
)

const RowPage = lazyPage("RowPage", () => import("./RowPage.ts").then((module) => module.RowPage))
const CodeAfter = lazyPage("CodeAfter", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeAfter),
)
const CodeFromIssue = lazyPage("CodeFromIssue", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeFromIssue),
)
const CodeFromMessage = lazyPage("CodeFromMessage", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeFromMessage),
)
const CodeHome = lazyPage("CodeHome", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeHome),
)
const ThreadsPage = lazyPage("ThreadsPage", () =>
	import("./ThreadsPage.ts").then((module) => module.ThreadsPage),
)
const BuiltInRulesPage = lazyPage("BuiltInRulesPage", () =>
	import("./BuiltInRulesPage.ts").then((module) => module.BuiltInRulesPage),
)
const ChatPage = lazyPage("ChatPage", () =>
	import("./ChatPage.ts").then((module) => module.ChatPage),
)
const CodeMachinesPage = lazyPage("CodeMachinesPage", () =>
	import("./CodeMachinesPage.ts").then((module) => module.CodeMachinesPage),
)
const CodeChangesPage = lazyPage("CodeChangesPage", () =>
	import("./CodeChangesPage.ts").then((module) => module.CodeChangesPage),
)
const CodeReviewsPage = lazyPage("CodeReviewsPage", () =>
	import("./CodeReviewsPage.ts").then((module) => module.CodeReviewsPage),
)
const ErrorPage = lazyPage("ErrorPage", () =>
	import("./ErrorPage.ts").then((module) => module.ErrorPage),
)
const ErrorsPage = lazyPage("ErrorsPage", () =>
	import("./ErrorsPage.ts").then((module) => module.ErrorsPage),
)
const DeploysPage = lazyPage("DeploysPage", () =>
	import("./DeploysPage.ts").then((module) => module.DeploysPage),
)
const DashboardsPage = lazyPage("DashboardsPage", () =>
	import("./DashboardsPage.ts").then((module) => module.DashboardsPage),
)
const ProjectPage = lazyPage("ProjectPage", () =>
	import("./ProjectPage.ts").then((module) => module.ProjectPage),
)
const DocPage = lazyPage("DocPage", () => import("./DocPage.ts").then((module) => module.DocPage))
const DocsPage = lazyPage("DocsPage", () =>
	import("./DocsPage.ts").then((module) => module.DocsPage),
)
const BotHome = lazyPage("BotHome", () => import("./bots/Bot.ts").then((module) => module.BotHome))
const BotChatPage = lazyPage("BotChatPage", () =>
	import("./bots/ChatPage.ts").then((module) => module.BotChatPage),
)
const Yours = lazyPage("Yours", () => import("./bots/Yours.ts").then((module) => module.Yours))
const BotsPage = lazyPage("BotsPage", () =>
	import("./BotsPage.ts").then((module) => module.BotsPage),
)
const InboxPage = lazyPage("InboxPage", () =>
	import("./InboxPage.ts").then((module) => module.InboxPage),
)
const ProjectDocs = lazyPage("ProjectDocs", () =>
	import("./ProjectDocs.ts").then((module) => module.ProjectDocs),
)

const IssuePage = lazyPage("IssuePage", () =>
	import("./IssuePage.ts").then((module) => module.IssuePage),
)

const BotActivity = lazyPage("BotActivity", () =>
	import("./bots/Activity.ts").then((module) => module.BotActivity),
)
const BotGroups = lazyPage("BotGroups", () =>
	import("./bots/Groups.ts").then((module) => module.BotGroups),
)
const BotGroupPage = lazyPage("BotGroupPage", () =>
	import("./bots/Groups.ts").then((module) => module.BotGroupPage),
)

/** The shell is narrow, below AppShell's NARROW (640px): a drawer and a bottom bar, as its own regions are. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

const styles = stylex.create({
	// a box that draws as if it were not there: its children lay out in its parent
	through: { display: "contents" },
	// a column at the start; a bar along the bottom when the shell is narrow, as the shell's rail region is
	rail: {
		display: "flex",
		flexGrow: 1,
		flexDirection: { default: "column", [NARROW_SHELL]: "row" },
		alignItems: "center",
		justifyContent: { default: "flex-start", [NARROW_SHELL]: "space-around" },
		// along the bottom of a phone every section and the account share its width; past that it
		// scrolls rather than pushing the last of them off the screen
		gap: { default: 6, [NARROW_SHELL]: 0 },
		minInlineSize: 0,
		overflowX: { default: null, [NARROW_SHELL]: "auto" },
		scrollbarWidth: "none",
		paddingBlock: { default: "14px 12px", [NARROW_SHELL]: 6 },
		borderInlineEndWidth: { default: 1, [NARROW_SHELL]: 0 },
		borderBlockStartWidth: { default: 0, [NARROW_SHELL]: 1 },
		borderStyle: "solid",
		borderColor: color.line,
	},
	railButton: {
		display: "grid",
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
		// the inbox's dot sits on its corner
		position: "relative",
		flexShrink: 0,
		// drawn 32px; a finger gets 44px around its middle (on the phone's bottom bar)
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	railCurrent: { backgroundColor: color.hover, color: color.fg },
	// on a phone's bottom bar, a section More lists instead
	offTheBar: { display: { default: "grid", [NARROW_SHELL]: "none" } },
	// what follows sits at the rail's foot: Search, Settings and the account
	railGap: { flexGrow: 1, display: { default: "block", [NARROW_SHELL]: "none" } },
	// the shell's main region is the page's card already: this only fills it
	main: { minWidth: 0, minHeight: 0, height: "100%", overflow: "hidden" },
})

const homeIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "16",
			height: "16",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(
			h.path.attr("d", "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"),
		)

/** The pages where the issues' keys work: their lists, an issue, the projects. */
const ISSUE_PAGES: ReadonlySet<string> = new Set([
	"Issues",
	"View",
	"MyIssues",
	"Triage",
	"Issue",
	"IssueByKey",
	"OldIssue",
	"OldIssueByKey",
	"Projects",
	"Project",
	"OldProjectUpdates",
	"ProjectIssues",
])

/** The issue whose page is open, by its number; none on any other page. */
const openIssueNumber = (route: typeof AppRoute.Type): number | null =>
	route._tag === "Issue" ||
	route._tag === "IssueByKey" ||
	route._tag === "OldIssue" ||
	route._tag === "OldIssueByKey"
		? (numberOfKey(route.params.key) ?? null)
		: null

/** Which keys ? lists on a page: an open canvas's, the issues', a doc's, or what works anywhere. */
const sheetOf = (tag: (typeof AppRoute.Type)["_tag"]) =>
	tag === "Doc"
		? "doc"
		: tag === "Whiteboard"
			? "whiteboard"
			: tag === "Design"
				? "design"
				: ISSUE_PAGES.has(tag)
					? "issues"
					: SECTION_OF[tag] === "inbox"
						? "inbox"
						: tag === "Table"
							? "table"
							: SECTION_OF[tag] === "code"
								? "code"
								: SECTION_OF[tag] === "bots"
									? "bots"
									: tag

/** The session whose page, or whose changes, is open. */
const sessionOpen = (route: typeof AppRoute.Type): string | null =>
	route._tag === "CodeSession" || route._tag === "CodeChanges" ? route.params.id : null

/** The bot whose page is open, or the conversation with one. */
const botOpen = (route: typeof AppRoute.Type) => ({
	bot: route._tag === "HostedBot" || route._tag === "HostedBotActivity" ? route.params.id : null,
	chat: route._tag === "BotChat" ? route.params.id : null,
})

/** The open section's own acts, as Search offers them: Code's and Bots'. */
const actsHere = (route: typeof AppRoute.Type) => {
	switch (SECTION_OF[route._tag]) {
		case "code":
			return { section: "Code", open: sessionOpen(route) !== null } as const
		case "bots": {
			const { bot, chat } = botOpen(route)
			return { section: "Bots", open: bot !== null || chat !== null } as const
		}
		default:
			return null
	}
}

/** The section every page is in. A new route is given one here, or this doesn't compile. */
const SECTION_OF: Record<(typeof AppRoute.Type)["_tag"], Section> = {
	Issues: "home",
	View: "home",
	MyIssues: "home",
	Triage: "home",
	Issue: "home",
	IssueByKey: "home",
	OldIssue: "home",
	OldIssueByKey: "home",
	Projects: "home",
	Project: "home",
	ProjectIssues: "home",
	OldProjectUpdates: "home",
	ProjectDocs: "home",
	NotFound: "home",
	Settings: "home",
	SettingsSection: "home",
	Inbox: "inbox",
	InboxFilter: "inbox",
	InboxNotice: "inbox",
	InboxApproval: "inbox",
	Docs: "docs",
	Doc: "docs",
	Table: "docs",
	Row: "docs",
	Designs: "designs",
	Design: "designs",
	Whiteboards: "whiteboards",
	Whiteboard: "whiteboards",
	Chat: "chat",
	Threads: "chat",
	Channel: "chat",
	Code: "code",
	CodeInProject: "code",
	CodeFromMessage: "code",
	CodeFromIssue: "code",
	CodeAfter: "code",
	CodeSession: "code",
	CodeChanges: "code",
	CodeMachines: "code",
	CodeReviews: "code",
	Errors: "code",
	Deploys: "code",
	Dashboards: "home",
	Automations: "automations",
	AutomationRuns: "automations",
	AutomationNew: "automations",
	AutomationCopy: "automations",
	Automation: "automations",
	AutomationRun: "automations",
	AutomationVersion: "automations",
	Dashboard: "home",
	Error: "code",
	Bots: "bots",
	BotSession: "bots",
	BotsRefused: "bots",
	BotsChanges: "bots",
	BotsConnected: "bots",
	BotsConnections: "bots",
	BotsImport: "bots",
	BotsRun: "bots",
	BotsYours: "bots",
	HostedBot: "bots",
	HostedBotActivity: "bots",
	BotChat: "bots",
	BotsGroups: "bots",
	BotGroup: "bots",
}

const issuePage = <M>(h: Parameters<typeof IssuePage>[0] & Html.H<M>, key: string) =>
	IssuePage(h, {
		fallback: arriving(h),
		key: `issue:${key}`,
		props: { number: numberOfKey(key) ?? null },
	})

export const app = createApp({
	name: "Kira",
	routes: AppRoute,
	title: (title) => `${title} · Kira`,
	theme: createAppTheme({
		accent: "light-dark(#2563eb, #4f8ff7)",
		accentFg: "#ffffff",
		color: { line: "light-dark(#ececef, #1c1c1f)" },
		// lists are dense: a row is as tall as a control and a half, not a touch target, on a pointer
		density: { listRow: `${LIST_ROW}px` },
		// one scale for the app: a name is 13px, everything beside it 12px
		font: { sm: "12px", base: "13px", lg: "15px", xl: "18px" },
	}),
	page: (h, { route }) => {
		switch (route._tag) {
			case "Issues":
				return IssuesPage(h, {
					key: "issues",
					props: {
						project: null,
						list: "all",
						layout: route.search.view ?? "list",
						chosen: chosenOf(route.search),
					},
				})
			case "View":
				return SavedViewPage(h, {
					key: `view:${route.params.id}`,
					props: { id: route.params.id, layout: route.search.layout ?? null },
				})
			case "MyIssues":
				return IssuesPage(h, {
					key: "my-issues",
					props: {
						project: null,
						list: "mine",
						mine: route.search.tab ?? "assigned",
						layout: route.search.view ?? "list",
						chosen: chosenOf(route.search),
					},
				})
			case "Inbox":
				return InboxPage(h, {
					fallback: arriving(h),
					key: "inbox",
					// the shell is the one place that knows the browser's address
					props: { shows: "all", open: { _tag: "None" }, site: location.origin },
				})
			case "InboxFilter":
				return InboxPage(h, {
					fallback: arriving(h),
					key: "inbox",
					props: { shows: route.params.filter, open: { _tag: "None" }, site: location.origin },
				})
			case "InboxNotice":
				return InboxPage(h, {
					fallback: arriving(h),
					key: "inbox",
					props: {
						shows: route.params.filter,
						open: { _tag: "Notice", id: route.params.notice },
						site: location.origin,
					},
				})
			case "InboxApproval":
				return InboxPage(h, {
					fallback: arriving(h),
					key: "inbox",
					props: {
						shows: route.params.filter,
						open: { _tag: "Approval", id: route.params.approval },
						site: location.origin,
					},
				})
			case "Triage":
				return IssuesPage(h, {
					key: "triage",
					props: { project: null, list: "triage", layout: "list" },
				})
			case "Projects":
				return ProjectsPage(h, { key: "projects" })
			case "Project":
			case "OldProjectUpdates":
				return ProjectPage(h, {
					fallback: arriving(h),
					key: `project:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "ProjectDocs":
				return ProjectDocs(h, {
					fallback: arriving(h),
					key: `project-docs:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "ProjectIssues":
				return IssuesPage(h, {
					key: `project-issues:${route.params.id}`,
					props: {
						project: route.params.id,
						list: "all",
						layout: route.search.view ?? "list",
						chosen: chosenOf(route.search),
					},
				})
			case "Issue":
			case "IssueByKey":
			case "OldIssue":
			case "OldIssueByKey":
				return issuePage(h, route.params.key)
			case "Docs":
				return DocsPage(h, { fallback: arriving(h), key: "docs", props: { kind: "doc" } })
			case "Designs":
				return DocsPage(h, { fallback: arriving(h), key: "designs", props: { kind: "design" } })
			case "Design":
				return DesignPage(h, {
					fallback: arriving(h),
					key: `design:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "Whiteboards":
				return DocsPage(h, {
					fallback: arriving(h),
					key: "whiteboards",
					props: { kind: "whiteboard" },
				})
			case "Whiteboard":
				return WhiteboardPage(h, {
					fallback: arriving(h),
					key: `whiteboard:${route.params.id}`,
					props: { id: route.params.id, shape: route.search.shape ?? null },
				})
			case "Row":
				return RowPage(h, {
					fallback: arriving(h),
					key: `row:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "Table":
				return TablePage(h, {
					fallback: arriving(h),
					key: `table:${route.params.id}`,
					props: {
						id: route.params.id,
						layout: route.search.layout ?? null,
						...(route.search.view === undefined ? {} : { view: route.search.view }),
					},
				})
			case "Doc":
				return DocPage(h, {
					fallback: arriving(h),
					key: `doc:${route.params.id}`,
					// the shell is the one place that knows the browser's address
					props: { id: route.params.id, site: location.origin },
				})
			case "Code":
				return CodeHome(h, {
					fallback: arriving(h),
					key: "code",
					props: { project: null, from: null },
				})
			case "CodeFromMessage":
				return CodeFromMessage(h, {
					fallback: arriving(h),
					key: `code:from:${route.params.message}`,
					props: { message: route.params.message },
				})
			case "CodeFromIssue":
				return CodeFromIssue(h, {
					fallback: arriving(h),
					key: `code:issue:${route.params.key}`,
					props: { key: route.params.key },
				})
			case "CodeAfter":
				return CodeAfter(h, {
					fallback: arriving(h),
					key: `code:after:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "CodeInProject":
				return CodeHome(h, {
					fallback: arriving(h),
					key: `code:${route.params.project}`,
					props: { project: route.params.project, from: null },
				})
			case "Chat":
				return ChatPage(h, { fallback: arriving(h), key: "chat", props: { id: null } })
			case "Threads":
				return ThreadsPage(h, { fallback: arriving(h), key: "threads", props: {} })
			case "Channel":
				return ChatPage(h, {
					fallback: arriving(h),
					key: `chat:${route.params.id}`,
					props: { id: route.params.id, thread: route.search.thread ?? null },
				})
			case "Automations":
				if (route.search.state === "built_in") {
					return BuiltInRulesPage(h, { fallback: arriving(h), key: "built-in-rules", props: {} })
				}
				return AutomationsPage(h, {
					fallback: arriving(h),
					key: route.search.state === "archived" ? "automations-archived" : "automations",
					props: {
						on: route.search.state === "on",
						archived: route.search.state === "archived",
					},
				})
			case "AutomationRuns":
				return AutomationRunsPage(h, {
					fallback: arriving(h),
					key: "automation-runs",
					props: { chosen: runsChosenOf(route.search) },
				})
			case "AutomationNew":
				return AutomationNewPage(h, {
					fallback: arriving(h),
					key: "automation-new",
					props: newAutomationProps(route.search),
				})
			case "AutomationCopy":
				return AutomationCopyPage(h, {
					fallback: arriving(h),
					key: `automation-copy:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "Automation":
				return AutomationPage(h, {
					fallback: arriving(h),
					key: `automation:${route.params.id}`,
					props: {
						id: route.params.id,
						drafting: route.search.drafting ?? null,
					},
				})
			case "AutomationRun":
				return AutomationRunPage(h, {
					fallback: arriving(h),
					key: `automation-run:${route.params.id}:${route.params.number}`,
					props: { id: route.params.id, number: route.params.number },
				})
			case "AutomationVersion":
				return AutomationVersionPage(h, {
					fallback: arriving(h),
					key: `automation-version:${route.params.id}:${route.params.number}`,
					props: {
						id: route.params.id,
						number: route.params.number,
						other: route.search.with ?? null,
					},
				})
			case "Dashboards":
				return DashboardsPage(h, { fallback: arriving(h), key: "dashboards", props: {} })
			case "Dashboard":
				return DashboardPage(h, {
					fallback: arriving(h),
					key: `dashboard:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "Deploys":
				return DeploysPage(h, { fallback: arriving(h), key: "deploys", props: {} })
			case "Errors":
				return ErrorsPage(h, { fallback: arriving(h), key: "errors", props: {} })
			case "Error":
				return ErrorPage(h, {
					fallback: arriving(h),
					key: `error:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "CodeMachines":
				return CodeMachinesPage(h, { fallback: arriving(h), key: "code-machines", props: {} })
			case "CodeReviews":
				return CodeReviewsPage(h, { fallback: arriving(h), key: "code-reviews", props: {} })
			case "CodeChanges":
				return CodeChangesPage(h, {
					fallback: arriving(h),
					key: `code-changes:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "CodeSession":
				return CodeSessionPage(h, {
					fallback: arriving(h),
					key: `code:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "Bots":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: { shows: { _tag: "Sessions" } },
				})
			case "BotSession":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: {
						shows: { _tag: "Session", bot: route.params.bot, day: route.params.day },
					},
				})
			case "BotsYours":
				return Yours(h, { fallback: arriving(h), key: "bots-yours" })
			case "HostedBot":
				return BotHome(h, {
					fallback: arriving(h),
					key: `hosted-bot:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "BotsGroups":
				return BotGroups(h, { fallback: arriving(h), key: "bots-groups" })
			case "BotGroup":
				return BotGroupPage(h, {
					fallback: arriving(h),
					key: `bot-group:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "HostedBotActivity":
				return BotActivity(h, {
					fallback: arriving(h),
					key: `bot-activity:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "BotChat":
				return BotChatPage(h, {
					fallback: arriving(h),
					key: `bot-chat:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "BotsRefused":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: { shows: { _tag: "Refused" } },
				})
			case "BotsChanges":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: {
						shows: { _tag: "Changes", by: route.params.by, from: route.params.from },
					},
				})
			case "BotsConnected":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: { shows: { _tag: "Connected" } },
				})
			case "BotsConnections":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: { shows: { _tag: "Connections" } },
				})
			case "BotsImport":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: { shows: { _tag: "Import", id: route.params.id } },
				})
			case "BotsRun":
				return BotsPage(h, {
					fallback: arriving(h),
					key: "bots",
					props: { shows: { _tag: "Run", id: route.params.id } },
				})
			// Settings opens over the home list
			case "Settings":
			case "SettingsSection":
				return IssuesPage(h, {
					key: "issues",
					props: {
						project: null,
						list: "all",
						layout: "list",
						// the tab is named for Settings, not for the list behind it
						over: settingsTitle(route._tag === "SettingsSection" ? route.params.section : null),
					},
				})
			case "NotFound":
				return NoSuchPage(h, { key: "no-such-page", props: {} })
		}
	},
	shell: (h, { page, route }) => {
		const section = SECTION_OF[route._tag]
		const label = SECTIONS.find(({ id }) => id === section)?.label ?? "Home"
		const open: InboxOpen =
			route._tag === "InboxNotice"
				? { _tag: "Notice", id: route.params.notice }
				: route._tag === "InboxApproval"
					? { _tag: "Approval", id: route.params.approval }
					: { _tag: "None" }
		const shows: InboxList =
			route._tag === "InboxFilter" || route._tag === "InboxNotice" || route._tag === "InboxApproval"
				? route.params.filter
				: "all"
		/** The open section's sidebar: the shell's own for Home, Inbox and Bots, the section's for the rest. */
		const sidebarOf = () => {
			switch (section) {
				case "code":
					return [
						CodeSidebar(h, {
							key: "code-sidebar",
							props: {
								current:
									route._tag === "CodeSession" || route._tag === "CodeChanges"
										? route.params.id
										: null,
								home:
									route._tag === "Code" ||
									route._tag === "CodeInProject" ||
									route._tag === "CodeFromMessage" ||
									route._tag === "CodeFromIssue" ||
									route._tag === "CodeAfter",
								machines: route._tag === "CodeMachines",
								reviews: route._tag === "CodeReviews",
								errors: route._tag === "Errors" || route._tag === "Error",
								deploys: route._tag === "Deploys",
							},
						}),
					]
				case "docs":
					return [
						DocsSidebar(h, {
							key: "docs-sidebar",
							props: {
								kind: "doc",
								current: route._tag === "Doc" || route._tag === "Table" ? route.params.id : null,
							},
						}),
					]
				case "designs":
					return [
						DocsSidebar(h, {
							key: "designs-sidebar",
							props: {
								kind: "design",
								current: route._tag === "Design" ? route.params.id : null,
							},
						}),
					]
				case "whiteboards":
					return [
						DocsSidebar(h, {
							key: "whiteboards-sidebar",
							props: {
								kind: "whiteboard",
								current: route._tag === "Whiteboard" ? route.params.id : null,
							},
						}),
					]
				case "automations":
					return [
						AutomationsSidebar(h, {
							key: "automations-sidebar",
							props: {
								list: route._tag === "Automations" && route.search.state === undefined,
								on: route._tag === "Automations" && route.search.state === "on",
								archived: route._tag === "Automations" && route.search.state === "archived",
								builtIn: route._tag === "Automations" && route.search.state === "built_in",
								runs: route._tag === "AutomationRuns" ? runsViewOf(route.search) : null,
							},
						}),
					]
				case "chat":
					return [
						ChatSidebar(h, {
							key: "chat-sidebar",
							props: {
								current: route._tag === "Channel" ? route.params.id : null,
								onThreads: route._tag === "Threads",
							},
						}),
					]
				case "bots":
					return [
						BotsSidebar(h, {
							key: "bots-sidebar",
							props: {
								...botOpen(route),
								page:
									route._tag === "BotsYours"
										? "new"
										: route._tag === "Bots" || route._tag === "BotSession"
											? "changes"
											: route._tag === "BotsRefused"
												? "refused"
												: route._tag === "BotsConnected"
													? "connected"
													: route._tag === "BotsConnections"
														? "connections"
														: route._tag === "BotsGroups" || route._tag === "BotGroup"
															? "groups"
															: null,
							},
						}),
					]
				case "inbox":
					return [InboxSidebar(h, { key: "inbox-sidebar", props: { shows, open } })]
				case "home":
					return [
						sidebarHeading(h, label),
						// one entry: Assigned first; the whole list is its last pill, so it is lit on both pages
						sidebarLink(h, {
							href: AppRoute.print(AppRoute.MyIssues()),
							current: route._tag === "MyIssues" || route._tag === "Issues",
							icon: "issues",
							label: "Issues",
						}),
						sidebarLink(
							h,
							{
								href: AppRoute.print(AppRoute.Triage()),
								current: route._tag === "Triage",
								icon: "funnel",
								label: "Triage",
							},
							TriageCount(h, { key: "triage-count" }),
						),
						sidebarLink(h, {
							href: AppRoute.print(AppRoute.Projects()),
							current: route._tag === "Projects" || projectTabOf(route) !== null,
							icon: "cube",
							label: "Projects",
						}),
						sidebarLink(h, {
							href: AppRoute.print(AppRoute.Dashboards()),
							current: route._tag === "Dashboards" || route._tag === "Dashboard",
							icon: "chart",
							label: "Views",
						}),
						SavedViewLinks(h, {
							key: "saved-views",
							props: { current: route._tag === "View" ? route.params.id : null },
						}),
						StarredLinks(h, {
							key: "starred",
							props: { current: location.pathname, visiting: projectTabOf(route) },
						}),
					]
			}
		}
		return LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						// someone who has not joined meets the welcome alone: none of the frame is drawn
						ForMembers(h, {
							key: "for-members",
							slots: {
								content: AppShell(h, {
									key: "shell",
									props: {
										label,
										title: "Kira",
										storageKey: "kira",
										// the sidebar's heading lines up with the rail and the page title; ⌘B still hides it
										sidebarToggle: false,
										// a hidden sidebar's button leads the page's header, so the rail never moves
										showSidebarAt: "page",
										// a design or a whiteboard open: the canvas has the width, and the list steps
										// aside until its button or ⌘B brings it back
										...((route._tag === "Design" || route._tag === "Whiteboard") && {
											wide: route.params.id,
										}),
									},
									onEmit: {},
									slots: {
										// On a phone the rail is the bar along the bottom, where a notice also shows. The
										// mark tells the notices to rise above it (they look for it only at the bottom of
										// the screen, so the wide rail down the side moves nothing).
										rail: h.div.attrs({ "data-toast-avoid": "", ...sx(styles.rail) }).children(
											SECTIONS.map((to) =>
												h.a
													.key(to.id)
													.attrs({
														href: to.href,
														"aria-label": to.label,
														title: to.label,
														"aria-current": to.id === section ? "page" : undefined,
														...sx(
															styles.railButton,
															to.id === section && styles.railCurrent,
															!ON_THE_BAR.has(to.id) && styles.offTheBar,
														),
													})
													.children(
														to.icon === "home" ? homeIcon(h) : FrameIcon(h, to.icon, 16),
														// the inbox's dot sits on its button's corner
														to.id === "inbox" && InboxDot(h, { key: "inbox-dot" }),
														// and how many bots wait on the reader, on Bots'
														to.id === "bots" &&
															BotsNeedYou(h, {
																key: "bots-need-you",
																props: { open: route._tag === "BotChat" ? route.params.id : null },
															}),
													),
											),
											h.div.attrs({ "aria-hidden": "true", ...sx(styles.railGap) }),
											// on an issue's page, its commands come first
											Search(h, {
												key: "search",
												props: {
													issue: openIssueNumber(route),
													record: recordOfRoute(route),
													acts: actsHere(route),
												},
											}),
											// a record's automations, asked for from its menu or from Search
											AutomationsOnRecord(h, { key: "automations-on-record" }),
											// Repeat…, from an issue's menu or a new one's dialog
											RepeatDialog(h, { key: "repeat" }),
											// ? lists the keys the open page takes
											KeysSheet(h, { key: "keys", props: { page: sheetOf(route._tag) } }),
											// Code's keys and Bots', each on its own section's pages
											section === "code" &&
												CodeKeys(h, { key: "code-keys", props: { session: sessionOpen(route) } }),
											section === "bots" && BotKeys(h, { key: "bot-keys", props: botOpen(route) }),
											// a phone's bar: the sections it has no room for, Settings and the account
											RailMore(h, { key: "more", props: { current: section } }),
											LiveIssues(h, { key: "live-issues" }),
											// says so while a change waits out a server being updated
											UpdatingNote(h, { key: "updating-note" }),
											// C starts a new issue from any page; inside a project, in that project. The
											// whiteboard and design canvases keep their single keys.
											shellTakesC(route._tag) &&
												NewIssueKey(h, {
													key: "new-issue-key",
													props: {
														project:
															route._tag === "Project" || route._tag === "ProjectIssues"
																? route.params.id
																: null,
													},
												}),
											workspaceUndoOn(route._tag) &&
												UndoKey(h, { key: "undo-key", props: { inside: undoInside(route) } }),
											UndoDocToast(h, { key: "undo-doc-toast" }),
											Settings(h, {
												key: "settings",
												props: {
													at:
														route._tag === "Settings"
															? "appearance"
															: route._tag === "SettingsSection"
																? route.params.section
																: null,
												},
											}),
										),
										sidebar: h.div.attrs(sx(sidebar.frame)).children(sidebarOf()),
										main: h.div.attrs(sx(styles.main)).children(
											// the tab's title and icon say how their coding sessions stand, on every page
											SessionsMark(h, {
												key: "sessions-mark",
												// a whiteboard's steps are sent from here, so leaving its page loses none
												view: () =>
													WhiteboardSaver(h, {
														key: "whiteboard-saver",
														open: route._tag === "Whiteboard" ? route.params.id : null,
														style: styles.through,
														children: staying(h, page),
													}),
											}),
										),
									},
								}),
							},
						}),
				}),
		})
	},
})
