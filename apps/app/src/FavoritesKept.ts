import { Command } from "effect/ui"
import { Effect, Option, Schema } from "effect"
import { KeptTab, ProjectTab } from "./routes.ts"
import { OPEN, Shelf, SHUT } from "./Sidebar.ts"

// What this browser keeps for the sidebar's Favorites: whether the section is folded, and the tab
// each project was last open on, which its favorite goes back to. A browser that refuses storage
// starts with the section open and each project on its Overview, and the page holds what is done.

const FOLD_KEY = "favorites-fold"
const TABS_KEY = "project-tabs"

/** The tab each project was last open on, by the project's id. */
export const TabsKept = Schema.Record(Schema.String, KeptTab)
export type TabsKept = typeof TabsKept.Type

const decodeTabs = Schema.decodeUnknownOption(Schema.fromJsonString(TabsKept))
const readTabs = (): TabsKept =>
	Option.getOrElse(decodeTabs(localStorage.getItem(TABS_KEY)), (): TabsKept => ({}))

/** Reads what this browser kept, as the sidebar is drawn. */
export class ReadFavorites extends Command.Service<ReadFavorites>()("kira/Favorites/Read", {
	args: {},
	success: Schema.Struct({ shelf: Shelf, tabs: TabsKept }),
}) {
	static readonly layer = this.toLayer(() =>
		Effect.sync(() => {
			try {
				return {
					shelf: localStorage.getItem(FOLD_KEY) === "shut" ? SHUT : OPEN,
					tabs: readTabs(),
				}
			} catch {
				return { shelf: OPEN, tabs: {} }
			}
		}),
	)
}

/** Keeps the section folded, or open. */
export const KeepFold = Command.make(
	"favorites/KeepFold",
	{ args: { shelf: Shelf } },
	({ shelf }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(FOLD_KEY, shelf._tag === "Shut" ? "shut" : "open")
			} catch {
				// private browsing: the fold holds on this page
			}
		}),
)

/** Keeps the tab a project is open on, beside the others' as another window may have left them. */
export const KeepTab = Command.make(
	"favorites/KeepTab",
	{ args: { project: Schema.String, tab: ProjectTab } },
	({ project, tab }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(TABS_KEY, JSON.stringify({ ...readTabs(), [project]: tab }))
			} catch {
				// private browsing: the tab holds on this page
			}
		}),
)
