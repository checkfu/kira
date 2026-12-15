import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"
import { KeptTab, ProjectTab } from "./routes.ts"
import { OPEN, Shelf, SHUT } from "./Sidebar.ts"

// What this browser keeps for the sidebar's Favorites: whether the section is folded, and the tab
// each project was last open on, which its favorite goes back to. With nothing kept the section is
// open and each project opens on its Overview.

/** The tab each project was last open on, by the project's id. */
export const TabsKept = Schema.Record(Schema.String, KeptTab)
export type TabsKept = typeof TabsKept.Type

const TABS: KeptValue<TabsKept, TabsKept> = {
	key: "project-tabs",
	where: "browser",
	as: Schema.fromJsonString(TabsKept),
	otherwise: {},
}

const FOLD: KeptValue<"shut" | "open", "open"> = {
	key: "favorites-fold",
	where: "browser",
	as: Schema.Literals(["shut", "open"]),
	otherwise: "open",
}

/** Reads what this browser kept, as the sidebar is drawn. */
export class ReadFavorites extends AppCommand.Service<ReadFavorites>()("kira/Favorites/Read", {
	args: {},
	success: Schema.Struct({ shelf: Shelf, tabs: TabsKept }),
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) => () =>
				Effect.all({
					shelf: Effect.map(store.read(FOLD), (fold) => (fold === "shut" ? SHUT : OPEN)),
					tabs: store.read(TABS),
				}),
		),
	)
}

/** Keeps the section folded, or open. */
export class KeepFold extends AppCommand.Service<KeepFold>()("favorites/KeepFold", {
	args: { shelf: Shelf },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ shelf }) =>
					store.keep(FOLD, shelf._tag === "Shut" ? "shut" : "open"),
		),
	)
}

/** Keeps the tab a project is open on, beside the others' as another window may have left them. */
export class KeepTab extends AppCommand.Service<KeepTab>()("favorites/KeepTab", {
	args: { project: Schema.String, tab: ProjectTab },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ project, tab }) =>
					Effect.flatMap(store.read(TABS), (tabs) => store.keep(TABS, { ...tabs, [project]: tab })),
		),
	)
}
