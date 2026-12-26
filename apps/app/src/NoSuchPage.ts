import * as stylex from "@stylexjs/stylex"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import {
	AppRoute,
	automationsHref,
	codeHref,
	codePullsHref,
	cyclesHref,
	dashboardsHref,
	designsHref,
	docsHref,
	whiteboardsHref,
	botsYoursHref,
} from "./routes.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	page: { display: "grid", gridTemplateRows: "auto minmax(0, 1fr)", height: "100%", minHeight: 0 },
	title: { margin: 0, padding: space.lg, fontSize: font.base },
})

/** Where the way back goes: the app the missing thing lived in, the issues where that isn't known. */
const WAY_BACK = {
	session: { label: "Go to Code", href: codeHref() },
	run: { label: "Go to Automations", href: automationsHref() },
	import: {
		label: "Go to Import",
		href: AppRoute.SettingsSection.href({ params: { section: "import" } }),
	},
	project: { label: "Go to Projects", href: AppRoute.Projects.href() },
	cycle: { label: "Go to Cycles", href: cyclesHref() },
	doc: { label: "Go to Docs", href: docsHref() },
	table: { label: "Go to Docs", href: docsHref() },
	// a table's rows are listed with the docs, where their tables are
	row: { label: "Go to Docs", href: docsHref() },
	dashboard: { label: "Go to Dashboards", href: dashboardsHref("dashboards") },
	view: { label: "Go to Views", href: dashboardsHref() },
	design: { label: "Go to Designs", href: designsHref() },
	whiteboard: { label: "Go to Whiteboards", href: whiteboardsHref() },
	bot: { label: "Go to Bots", href: botsYoursHref() },
	"project in Code": { label: "Go to Code", href: codeHref() },
	"pull request": { label: "Go to Pull requests", href: codePullsHref() },
	automation: { label: "Go to Automations", href: automationsHref() },
}

const ISSUES = { label: "Go to Issues", href: AppRoute.Issues.href() }

const wayBack = (what: string | undefined) =>
	Object.entries(WAY_BACK).find(([name]) => name === what)?.[1] ?? ISSUES

/**
 * An address nothing answers: a link someone mistyped, or to something that is gone. It says so,
 * says why that happens, and gives one way back; the tab says it too, so a person with many tabs
 * can tell which one went nowhere.
 */
export const NoSuchPage = Html.component({
	name: "NoSuchPage",
	props: Schema.Struct({
		/** what the address was for, when it is known: "view". A page otherwise. */
		what: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Page not found")],
	view: (h) => {
		const back = wayBack(h.props.what)
		return h.div.attrs(sx(styles.page)).children(
			h.h1.attrs(sx(styles.title)).children("Page not found"),
			EmptyState(h, {
				title: `There's no such ${h.props.what ?? "page"}`,
				hint: "Its address may be wrong, or what was here was removed for good.",
				actions: ButtonLink(h, back.href, { size: "sm" }).children(back.label),
				placement: "page",
			}),
		)
	},
})
