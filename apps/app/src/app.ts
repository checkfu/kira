import { BotId } from "@kira/board/Bots"
import { LIST_ROW } from "./Density.ts"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import type { Html } from "effect/ui/html"
import { createApp } from "./ui/uicontext/components/app/createApp.ts"
import { createAppTheme } from "./ui/uicontext/components/AppTheme.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { AppShell } from "./ui/uicontext/components/AppShell.ts"
import { LocaleProvider } from "./ui/uicontext/components/Locale.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { LookingLine, LookingProvider } from "./Looking.ts"
import { WithOwnKeys } from "./OwnKeysHere.ts"
import { WithOwnTheme } from "./OwnThemeHere.ts"
import { NowProvider } from "./Now.ts"
import { MadeAddressProvider } from "./MadeAddress.ts"
import {
	AutomationCopyPage,
	AutomationNewPage,
	AutomationPage,
	AutomationRunPage,
	AutomationRunsPage,
	AutomationVersionPage,
	AutomationsPage,
	BotActivity,
	BotsFiles,
	BotChatPage,
	BotGroupPage,
	BotHome,
	BotSettings,
	BotsPage,
	BuiltInRulesPage,
	ChatPage,
	CodeAfter,
	CodeChangesPage,
	CodeFromIssue,
	CodeFromMessage,
	CodeNewPage,
	CodeProjectPage,
	CodeHome,
	CodeMachinesPage,
	CodePullsPage,
	PullPage,
	CodeSessionPage,
	DashboardPage,
	CyclesPage,
	UsagePage,
	CyclePage,
	DashboardsPage,
	DesignPage,
	DesignPlayPage,
	DocPage,
	DocsPage,
	InboxPage,
	IssuePage,
	ProjectDocs,
	ProjectPage,
	RowPage,
	TablePage,
	ThreadsPage,
	WhiteboardPage,
	SharedNotes,
	Skills,
	Yours,
	BotsLanding,
	channelProps,
	docProps,
	issueProps,
	issuesProps,
	myIssuesProps,
	projectIssuesProps,
} from "./Pages.ts"
import { PagesAhead } from "./PagesAhead.ts"
import { staying } from "./PageStays.ts"
import { SavedViewPage } from "./SavedViewPage.ts"
import { SavedViewLinks } from "./SavedViews.ts"
import { KIRA_WORDS } from "./words.ts"
import { sx, visuallyHidden } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { ChatSidebar } from "./ChatSidebar.ts"
import { newAutomationProps } from "./AutomateLink.ts"
import { AutomationsSidebar } from "./AutomationsSidebar.ts"
import { runsChosenOf, runsViewOf } from "./RunFilterBar.ts"
import { CodeSidebar } from "./CodeSidebar.ts"
import { BotsSidebar } from "./bots/Sidebar.ts"
import { Changes } from "./bots/Changes.ts"
import { KeysSheet } from "./KeysSheet.ts"
import { CodeKeys } from "./CodeKeys.ts"
import { BotKeys } from "./bots/BotKeys.ts"
import { BotsNeedYou } from "./bots/NeedYou.ts"
import { AutomationsOnRecord } from "./AutomationsOnRecord.ts"
import { RepeatDialog } from "./RepeatDialog.ts"
import { recordOfRoute } from "./AutomationsOnAsked.ts"
import { arriving } from "./LazyPage.ts"
import { LoadingShape } from "./PageLoading.ts"
import { LiveIssues } from "./LiveIssues.ts"
import { UndoArchive } from "./ArchivedToast.ts"
import { BringBack } from "./BringBack.ts"
import { LostWords } from "./LostWords.ts"
import { FaultNote } from "./FaultNote.ts"
import { UndoMessageDelete } from "./thread/DeletedToast.ts"
import { UpdatingNote } from "./UpdatingNote.ts"
import { NewIssueKey, shellTakesC } from "./NewIssueKey.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { ProjectsPage } from "./ProjectsPage.ts"
import { WhiteboardSaver } from "./whiteboard/Saver.ts"
import { DocsSidebar } from "./DocsSidebar.ts"
import { Search } from "./Search.ts"
import { sidebar, sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { Settings, settingsTitle } from "./Settings.ts"
import { ForMembers } from "./Welcome.ts"
import { UndoKey, undoInside, workspaceUndoOn } from "./UndoKey.ts"
import { UndoSchedule } from "./UndoSchedule.ts"
import { UndoDocToast } from "./doc/Moving.ts"
import { UndoTable } from "./table/UndoTable.ts"
import { LinkMade } from "./LinkMade.ts"
import { CyclesLink } from "./CyclesLink.ts"
import { TriageCount } from "./TriageCount.ts"
import { ChatDot } from "./ChatDot.ts"
import { DeviceNotices } from "./DeviceNotices.ts"
import { InboxDot } from "./InboxCount.ts"
import { SessionsMark } from "./SessionsMark.ts"
import { SHELL_FRAME } from "./ShellFrame.ts"
import { UndoInboxDone } from "./InboxNotices.ts"
import { InboxSidebar } from "./InboxSidebar.ts"
import { StarredLinks } from "./Stars.ts"
import { AppRoute, listViewOf, numberOfKey, projectTabOf } from "./routes.ts"
import { RailMore } from "./RailMore.ts"
import { ON_THE_BAR, SECTIONS } from "./Sections.ts"
import type { Section } from "./Sections.ts"
import type { InboxOpen } from "./routes.ts"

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
		// its border is the last of the 2px on that side
		paddingInlineStart: 2,
		paddingInlineEnd: { default: 1, [NARROW_SHELL]: 2 },
		borderInlineEndWidth: { default: 1, [NARROW_SHELL]: 0 },
		borderInlineEndStyle: "solid",
		borderBlockStartWidth: { default: 0, [NARROW_SHELL]: 1 },
		borderBlockStartStyle: "solid",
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
	// clipped, not hidden, as the card is: nothing brought into view can scroll the page's bar away
	main: { minWidth: 0, minHeight: 0, height: "100%", overflow: "clip" },
	// what a viewer is told stands above the page, which keeps the rest
	lined: { display: "grid", gridTemplateRows: "auto minmax(0, 1fr)" },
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
	bot:
		route._tag === "HostedBot" ||
		route._tag === "HostedBotActivity" ||
		route._tag === "HostedBotSettings"
			? route.params.id
			: null,
	chat: route._tag === "BotChat" ? route.params.id : null,
	group: route._tag === "BotGroup" ? route.params.id : null,
})

/** The open section's own acts, as Search offers them: Code's and Bots'. */
const actsHere = (route: typeof AppRoute.Type) => {
	switch (SECTION_OF[route._tag]) {
		case "code":
			return { section: "Code", session: sessionOpen(route) } as const
		case "bots": {
			const { bot, chat } = botOpen(route)
			return { section: "Bots", bot, chat } as const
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
	InboxNotice: "inbox",
	InboxApproval: "inbox",
	Docs: "docs",
	Doc: "docs",
	Table: "docs",
	Row: "docs",
	Designs: "designs",
	Design: "designs",
	DesignPlay: "designs",
	Whiteboards: "whiteboards",
	Whiteboard: "whiteboards",
	Chat: "chat",
	Threads: "chat",
	Channel: "chat",
	Code: "code",
	CodeInProject: "code",
	CodeFromMessage: "code",
	CodeFromIssue: "code",
	CodeNew: "code",
	CodeProject: "code",
	CodeAfter: "code",
	CodeSession: "code",
	CodeChanges: "code",
	CodeMachines: "code",
	CodePulls: "code",
	CodePull: "code",
	Usage: "home",
	Cycles: "home",
	Cycle: "home",
	Dashboards: "home",
	Automations: "automations",
	AutomationRuns: "automations",
	AutomationNew: "automations",
	AutomationCopy: "automations",
	Automation: "automations",
	AutomationRun: "automations",
	AutomationRunChanges: "automations",
	AutomationVersion: "automations",
	Dashboard: "home",
	Bots: "bots",
	BotsChanges: "bots",
	BotsConnections: "bots",
	BotsSkills: "bots",
	BotsSharedNotes: "bots",
	BotsActivity: "bots",
	BotsLibrary: "bots",
	BotsImport: "bots",
	BotsYours: "bots",
	HostedBot: "bots",
	HostedBotActivity: "bots",
	HostedBotSettings: "bots",
	BotChat: "bots",
	BotGroup: "bots",
}

const issuePage = <M>(h: Parameters<typeof IssuePage>[0] & Html.H<M>, key: string) =>
	IssuePage(h, {
		fallback: arriving(h, LoadingShape.Issue()),
		key: `issue:${key}`,
		props: issueProps(key),
	})

export const app = createApp({
	name: "kira",
	routes: AppRoute,
	title: (title) => `${title} · kira`,
	theme: createAppTheme({
		accent: "light-dark(#2563eb, #4f8ff7)",
		accentFg: "light-dark(#ffffff, #111113)",
		color: { line: "light-dark(#ececef, #1c1c1f)" },
		// lists are dense: a row is as tall as a control and a half, not a touch target, on a pointer
		density: { listRow: `${LIST_ROW}px` },
		// one scale for the app: a name is 13px, everything beside it 12px
		font: { sm: "12px", base: "13px", lg: "15px", xl: "18px" },
	}),
	page: (h, { route }) => {
		// the shell is the one place that knows where the app is served
		const site = location.origin
		switch (route._tag) {
			case "Issues":
				return IssuesPage(h, {
					key: "issues",
					props: issuesProps(route),
				})
			case "View":
				return SavedViewPage(h, {
					key: AppRoute.printPath(route),
					props: { id: route.params.id, layout: route.search.layout ?? null },
				})
			case "MyIssues":
				return IssuesPage(h, {
					key: "my-issues",
					props: myIssuesProps(route),
				})
			case "Inbox":
				return InboxPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "inbox",
					props: { open: { _tag: "None" }, site },
				})
			case "InboxNotice":
				return InboxPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "inbox",
					props: { open: { _tag: "Notice", id: route.params.notice }, site },
				})
			case "InboxApproval":
				return InboxPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "inbox",
					props: { open: { _tag: "Approval", id: route.params.approval }, site },
				})
			case "Triage":
				return IssuesPage(h, {
					key: "triage",
					props: { project: null, list: "triage", layout: "list" },
				})
			case "Projects":
				return ProjectsPage(h, {
					key: "projects",
					props: { layout: route.search.view ?? "list", zoom: route.search.zoom ?? "month" },
				})
			case "Project":
			case "OldProjectUpdates":
				return ProjectPage(h, {
					fallback: arriving(h, LoadingShape.Project()),
					key: `project:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "ProjectDocs":
				return ProjectDocs(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "ProjectIssues":
				return IssuesPage(h, {
					key: AppRoute.printPath(route),
					props: projectIssuesProps(route),
				})
			case "Issue":
			case "IssueByKey":
			case "OldIssue":
			case "OldIssueByKey":
				return issuePage(h, route.params.key)
			case "Docs":
				return DocsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "docs",
					props: { kind: "doc" },
				})
			case "Designs":
				return DocsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "designs",
					props: { kind: "design" },
				})
			case "Design":
				return DesignPage(h, {
					fallback: arriving(h, LoadingShape.Canvas()),
					key: AppRoute.printPath(route),
					props: {
						id: route.params.id,
						page: route.search.page ?? null,
						layer: route.search.layer ?? null,
					},
				})
			case "DesignPlay":
				return DesignPlayPage(h, {
					fallback: arriving(h, LoadingShape.Canvas()),
					// one page for every frame of it: a link followed keeps the line to the workspace
					key: `design-play:${route.params.id}`,
					props: route.params,
				})
			case "Whiteboards":
				return DocsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "whiteboards",
					props: { kind: "whiteboard" },
				})
			case "Whiteboard":
				return WhiteboardPage(h, {
					fallback: arriving(h, LoadingShape.Canvas()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id, shape: route.search.shape ?? null },
				})
			case "Row":
				return RowPage(h, {
					fallback: arriving(h, LoadingShape.Issue()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "Table":
				return TablePage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: AppRoute.printPath(route),
					props: {
						id: route.params.id,
						layout: route.search.layout ?? null,
						...(route.search.view === undefined ? {} : { view: route.search.view }),
					},
				})
			case "Doc":
				return DocPage(h, {
					fallback: arriving(h, LoadingShape.Doc()),
					key: AppRoute.printPath(route),
					props: docProps(route, site),
				})
			case "Code":
				return CodeHome(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "code",
					props: { project: null, from: null },
				})
			case "CodeNew":
				return CodeNewPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: "code-new",
					props: {},
				})
			case "CodeProject":
				return CodeProjectPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "code-project",
					props: { project: route.params.project },
				})
			case "CodeFromMessage":
				return CodeFromMessage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: { message: route.params.message },
				})
			case "CodeFromIssue":
				return CodeFromIssue(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: { key: route.params.key },
				})
			case "CodeAfter":
				return CodeAfter(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "CodeInProject":
				return CodeHome(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: AppRoute.printPath(route),
					props: {
						project: route.params.project,
						from: null,
						startFrom: route.search.pull === undefined ? "" : `#${route.search.pull}`,
					},
				})
			case "Chat":
				return ChatPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "chat",
					props: { id: null },
				})
			case "Threads":
				return ThreadsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "threads",
					props: {},
				})
			case "Channel":
				return ChatPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: AppRoute.printPath(route),
					props: channelProps(route),
				})
			case "Automations":
				if (route.search.state === "built_in") {
					return BuiltInRulesPage(h, {
						fallback: arriving(h, LoadingShape.List()),
						key: "built-in-rules",
						props: {},
					})
				}
				return AutomationsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key:
						route.search.state === "archived"
							? "automations-archived"
							: route.search.state === "bots"
								? "automations-bots"
								: "automations",
					props: { view: listViewOf(route.search.state) },
				})
			case "AutomationRuns":
				return AutomationRunsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "automation-runs",
					props: { chosen: runsChosenOf(route.search) },
				})
			case "AutomationNew":
				return AutomationNewPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: "automation-new",
					props: newAutomationProps(route.search),
				})
			case "AutomationCopy":
				return AutomationCopyPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "Automation":
				return AutomationPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: {
						id: route.params.id,
						tab: route.search.tab ?? "build",
					},
				})
			case "AutomationRun":
				return AutomationRunPage(h, {
					fallback: arriving(h, LoadingShape.Issue()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id, number: route.params.number },
				})
			case "AutomationRunChanges":
				return Changes(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: {
						shows: { _tag: "Run", automation: route.params.id, number: route.params.number },
					},
				})
			case "AutomationVersion":
				return AutomationVersionPage(h, {
					fallback: arriving(h, LoadingShape.Issue()),
					key: AppRoute.printPath(route),
					props: {
						id: route.params.id,
						number: route.params.number,
						other: route.search.with ?? null,
						step: route.search.step,
					},
				})
			case "Usage":
				return UsagePage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "usage",
					props: { period: route.search.period ?? "month", by: route.search.by ?? "kind" },
				})
			case "Cycles":
				return CyclesPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "cycles",
				})
			case "Cycle":
				return CyclePage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "Dashboards":
				return DashboardsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "dashboards",
					props: { show: route.search.show ?? "views" },
				})
			case "Dashboard":
				return DashboardPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "CodeMachines":
				return CodeMachinesPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "code-machines",
					props: {},
				})
			case "CodePulls":
				return CodePullsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "code-pulls",
					props: { show: route.search.show ?? "open" },
				})
			case "CodePull":
				return PullPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: route.params,
				})
			case "CodeChanges":
				return CodeChangesPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id },
				})
			case "CodeSession":
				return CodeSessionPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id, turn: route.search.turn },
				})
			case "Bots":
				// the landing opens the person's newest conversation, or makes them a bot of their own
				return BotsLanding(h, { fallback: arriving(h, LoadingShape.Bot()), key: "bots-landing" })
			case "BotsYours":
				return Yours(h, { fallback: arriving(h, LoadingShape.List()), key: "bots-yours" })
			case "HostedBot":
				// asked for a name that can't be a bot's, its reads throw and the page stops
				return Schema.is(BotId)(route.params.id)
					? BotHome(h, {
							fallback: arriving(h, LoadingShape.Bot()),
							key: AppRoute.printPath(route),
							props: { id: route.params.id, write: route.search.write === "1" },
						})
					: NoSuchPage(h, { key: "no-such-bot", props: { what: "bot" } })
			case "BotGroup":
				return BotGroupPage(h, {
					fallback: arriving(h, LoadingShape.Bot()),
					key: AppRoute.printPath(route),
					props: { id: route.params.id, turn: route.search.turn },
				})
			case "HostedBotSettings":
				// asked for a name that can't be a bot's, its reads throw and the page stops
				return Schema.is(BotId)(route.params.id)
					? BotSettings(h, {
							fallback: arriving(h, LoadingShape.Bot()),
							key: AppRoute.printPath(route),
							props: { id: route.params.id },
						})
					: NoSuchPage(h, { key: "no-such-bot", props: { what: "bot" } })
			case "HostedBotActivity":
				// asked for a name that can't be a bot's, its reads throw and the page stops
				return Schema.is(BotId)(route.params.id)
					? BotActivity(h, {
							fallback: arriving(h, LoadingShape.Bot()),
							key: AppRoute.printPath(route),
							props: { id: route.params.id },
						})
					: NoSuchPage(h, { key: "no-such-bot", props: { what: "bot" } })
			case "BotChat":
				return BotChatPage(h, {
					fallback: arriving(h, LoadingShape.Bot()),
					key: AppRoute.printPath(route),
					props: {
						id: route.params.id,
						reply: route.search.reply,
						turn: route.search.turn,
						write: route.search.write === "1",
					},
				})
			case "BotsChanges":
				return BotsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "bots",
					props: {
						shows: { _tag: "Changes", by: route.params.by, from: route.params.from },
					},
				})
			case "BotsSkills":
				return Skills(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "bots-skills",
				})
			case "BotsLibrary":
				return BotsFiles(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "bots-library",
				})
			case "BotsActivity":
				return BotActivity(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "bots-activity",
					props: { id: null },
				})
			case "BotsSharedNotes":
				return SharedNotes(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "bots-shared-notes",
				})
			case "BotsConnections":
				return BotsPage(h, {
					fallback: arriving(h, LoadingShape.List()),
					key: "bots",
					props: { shows: { _tag: "Connections" } },
				})
			case "BotsImport":
				return BotsPage(h, {
					fallback: arriving(h, LoadingShape.Generic()),
					key: "bots",
					props: { shows: { _tag: "Import", id: route.params.id } },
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
								pulls: route._tag === "CodePulls" || route._tag === "CodePull",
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
								view:
									route._tag !== "Automations"
										? { _tag: "None" }
										: route.search.state === "built_in"
											? { _tag: "BuiltIn" }
											: listViewOf(route.search.state),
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
									route._tag === "Bots" || route._tag === "BotsYours"
										? "new"
										: route._tag === "BotsActivity"
											? "activity"
											: route._tag === "BotsLibrary"
												? "files"
												: route._tag === "BotsConnections"
													? "connections"
													: null,
							},
						}),
					]
				case "inbox":
					return [InboxSidebar(h, { key: "inbox-sidebar", props: { open } })]
				case "home":
					return [
						sidebarHeading(h, label),
						// one entry: Assigned first; the whole list is its last pill, so it is lit on both pages
						sidebarLink(h, {
							href: AppRoute.MyIssues.href(),
							current: route._tag === "MyIssues" || route._tag === "Issues",
							icon: "issues",
							label: "Issues",
						}),
						sidebarLink(
							h,
							{
								href: AppRoute.Triage.href(),
								current: route._tag === "Triage",
								icon: "funnel",
								label: "Triage",
							},
							TriageCount(h, { key: "triage-count" }),
						),
						sidebarLink(h, {
							href: AppRoute.Projects.href(),
							current: route._tag === "Projects" || projectTabOf(route) !== null,
							icon: "cube",
							label: "Projects",
						}),
						CyclesLink(h, {
							key: "cycles",
							props: { current: route._tag === "Cycles" || route._tag === "Cycle" },
						}),
						sidebarLink(h, {
							href: AppRoute.Dashboards.href(),
							current: route._tag === "Dashboards" || route._tag === "Dashboard",
							icon: "layers",
							label: "Views",
						}),
						SavedViewLinks(h, {
							key: "saved-views",
							props: { current: route._tag === "View" ? route.params.id : null },
						}),
						StarredLinks(h, {
							key: "starred",
							props: { current: AppRoute.printPath(route), visiting: projectTabOf(route) },
						}),
					]
			}
		}
		// On a phone the rail is the bar along the bottom, where a notice also shows. The
		// mark tells the notices to rise above it (they look for it only at the bottom of
		// the screen, so the wide rail down the side moves nothing).
		const rail = h.div.attrs({ "data-toast-avoid": "", ...sx(styles.rail) }).children(
			SECTIONS.map((to) =>
				h.a
					.key(to.id)
					.attrs({
						href: to.href,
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
						// its name as text, not a label of the link: a label would hide the inbox's count
						h.span.attrs(sx(visuallyHidden)).children(to.label),
						// the inbox's dot sits on its button's corner
						to.id === "inbox" && InboxDot(h, { key: "inbox-dot" }),
						// and the chat's, while a channel or a conversation has something new
						to.id === "chat" && ChatDot(h, { key: "chat-dot" }),
						// and how many bots wait on the reader, or that one said something new, on Bots'
						to.id === "bots" &&
							BotsNeedYou(h, {
								key: "bots-need-you",
								props: {
									open: route._tag === "BotChat" ? route.params.id : null,
									group: route._tag === "BotGroup" ? route.params.id : null,
								},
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
			section !== "inbox" && UndoInboxDone(h, { key: "undo-inbox-done" }),
			// a record's automations, asked for from its menu or from Search
			AutomationsOnRecord(h, { key: "automations-on-record" }),
			// Repeat…, from an issue's menu or a new one's dialog
			RepeatDialog(h, { key: "repeat" }),
			// ? lists the keys the open page takes
			KeysSheet(h, { key: "keys", props: { page: sheetOf(route._tag) } }),
			// Code's keys and Bots', each on its own section's pages
			section === "code" &&
				CodeKeys(h, { key: "code-keys", props: { session: sessionOpen(route) } }),
			section === "bots" &&
				BotKeys(h, {
					key: "bot-keys",
					props: { ...botOpen(route), home: route._tag === "HostedBot" },
				}),
			// a phone's bar: the sections it has no room for, Settings and the account
			RailMore(h, { key: "more", props: { current: section } }),
			LiveIssues(h, { key: "live-issues" }),
			LostWords(h, { key: "lost-words" }),
			BringBack(h, { key: "bring-back" }),
			UndoArchive(h, { key: "undo-archive" }),
			DeviceNotices(h, {
				key: "device-notices",
				props: { path: AppRoute.printPath(route).split("?")[0] ?? "/" },
			}),
			// reads a page's file and what it shows as its link is pointed at
			PagesAhead(h, { key: "pages-ahead" }),
			// says so while a change waits out a server being updated
			UpdatingNote(h, { key: "updating-note" }),
			UndoMessageDelete(h, { key: "undo-message-delete" }),
			FaultNote(h, { key: "fault-note" }),
			// C starts a new issue from any page; inside a project, in that project. The
			// whiteboard and design canvases keep their single keys.
			shellTakesC(route._tag) &&
				NewIssueKey(h, {
					key: "new-issue-key",
					props: {
						project:
							route._tag === "Project" || route._tag === "ProjectIssues" ? route.params.id : null,
					},
				}),
			workspaceUndoOn(route._tag) &&
				UndoKey(h, { key: "undo-key", props: { inside: undoInside(route) } }),
			UndoDocToast(h, { key: "undo-doc-toast" }),
			UndoSchedule(h, { key: "undo-schedule" }),
			LinkMade(h, { key: "link-made" }),
			UndoTable(h, {
				key: "undo-table",
				props: { current: route._tag === "Table" ? route.params.id : null },
			}),
			Settings(h, {
				key: "settings",
				props: {
					at:
						route._tag === "Settings"
							? "appearance"
							: route._tag === "SettingsSection"
								? route.params.section
								: null,
					page: AppRoute.printPath(route),
				},
			}),
		)

		return LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						MadeAddressProvider(h, {
							key: "made-address",
							view: () =>
								// someone who has not joined meets the welcome alone: none of the frame is drawn
								WithOwnTheme(h, {
									key: "own-theme",
									view: () =>
										WithOwnKeys(h, {
											key: "own-keys",
											view: (ownKeys) =>
												LookingProvider(h, {
													key: "looking",
													view: () =>
														ForMembers(h, {
															key: "for-members",
															slots: {
																content:
																	route._tag === "DesignPlay"
																		? // in a tab of its own: none of the frame is drawn round it
																			page
																		: route._tag === "Design"
																			? // a design draws the frame around itself: its side is the sidebar's column, which
																				// only its own page can fill. It gets the rail and the list of designs to put in
																				// the frame; until it has loaded, the frame stands with the list and a loading line
																				SessionsMark(h, {
																					key: "sessions-mark",
																					title: label,
																					view: () =>
																						DesignPage(h, {
																							key: AppRoute.printPath(route),
																							props: {
																								id: route.params.id,
																								page: route.search.page ?? null,
																								layer: route.search.layer ?? null,
																								framed: true,
																							},
																							slots: { rail, list: sidebarOf() },
																							fallback: (result) =>
																								AppShell(h, {
																									key: "shell",
																									props: { label, ownKeys, ...SHELL_FRAME },
																									onEmit: {},
																									slots: {
																										rail,
																										sidebar: h.div
																											.attrs(sx(sidebar.frame))
																											.children(sidebarOf()),
																										main: h.div
																											.attrs(sx(styles.main))
																											.children(
																												arriving(h, LoadingShape.Canvas())(result),
																											),
																									},
																								}),
																						}),
																				})
																			: AppShell(h, {
																					key: "shell",
																					props: { label, ownKeys, ...SHELL_FRAME },
																					onEmit: {},
																					slots: {
																						rail,
																						sidebar: h.div
																							.attrs(sx(sidebar.frame))
																							.children(sidebarOf()),
																						main: h.div
																							.attrs(sx(styles.main, styles.lined))
																							.children(
																								LookingLine(h, { key: "looking-line" }),
																								h.div.attrs(sx(styles.main)).children(
																									// the tab's title and icon say how their coding sessions stand, on every page
																									SessionsMark(h, {
																										key: "sessions-mark",
																										title: label,
																										// a whiteboard's steps are sent from here, so leaving its page loses none
																										view: () =>
																											WhiteboardSaver(h, {
																												key: "whiteboard-saver",
																												open:
																													route._tag === "Whiteboard"
																														? route.params.id
																														: null,
																												style: styles.through,
																												children: staying(h, page),
																											}),
																									}),
																								),
																							),
																					},
																				}),
															},
														}),
												}),
										}),
								}),
						}),
				}),
		})
	},
})
