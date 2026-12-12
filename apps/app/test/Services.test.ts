import type { Layer } from "effect"
import type { Component, Router } from "effect/ui"
import { describe, it } from "vitest"
import type { AgentsPage } from "../src/AgentsPage.ts"
import type { ChatPage } from "../src/ChatPage.ts"
import type { ChatSidebar } from "../src/ChatSidebar.ts"
import type { CodeHome } from "../src/CodeHomePage.ts"
import type { CodeMachinesPage } from "../src/CodeMachinesPage.ts"
import type { CodeSidebar } from "../src/CodeSidebar.ts"
import type { CodeTerminalPage } from "../src/CodeTerminalPage.ts"
import type { DocPage } from "../src/DocPage.ts"
import type { DocsPage } from "../src/DocsPage.ts"
import type { DocsSidebar } from "../src/DocsSidebar.ts"
import type { InboxCount, InboxDot } from "../src/InboxCount.ts"
import type { InboxPage } from "../src/InboxPage.ts"
import type { InboxSubject } from "../src/InboxSubject.ts"
import type { IssuePage } from "../src/IssuePage.ts"
import type { IssuesPage } from "../src/IssuesPage.ts"
import type { LiveIssues } from "../src/LiveIssues.ts"
import type { ProjectPage } from "../src/ProjectPage.ts"
import type { ProjectsPage } from "../src/ProjectsPage.ts"
import type { ProjectUpdates } from "../src/ProjectUpdates.ts"
import type { SavedViewPage } from "../src/SavedViewPage.ts"
import type { SavedViewLinks } from "../src/SavedViews.ts"
import type { Search } from "../src/Search.ts"
import type { Services } from "../src/services.ts"
import type { Settings } from "../src/Settings.ts"
import type { StarredLinks } from "../src/Stars.ts"
import type { TriageCount } from "../src/TriageCount.ts"
import type { UndoKey } from "../src/UndoKey.ts"
import type { PickFiles } from "../src/ui/uicontext/components/FilePicker.core.ts"
import type { ForMembers, Welcome } from "../src/Welcome.ts"

// The app's root hides what its screens need behind the frame's own types, so nothing there
// says when a screen asks for a service the app never provides: it would fail when the screen
// is opened. This says it at compile time instead, for every piece the shell draws.

type NeedsOf<C> =
	C extends Component.Component<
		infer _Name,
		infer _Props,
		infer _Model,
		infer _Message,
		infer _Events,
		infer Needs,
		infer _Elements,
		infer _Queries,
		infer _Shares
	>
		? Needs
		: never

type Screens =
	| typeof AgentsPage
	| typeof ChatPage
	| typeof ChatSidebar
	| typeof CodeHome
	| typeof CodeMachinesPage
	| typeof CodeSidebar
	| typeof CodeTerminalPage
	| typeof DocPage
	| typeof DocsPage
	| typeof DocsSidebar
	| typeof ForMembers
	| typeof InboxCount
	| typeof InboxDot
	| typeof InboxPage
	| typeof InboxSubject
	| typeof IssuePage
	| typeof IssuesPage
	| typeof LiveIssues
	| typeof ProjectPage
	| typeof ProjectsPage
	| typeof ProjectUpdates
	| typeof SavedViewLinks
	| typeof SavedViewPage
	| typeof Search
	| typeof Settings
	| typeof StarredLinks
	| typeof TriageCount
	| typeof UndoKey
	| typeof Welcome

/** What the browser's host gives every app: the router's commands, and what a provider above shares. */
type FromTheHost =
	| Router.Push
	| Router.Replace
	| Router.PatchSearch
	| Router.Back
	| Router.Forward
	| Router.Load
	| Router.Retry
	| Router.Router
	| Component.Shared.Any

/**
 * Asked for by a piece only on a phone: the files list opens the system's pickers there, and in
 * a browser it takes a drop, a paste or the browser's own file field, so nothing sends it here.
 */
type OnlyOnAPhone = PickFiles

/** What a screen asks for that nothing provides. Never, or this file does not compile. */
type Missing = Exclude<
	NeedsOf<Screens>,
	Layer.Success<typeof Services> | FromTheHost | OnlyOnAPhone
>

const nothingMissing: [Missing] extends [never] ? true : [Missing] = true
describe("the app's services", () => {
	it("cover everything every screen asks for", () => {
		// the check is the line above: it is the compiler's, and this test only names it
		void nothingMissing
	})
})
