import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { createApp } from "./ui/uicontext/components/app/createApp.ts"
import type { AppMessage } from "./ui/uicontext/components/app/createApp.ts"
import { createAppTheme } from "./ui/uicontext/components/AppTheme.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { AppShell } from "./ui/uicontext/components/AppShell.ts"
import { LocaleProvider } from "./ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "./words.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { CodeHome, CodeSession } from "./CodePage.ts"
import { ChatPage } from "./ChatPage.ts"
import { ChatSidebar } from "./ChatSidebar.ts"
import { CodeMachinesPage } from "./CodeMachinesPage.ts"
import { CodeSidebar } from "./CodeSidebar.ts"
import { TaskPage } from "./TaskPage.ts"
import { LiveTasks } from "./LiveTasks.ts"
import { TasksPage } from "./TasksPage.ts"
import { ProjectPage } from "./ProjectPage.ts"
import { ProjectsPage } from "./ProjectsPage.ts"
import { DocPage, DocsPage } from "./DocPage.ts"
import { DocsSidebar } from "./DocsSidebar.ts"
import { Search } from "./Search.ts"
import { Settings } from "./Settings.ts"
import { Welcome } from "./Welcome.ts"
import { UndoKey } from "./UndoKey.ts"
import { TriageCount } from "./TriageCount.ts"
import { InboxCount, InboxDot } from "./InboxCount.ts"
import { AgentsPage } from "./AgentsPage.ts"
import { InboxPage } from "./InboxPage.ts"
import { InboxSubject } from "./InboxSubject.ts"
import { ProjectUpdates } from "./ProjectUpdates.ts"
import { StarredLinks } from "./Stars.ts"
import { AppRoute, chatHref, codeHref, docsHref, inboxHref, numberOfKey } from "./routes.ts"
import type { InboxList } from "./routes.ts"

/** The shell is narrow, below AppShell's NARROW (640px): a drawer and a bottom bar, as its own regions are. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

const styles = stylex.create({
	// a column at the start; a bar along the bottom when the shell is narrow, as the shell's rail region is
	rail: {
		display: "flex",
		flexGrow: 1,
		flexDirection: { default: "column", [NARROW_SHELL]: "row" },
		alignItems: "center",
		justifyContent: { default: "flex-start", [NARROW_SHELL]: "space-around" },
		gap: 6,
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
	},
	railCurrent: { backgroundColor: color.hover, color: color.fg },
	// what follows sits at the rail's foot: Search, Settings and the account
	railGap: { flexGrow: 1, display: { default: "block", [NARROW_SHELL]: "none" } },
	sidebar: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		paddingBlockStart: 8,
		paddingInline: 12,
	},
	heading: {
		margin: 0,
		height: 44,
		marginBlockEnd: 8,
		paddingInline: 8,
		display: "flex",
		alignItems: "center",
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
	},
	link: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		paddingInline: 8,
		borderRadius: 6,
		color: color.muted,
		fontSize: text.base,
		fontWeight: 500,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	current: { backgroundColor: color.hover, color: color.fg },
	// the shell's main region is the page's card already: this only fills it
	main: { minWidth: 0, minHeight: 0, height: "100%", overflow: "hidden" },
	notFound: { padding: space.lg, fontSize: font.base },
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

type NeedsOf<V> = V extends View.Input<infer _M, infer R> ? R : never
type PageNeeds = NeedsOf<ReturnType<typeof TaskPage>>

const taskPage = <M>(h: Parameters<typeof TaskPage>[0] & Html.H<M>, key: string) =>
	TaskPage(h, { key: `task:${key}`, props: { number: numberOfKey(key) ?? null } })

export const app = createApp({
	name: "Kira",
	routes: AppRoute,
	title: (title) => `${title} · Kira`,
	theme: createAppTheme({
		accent: "light-dark(#2563eb, #4f8ff7)",
		accentFg: "#ffffff",
		color: { line: "light-dark(#ececef, #1c1c1f)" },
	}),
	page: (h, { route }): View.Input<AppMessage<typeof AppRoute.Type>, PageNeeds> => {
		switch (route._tag) {
			case "Tasks":
				return TasksPage(h, { key: "tasks", props: { project: null, list: "all" } })
			case "MyTasks":
				return TasksPage(h, { key: "my-tasks", props: { project: null, list: "mine" } })
			case "Inbox":
				return InboxPage(h, { key: "inbox", props: { shows: "all", open: null } })
			case "InboxFilter":
				return InboxPage(h, { key: "inbox", props: { shows: route.params.filter, open: null } })
			case "InboxNotice":
				return InboxPage(h, {
					key: "inbox",
					props: { shows: route.params.filter, open: route.params.notice },
				})
			case "Triage":
				return TasksPage(h, { key: "triage", props: { project: null, list: "triage" } })
			case "Projects":
				return ProjectsPage(h, { key: "projects" })
			case "Project":
				return ProjectPage(h, { key: `project:${route.params.id}`, props: { id: route.params.id } })
			case "ProjectUpdates":
				return ProjectUpdates(h, {
					key: `project-updates:${route.params.id}`,
					props: { id: route.params.id },
				})
			case "ProjectTasks":
				return TasksPage(h, {
					key: `project-tasks:${route.params.id}`,
					props: { project: route.params.id, list: "all" },
				})
			case "Task":
			case "TaskByKey":
			case "OldTask":
			case "OldTaskByKey":
				return taskPage(h, route.params.key)
			case "Docs":
				return DocsPage(h, { key: "docs" })
			case "Doc":
				return DocPage(h, { key: `doc:${route.params.id}`, props: { id: route.params.id } })
			case "Code":
				return CodeHome(h, { key: "code", props: { project: null } })
			case "CodeInProject":
				return CodeHome(h, {
					key: `code:${route.params.project}`,
					props: { project: route.params.project },
				})
			case "Chat":
				return ChatPage(h, { key: "chat", props: { id: null } })
			case "Channel":
				return ChatPage(h, { key: `chat:${route.params.id}`, props: { id: route.params.id } })
			case "CodeMachines":
				return CodeMachinesPage(h, { key: "code-machines", props: {} })
			case "CodeSession":
				return CodeSession(h, { key: `code:${route.params.id}`, props: { id: route.params.id } })
			case "Agents":
				return AgentsPage(h, { key: "agents", props: { shows: { _tag: "Sessions" } } })
			case "AgentSession":
				return AgentsPage(h, {
					key: "agents",
					props: {
						shows: { _tag: "Session", agent: route.params.agent, day: route.params.day },
					},
				})
			case "AgentsRefused":
				return AgentsPage(h, { key: "agents", props: { shows: { _tag: "Refused" } } })
			case "AgentsChanges":
				return AgentsPage(h, {
					key: "agents",
					props: {
						shows: { _tag: "Changes", by: route.params.by, from: route.params.from },
					},
				})
			case "AgentsConnected":
				return AgentsPage(h, { key: "agents", props: { shows: { _tag: "Connected" } } })
			case "AgentsImport":
				return AgentsPage(h, {
					key: "agents",
					props: { shows: { _tag: "Import", id: route.params.id } },
				})
			case "NotFound":
				return h.h1.attrs(sx(styles.notFound)).children("Page not found")
		}
	},
	shell: (h, { page, route }) => {
		const home = AppRoute.print(AppRoute.Tasks())
		const projects = AppRoute.print(AppRoute.Projects())
		const onCode =
			route._tag === "Code" ||
			route._tag === "CodeInProject" ||
			route._tag === "CodeSession" ||
			route._tag === "CodeMachines"
		const onChat = route._tag === "Chat" || route._tag === "Channel"
		const onDocs = route._tag === "Docs" || route._tag === "Doc"
		const onAgents =
			route._tag === "Agents" ||
			route._tag === "AgentSession" ||
			route._tag === "AgentsRefused" ||
			route._tag === "AgentsChanges" ||
			route._tag === "AgentsConnected" ||
			route._tag === "AgentsImport"
		const agentsLink = (
			to: "Agents" | "AgentsRefused" | "AgentsConnected",
			label: string,
			icon: Parameters<typeof FrameIcon>[1],
		) => {
			const current =
				to === "Agents"
					? route._tag === "Agents" || route._tag === "AgentSession"
					: route._tag === to
			return h.a
				.attrs({
					href: AppRoute.print(
						to === "Agents"
							? AppRoute.Agents()
							: to === "AgentsRefused"
								? AppRoute.AgentsRefused()
								: AppRoute.AgentsConnected(),
					),
					"aria-current": current ? "page" : undefined,
					...sx(styles.link, current && styles.current),
				})
				.children(FrameIcon(h, icon), label)
		}
		const onTasks = route._tag === "Tasks"
		const onMine = route._tag === "MyTasks"
		const onInbox =
			route._tag === "Inbox" || route._tag === "InboxFilter" || route._tag === "InboxNotice"
		const notice = route._tag === "InboxNotice" ? route.params.notice : null
		const shows: InboxList =
			route._tag === "InboxFilter" || route._tag === "InboxNotice" ? route.params.filter : "all"
		const inboxLink = (
			to: InboxList,
			label: string,
			icon: Parameters<typeof FrameIcon>[1],
			which: "all" | "mention" | "assigned" | "approvals",
		) =>
			h.a
				.attrs({
					href: inboxHref(to),
					"aria-current": onInbox && shows === to ? "page" : undefined,
					...sx(styles.link, onInbox && shows === to && styles.current),
				})
				.children(
					FrameIcon(h, icon),
					label,
					InboxCount(h, { key: `inbox-count:${to}`, props: { which } }),
				)
		const onTriage = route._tag === "Triage"
		const onProjects =
			route._tag === "Projects" ||
			route._tag === "Project" ||
			route._tag === "ProjectTasks" ||
			route._tag === "ProjectUpdates"
		return LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				AppShell(h, {
					key: "shell",
					props: {
						label: onCode
							? "Code"
							: onChat
								? "Chat"
								: onDocs
									? "Docs"
									: onInbox
										? "Inbox"
										: onAgents
											? "Agents"
											: "Home",
						title: "Kira",
						storageKey: "kira",
						// the sidebar's heading lines up with the rail and the page title; ⌘B still hides it
						sidebarToggle: false,
						// an inbox row opens beside the list; the panel draws its own way back
						panelOpen: notice !== null,
						panelLabel: "Notice",
						panelHeader: false,
						panelWidth: 640,
					},
					onEmit: {},
					slots: {
						rail: h.div.attrs(sx(styles.rail)).children(
							h.a
								.attrs({
									href: home,
									"aria-label": "Home",
									title: "Home",
									"aria-current":
										!onCode && !onChat && !onInbox && !onAgents && !onDocs ? "page" : undefined,
									...sx(
										styles.railButton,
										!onCode && !onChat && !onInbox && !onAgents && !onDocs && styles.railCurrent,
									),
								})
								.children(homeIcon(h)),
							h.a
								.attrs({
									href: inboxHref("all"),
									"aria-label": "Inbox",
									title: "Inbox",
									"aria-current": onInbox ? "page" : undefined,
									...sx(styles.railButton, onInbox && styles.railCurrent),
								})
								.children(FrameIcon(h, "bell", 16), InboxDot(h, { key: "inbox-dot" })),
							h.a
								.attrs({
									href: docsHref(),
									"aria-label": "Docs",
									title: "Docs",
									"aria-current": onDocs ? "page" : undefined,
									...sx(styles.railButton, onDocs && styles.railCurrent),
								})
								.children(FrameIcon(h, "doc", 16)),
							h.a
								.attrs({
									href: chatHref(),
									"aria-label": "Chat",
									title: "Chat",
									"aria-current": onChat ? "page" : undefined,
									...sx(styles.railButton, onChat && styles.railCurrent),
								})
								.children(FrameIcon(h, "chat", 16)),
							h.a
								.attrs({
									href: codeHref(),
									"aria-label": "Code",
									title: "Code",
									"aria-current": onCode ? "page" : undefined,
									...sx(styles.railButton, onCode && styles.railCurrent),
								})
								.children(FrameIcon(h, "terminal", 16)),
							h.a
								.attrs({
									href: AppRoute.print(AppRoute.Agents()),
									"aria-label": "Agents",
									title: "Agents",
									"aria-current": onAgents ? "page" : undefined,
									...sx(styles.railButton, onAgents && styles.railCurrent),
								})
								.children(FrameIcon(h, "bot", 16)),
							h.div.attrs({ "aria-hidden": "true", ...sx(styles.railGap) }),
							Search(h, { key: "search" }),
							LiveTasks(h, { key: "live-tasks" }),
							UndoKey(h, { key: "undo-key" }),
							Settings(h, { key: "settings" }),
						),
						sidebar: onCode
							? h.div.attrs(sx(styles.sidebar)).children(
									CodeSidebar(h, {
										key: "code-sidebar",
										props: {
											current: route._tag === "CodeSession" ? route.params.id : null,
											home: route._tag === "Code" || route._tag === "CodeInProject",
											machines: route._tag === "CodeMachines",
										},
									}),
								)
							: onDocs
								? h.div.attrs(sx(styles.sidebar)).children(
										DocsSidebar(h, {
											key: "docs-sidebar",
											props: { current: route._tag === "Doc" ? route.params.id : null },
										}),
									)
								: onChat
									? h.div.attrs(sx(styles.sidebar)).children(
											ChatSidebar(h, {
												key: "chat-sidebar",
												props: { current: route._tag === "Channel" ? route.params.id : null },
											}),
										)
									: onAgents
										? h.div
												.attrs(sx(styles.sidebar))
												.children(
													h.h2.attrs(sx(styles.heading)).children("Agents"),
													agentsLink("Agents", "Sessions", "clock"),
													agentsLink("AgentsRefused", "Refused", "alert"),
													agentsLink("AgentsConnected", "Connected", "plug"),
												)
										: onInbox
											? h.div
													.attrs(sx(styles.sidebar))
													.children(
														h.h2.attrs(sx(styles.heading)).children("Inbox"),
														inboxLink("all", "All", "inbox", "all"),
														inboxLink("mentions", "Mentions", "chat", "mention"),
														inboxLink("assigned", "Assigned", "person", "assigned"),
														inboxLink("approvals", "Approvals", "check", "approvals"),
													)
											: h.div.attrs(sx(styles.sidebar)).children(
													h.h2.attrs(sx(styles.heading)).children("Home"),
													h.a
														.attrs({
															href: AppRoute.print(AppRoute.MyTasks()),
															"aria-current": onMine ? "page" : undefined,
															...sx(styles.link, onMine && styles.current),
														})
														.children(FrameIcon(h, "person"), "My tasks"),
													h.a
														.attrs({
															href: AppRoute.print(AppRoute.Triage()),
															"aria-current": onTriage ? "page" : undefined,
															...sx(styles.link, onTriage && styles.current),
														})
														.children(
															FrameIcon(h, "inbox"),
															"Triage",
															TriageCount(h, { key: "triage-count" }),
														),
													h.a
														.attrs({
															href: home,
															"aria-current": onTasks ? "page" : undefined,
															...sx(styles.link, onTasks && styles.current),
														})
														.children(FrameIcon(h, "issues"), "Tasks"),
													h.a
														.attrs({
															href: projects,
															"aria-current": onProjects ? "page" : undefined,
															...sx(styles.link, onProjects && styles.current),
														})
														.children(FrameIcon(h, "target"), "Projects"),
													StarredLinks(h, {
														key: "starred",
														props: { current: location.pathname },
													}),
												),
						main: h.div.attrs(sx(styles.main)).children(page, Welcome(h, { key: "welcome" })),
						panel:
							notice === null
								? null
								: InboxSubject(h, {
										key: `inbox-subject:${notice}`,
										// a notice is only ever open beside one of the notice lists
										props: { notice, shows: shows === "approvals" ? "all" : shows },
									}),
					},
				}),
		})
	},
})
