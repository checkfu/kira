import * as stylex from "@stylexjs/stylex"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import type { Deploy } from "@kira/board/Deploys"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { ageOf } from "./Code.ts"
import { LIST_ROW } from "./Density.ts"
import { DeploysOf, NOT_LOADED, readFailed } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The deploys of the team's Workers, as Kira saw each version start to serve calls: newest
// first, numbered per Worker. A deploy's tag and message are whoever ran it's words, shown as
// plain text. Nothing here is changed: a deploy is a mirror of what ran.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "worker", label: "Worker", kind: "text", readOnly: "The Worker it is a deploy of" },
	{
		key: "sha",
		label: "Commit",
		kind: "text",
		empty: "No commit",
		readOnly: "The commit its deploy named",
	},
	{
		key: "seen",
		label: "First seen",
		kind: "text",
		readOnly: "When Kira first saw it serve a call",
	},
	{
		key: "serving",
		label: "Serving",
		kind: "text",
		empty: "",
		readOnly: "Whether it serves calls now",
	},
]

const itemOf = (deploy: Deploy, now: number | null): Item => ({
	id: deploy.id,
	title: `Deploy ${deploy.number}`,
	note: deploy.message || deploy.tag || deploy.version,
	values: {
		worker: deploy.worker,
		sha: deploy.sha === null ? null : deploy.sha.slice(0, 7),
		seen: ageOf(deploy.firstSeen, now),
		serving: deploy.current ? "Now" : null,
	},
})

/** The deploys, newest first. */
export const DeploysPage = Html.component({
	name: "DeploysPage",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { deploys: { query: DeploysOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Deploys")],
	view: keptDrawn((h) => {
		const now = nowOf(h)
		const failed = readFailed(h.queries.deploys)
		const deploys = AsyncResult.getOrElse(h.queries.deploys, () => [])
		return Page(
			h,
			{ trail: [{ label: "Deploys" }] },
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Deploys",
						heads: "Deploy",
						records: deploys.map((deploy) => itemOf(deploy, now)),
						loading: AsyncResult.isInitial(h.queries.deploys),
						fields: FIELDS,
						// a commit is read from what whoever deployed wrote: a deploy made without a tag or a
						// message naming one has none, so the column shows only when a deploy has one
						columns: [
							{ key: "worker" },
							...(deploys.some((deploy) => deploy.sha !== null) ? [{ key: "sha" }] : []),
							{ key: "seen" },
							{ key: "serving" },
						],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "deploy", other: "deploys" },
						empty: failed
							? { title: "Couldn't load the deploys", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No deploys seen yet",
									hint: "A Worker that names Kira's collector as a tail consumer shows its deploys here as they start to serve.",
									art: "statuses",
								},
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "the deploys" } })
							: null,
					},
				}),
			),
		)
	}),
})
