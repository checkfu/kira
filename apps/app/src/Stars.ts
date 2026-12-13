import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Starred } from "@kira/board/Stars"
import { StarType } from "@kira/board/Stars"
import { recordToggle } from "./RecordPage.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import { GetMe, prefixShown, SetStar, StarsOf, settledAs } from "./Kira.ts"
import { projectStatusField } from "./ProjectPickers.ts"
import { docHref, projectHref, issueHref } from "./routes.ts"
import { issueKey } from "./Issue.ts"
import { statusField } from "./fields.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"

const starredOf = (stars: AsyncResult.AsyncResult<ReadonlyArray<Starred>, unknown>) =>
	Option.getOrElse(AsyncResult.value(stars), (): ReadonlyArray<Starred> => [])

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: 2, marginBlockStart: 16 },
	heading: {
		margin: 0,
		height: 24,
		paddingInline: 8,
		display: "flex",
		alignItems: "center",
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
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
	label: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

export const StarButtonMessage = UiSchema.TaggedEnum({
	Clicked: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The star on a record's page: on, it lists the record in the person's sidebar. */
export const StarButton = Html.component({
	name: "StarButton",
	props: Schema.Struct({ type: StarType, id: Schema.String }),
	model: Schema.Struct({}),
	message: StarButtonMessage,
	queries: { stars: { query: StarsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($, message) =>
		StarButtonMessage.match(message, {
			Clicked: ({ on }) =>
				$.run(
					SetStar.make({ type: $.props.type, id: $.props.id, on }).pipe(
						settledAs((reason) => StarButtonMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							showToast({ id: `star:${$.props.id}`, title: reason, variant: "danger" }),
						),
		}),
	view: (h) => {
		const { type, id } = h.props
		const on = starredOf(h.queries.stars).some((star) => star.type === type && star.id === id)
		return recordToggle(
			h,
			{
				icon: "star",
				on,
				label: on ? "Unstar" : "Star",
				title: on ? "Starred: in your sidebar" : "Star: list it in your sidebar",
				tone: "warning",
				filled: true,
			},
			StarButtonMessage.Clicked({ on: !on }),
		)
	},
})

/**
 * The person's starred records in their Home sidebar: starred projects
 * under Projects, anything else under Favorites. Each part shows only
 * when it has something in it.
 */
export const StarredLinks = Html.component({
	name: "StarredLinks",
	props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: {
		stars: { query: StarsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const prefix = prefixShown(h.queries.me)
		const stars = starredOf(h.queries.stars).filter((star) => !star.archived)
		const linkOf = (star: Starred) => {
			const { number } = star
			const href =
				star.type === "doc"
					? docHref(star.id)
					: number === null
						? projectHref(star.id)
						: issueHref(prefix, { number, title: star.title })
			// a status mark from the record's own status field, a ring for either type; a doc has none
			const glyph =
				star.type === "doc"
					? undefined
					: (star.type === "project" ? projectStatusField : statusField).options?.find(
							(option) => option.value === star.status,
						)?.glyph
			const current = h.props.current === href
			return h.a
				.key(`${star.type}:${star.id}`)
				.attrs({
					href,
					"aria-current": current ? "page" : undefined,
					title: number === null ? star.title : `${issueKey(prefix, { number })} ${star.title}`,
					...sx(styles.link, current && styles.current),
				})
				.children(
					star.type === "doc"
						? FrameIcon(h, "doc", 14)
						: glyph === undefined
							? null
							: GlyphView(h, glyph, 14),
					h.span.attrs(sx(styles.label)).children(star.title || "Untitled"),
				)
		}
		const part = (name: string, these: ReadonlyArray<Starred>) =>
			these.length > 0 &&
			h.section
				.attrs({ "aria-label": name, ...sx(styles.section) })
				.children(h.h3.attrs(sx(styles.heading)).children(name), ...these.map(linkOf))
		if (AsyncResult.isFailure(h.queries.stars)) {
			return h.section
				.attrs({ "aria-label": "Favorites", ...sx(styles.section) })
				.children(
					h.h3.attrs(sx(styles.heading)).children("Favorites"),
					NotLoaded(h, { key: "not-loaded", props: { what: "your stars" } }),
				)
		}
		return h.div.children(
			part(
				"Projects",
				stars.filter((star) => star.type === "project"),
			),
			part(
				"Favorites",
				stars.filter((star) => star.type !== "project"),
			),
		)
	},
})
