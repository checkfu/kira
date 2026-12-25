import { lazyPage } from "./LazyPage.ts"
import { chosenOf } from "./ListAddress.ts"
import { numberOfKey, prefixOfKey } from "./routes.ts"
import type { AppRoute } from "./routes.ts"

// The app's pages, and what each of the most opened ones is given for its address. The app draws a
// page with these (app.ts) and reads ahead with the same ones (PagesAhead.ts), so what is read
// ahead is what the page asks for.

// Every page but the issue lists, which a person lands on, is in a file of its own, fetched when one is
// first opened
export const DesignPage = lazyPage("DesignPage", () =>
	// with what saves and copies its layers, so a design open since before a deploy can still do both
	Promise.all([import("./design/DesignPage.ts"), import("./kira/DesignExportMade.ts")]).then(
		([module]) => module.DesignPage,
	),
)
export const DesignPlayPage = lazyPage("DesignPlayPage", () =>
	import("./design/DesignPlayPage.ts").then((module) => module.DesignPlayPage),
)
export const WhiteboardPage = lazyPage("WhiteboardPage", () =>
	import("./whiteboard/WhiteboardPage.ts").then((module) => module.WhiteboardPage),
)
export const CodeSessionPage = lazyPage("CodeSessionPage", () =>
	import("./CodeSessionPage.ts").then((module) => module.CodeSessionPage),
)
export const TablePage = lazyPage("TablePage", () =>
	import("./TablePage.ts").then((module) => module.TablePage),
)
export const DashboardPage = lazyPage("DashboardPage", () =>
	import("./DashboardPage.ts").then((module) => module.DashboardPage),
)
export const AutomationsPage = lazyPage("AutomationsPage", () =>
	import("./AutomationsPage.ts").then((module) => module.AutomationsPage),
)
export const AutomationPage = lazyPage("AutomationPage", () =>
	import("./AutomationPage.ts").then((module) => module.AutomationPage),
)
export const AutomationRunPage = lazyPage("AutomationRunPage", () =>
	import("./AutomationRunPage.ts").then((module) => module.AutomationRunPage),
)
export const AutomationVersionPage = lazyPage("AutomationVersionPage", () =>
	import("./AutomationVersionPage.ts").then((module) => module.AutomationVersionPage),
)
export const AutomationRunsPage = lazyPage("AutomationRunsPage", () =>
	import("./AutomationRunsPage.ts").then((module) => module.AutomationRunsPage),
)
export const AutomationNewPage = lazyPage("AutomationNewPage", () =>
	import("./AutomationNewPage.ts").then((module) => module.AutomationNewPage),
)
export const AutomationCopyPage = lazyPage("AutomationCopyPage", () =>
	import("./AutomationCopyPage.ts").then((module) => module.AutomationCopyPage),
)

export const RowPage = lazyPage("RowPage", () =>
	import("./RowPage.ts").then((module) => module.RowPage),
)
export const CodeFromIssue = lazyPage("CodeFromIssue", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeFromIssue),
)
export const CodeAfter = lazyPage("CodeAfter", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeAfter),
)
export const CodeNewPage = lazyPage("CodeNewPage", () =>
	import("./NewCodeProject.ts").then((module) => module.NewCodeProject),
)
export const CodeProjectPage = lazyPage("CodeProjectPage", () =>
	import("./CodeProjectPage.ts").then((module) => module.CodeProjectPage),
)
export const CodeFromMessage = lazyPage("CodeFromMessage", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeFromMessage),
)
export const CodeHome = lazyPage("CodeHome", () =>
	import("./CodeHomePage.ts").then((module) => module.CodeHome),
)
export const ThreadsPage = lazyPage("ThreadsPage", () =>
	import("./ThreadsPage.ts").then((module) => module.ThreadsPage),
)
export const BuiltInRulesPage = lazyPage("BuiltInRulesPage", () =>
	import("./BuiltInRulesPage.ts").then((module) => module.BuiltInRulesPage),
)
export const ChatPage = lazyPage("ChatPage", () =>
	import("./ChatPage.ts").then((module) => module.ChatPage),
)
export const CodeMachinesPage = lazyPage("CodeMachinesPage", () =>
	import("./CodeMachinesPage.ts").then((module) => module.CodeMachinesPage),
)
export const CodePullsPage = lazyPage("CodePullsPage", () =>
	import("./CodePullsPage.ts").then((module) => module.CodePullsPage),
)
export const PullPage = lazyPage("PullPage", () =>
	import("./PullPage.ts").then((module) => module.PullPage),
)
export const CodeChangesPage = lazyPage("CodeChangesPage", () =>
	import("./CodeChangesPage.ts").then((module) => module.CodeChangesPage),
)
export const UsagePage = lazyPage("UsagePage", () =>
	import("./UsagePage.ts").then((module) => module.UsagePage),
)
export const CyclesPage = lazyPage("CyclesPage", () =>
	import("./CyclesPage.ts").then((module) => module.CyclesPage),
)
export const CyclePage = lazyPage("CyclePage", () =>
	import("./CyclePage.ts").then((module) => module.CyclePage),
)
export const DashboardsPage = lazyPage("DashboardsPage", () =>
	import("./DashboardsPage.ts").then((module) => module.DashboardsPage),
)
export const ProjectPage = lazyPage("ProjectPage", () =>
	import("./ProjectPage.ts").then((module) => module.ProjectPage),
)
export const DocPage = lazyPage("DocPage", () =>
	import("./DocPage.ts").then((module) => module.DocPage),
)
export const DocsPage = lazyPage("DocsPage", () =>
	import("./DocsPage.ts").then((module) => module.DocsPage),
)
export const BotHome = lazyPage("BotHome", () =>
	import("./bots/Bot.ts").then((module) => module.BotHome),
)
export const BotChatPage = lazyPage("BotChatPage", () =>
	import("./bots/ChatPage.ts").then((module) => module.BotChatPage),
)
export const Skills = lazyPage("Skills", () =>
	import("./bots/Skills.ts").then((module) => module.Skills),
)
export const SharedNotes = lazyPage("SharedNotes", () =>
	import("./bots/SharedNotes.ts").then((module) => module.SharedNotes),
)
export const Yours = lazyPage("Yours", () =>
	import("./bots/Yours.ts").then((module) => module.Yours),
)
export const BotsLanding = lazyPage("BotsLanding", () =>
	import("./bots/Landing.ts").then((module) => module.Landing),
)
export const BotsPage = lazyPage("BotsPage", () =>
	import("./BotsPage.ts").then((module) => module.BotsPage),
)
export const InboxPage = lazyPage("InboxPage", () =>
	import("./InboxPage.ts").then((module) => module.InboxPage),
)
export const ProjectDocs = lazyPage("ProjectDocs", () =>
	import("./ProjectDocs.ts").then((module) => module.ProjectDocs),
)

export const IssuePage = lazyPage("IssuePage", () =>
	import("./IssuePage.ts").then((module) => module.IssuePage),
)

export const BotSettings = lazyPage("BotSettings", () =>
	import("./bots/BotSettings.ts").then((module) => module.BotSettings),
)
export const BotActivity = lazyPage("BotActivity", () =>
	import("./bots/Activity.ts").then((module) => module.BotActivity),
)
export const BotsFiles = lazyPage("BotsFiles", () =>
	import("./bots/Library.ts").then((module) => module.BotsFiles),
)
export const BotGroupPage = lazyPage("BotGroupPage", () =>
	import("./bots/GroupPage.ts").then((module) => module.BotGroupPage),
)

type RouteOf<Tag extends (typeof AppRoute.Type)["_tag"]> = Extract<
	typeof AppRoute.Type,
	{ readonly _tag: Tag }
>

export const issuesProps = ({ search }: RouteOf<"Issues">) => ({
	project: null,
	list: "all" as const,
	layout: search.view ?? ("list" as const),
	chosen: chosenOf(search),
})

export const myIssuesProps = ({ search }: RouteOf<"MyIssues">) => ({
	project: null,
	list: "mine" as const,
	mine: search.tab ?? ("assigned" as const),
	layout: search.view ?? ("list" as const),
	chosen: chosenOf(search),
})

export const projectIssuesProps = ({ params, search }: RouteOf<"ProjectIssues">) => ({
	project: params.id,
	list: "all" as const,
	layout: search.view ?? ("list" as const),
	chosen: chosenOf(search),
})

export const issueProps = (key: string) => ({
	number: numberOfKey(key) ?? null,
	// the letters of the key it was opened by: the page says whether the workspace has had them
	...(prefixOfKey(key) === undefined ? {} : { prefix: prefixOfKey(key) }),
})

/** `site` is where the app is served, which the app alone knows. */
export const docProps = ({ params }: RouteOf<"Doc">, site: string) => ({ id: params.id, site })

export const channelProps = ({ params, search }: RouteOf<"Channel">) => ({
	id: params.id,
	thread: search.thread ?? null,
})
