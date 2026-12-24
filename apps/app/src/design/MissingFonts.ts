import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FontsFrom, GoogleFonts } from "../kira/DesignFonts.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { FontField } from "./FontField.ts"
import { FONT_FILES } from "./Fonts.ts"
import { notInstalled } from "./InstalledFonts.ts"
import { side } from "./SideRows.ts"

// The fonts a design names that neither it nor this computer has, at the top of its fonts: their
// words are drawn in another font, as wide as that one makes them. Each can be brought to the
// design, replaced everywhere, or traced to the layers that use it.

const Family = Schema.Struct({ family: Schema.String, layers: Schema.Array(Schema.String) })

const MissingFontsMessage = UiSchema.TaggedEnum({
	Measured: { away: Schema.Array(Schema.String) },
	Picked: { family: Schema.String, value: Schema.String },
	ChoseFiles: { files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	Found: { layers: Schema.Array(Schema.String) },
	Replaced: { family: Schema.String, stack: Schema.String },
	Wanted: { family: Schema.String, from: FontsFrom },
	Idle: {},
})

const MissingFontsEvents = UiSchema.TaggedEnum({
	/** the layers set in one are to be picked */
	PickedLayers: { layers: Schema.Array(Schema.String) },
	/** its files were picked, to be carried */
	PickedFiles: { files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** a font is to be brought to the design, and take the place of `replaces` where it is another */
	Wanted: { from: FontsFrom, replaces: Schema.optional(Schema.String) },
	/** everything set in one is to be set in this stack */
	Replaced: { family: Schema.String, stack: Schema.String },
})

const Files = Html.ref("MissingFonts.files", "input")

const styles = stylex.create({
	all: { display: "flex", flexDirection: "column", gap: 2 },
	said: { margin: 0, paddingInline: 8, color: color.muted, lineHeight: 1.5 },
	row: { display: "flex", alignItems: "center", gap: 4, minHeight: 28, paddingInlineStart: 8 },
	name: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	// under the name, its words in line with it: the buttons keep their padding outside
	asked: { display: "flex", marginInlineStart: -10 },
})

const layersSaid = (count: number) => `${count} ${count === 1 ? "layer" : "layers"}`

export const MissingFonts = Html.component({
	name: "MissingFonts",
	props: Schema.Struct({
		/** what the design names and doesn't carry */
		fonts: Schema.Array(Family),
		carried: Schema.Array(Schema.String),
		locked: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** those this computer doesn't have either; nothing is said until it has been asked */
		away: Schema.Array(Schema.String),
	}),
	message: MissingFontsMessage,
	events: MissingFontsEvents,
	queries: {
		google: {
			query: GoogleFonts,
			args: ({ model, props }) => (model.away.length > 0 && !props.locked ? {} : undefined),
		},
	},
	restore: false,
}).make({
	init: () => ({ away: [] }),
	subscriptions: ($) => {
		const families = $.props.fonts.map(({ family }) => family)
		return [
			Subscription.make("measured", families.join(), () =>
				Stream.fromEffect(notInstalled(families)).pipe(
					Stream.map((away) => MissingFontsMessage.Measured({ away })),
				),
			),
		]
	},
	update: ($, message) =>
		MissingFontsMessage.match(message, {
			Measured: ({ away }) => $.evolve({ away }),
			Picked: ({ family, value }) =>
				value === "files"
					? $.evolve({}).run(HtmlCommand.showPicker(Files, () => MissingFontsMessage.Idle()))
					: $.evolve({}).emit(MissingFontsEvents.Wanted({ from: FontsFrom.Google({ family }) })),
			ChoseFiles: ({ files }) => $.evolve({}).emit(MissingFontsEvents.PickedFiles({ files })),
			Found: ({ layers }) => $.evolve({}).emit(MissingFontsEvents.PickedLayers({ layers })),
			Replaced: ({ family, stack }) =>
				$.evolve({}).emit(MissingFontsEvents.Replaced({ family, stack })),
			Wanted: ({ family, from }) =>
				$.evolve({}).emit(MissingFontsEvents.Wanted({ from, replaces: family })),
			Idle: () => $.model,
		}),
	view: (h, model) => {
		const { fonts, carried, locked } = h.props
		const away = fonts.filter(({ family }) => model.away.includes(family))
		if (away.length === 0) {
			return h.div
		}
		const google = Option.getOrElse(AsyncResult.value(h.queries.google), () => [])
		return h.div
			.attrs({ role: "group", "aria-label": "Missing fonts", ...sx(styles.all) })
			.children(
				h.p
					.attrs(sx(styles.said))
					.children(
						away.length === 1
							? "1 font is missing on this computer"
							: `${away.length} fonts are missing on this computer`,
					),
				h.input
					.key("files")
					.ref(Files)
					.attrs({
						type: "file",
						multiple: "",
						accept: FONT_FILES,
						tabindex: "-1",
						"aria-label": "Add a missing font's files",
						...sx(visuallyHidden),
					})
					.value("")
					.on("change", ({ files }) =>
						files.length === 0 ? undefined : MissingFontsMessage.ChoseFiles({ files: [...files] }),
					),
				...away.map(({ family, layers }) => {
					const free = google.find((each) => each.toLowerCase() === family.toLowerCase())
					return h.div.key(family).children(
						h.div.attrs(sx(styles.row)).children(
							h.span.attrs({ title: family, ...sx(styles.name) }).children(family),
							!locked &&
								Menu(h, {
									key: `add:${family}`,
									props: {
										label: `Add ${family} to the design`,
										iconOnly: true,
										icon: "plus",
										emphasis: "ghost",
										quiet: true,
										size: "xs",
										align: "end",
										entries: [
											...(free === undefined
												? []
												: [
														{ _tag: "Item" as const, value: "google", label: "Add it from Google" },
													]),
											{ _tag: "Item", value: "files", label: "Add its files…" },
										],
									},
									onEmit: only({
										RequestedPick: ({ value }) =>
											MissingFontsMessage.Picked({ family: free ?? family, value }),
									}),
								}),
						),
						h.div.attrs(sx(styles.row)).children(
							h.div.attrs(sx(styles.asked)).children(
								layers.length > 0 &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({
											"aria-label": `Select the ${layersSaid(layers.length)} in ${family}`,
											title: "Select them",
										})
										.on("click", MissingFontsMessage.Found({ layers }))
										.children(layersSaid(layers.length)),
								!locked &&
									FontField(h, {
										key: `replace:${family}`,
										props: { value: "", drawn: "", carried, locked, replaces: family },
										onEmit: {
											Used: ({ stack }) => MissingFontsMessage.Replaced({ family, stack }),
											WantedGoogle: ({ family: wanted }) =>
												MissingFontsMessage.Wanted({
													family,
													from: FontsFrom.Google({ family: wanted }),
												}),
											WantedComputer: ({ family: wanted }) =>
												MissingFontsMessage.Wanted({
													family,
													from: FontsFrom.Computer({ family: wanted }),
												}),
										},
									}),
							),
						),
					)
				}),
			)
	},
})
