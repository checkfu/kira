import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Opening, OpenDesignFile, ReadDesignFile } from "../kira/DesignOpen.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { FileSummary } from "./OpenedAs.ts"

// A design file saved from another app, picked or dropped on the list of designs: what is in it, the
// pages to open, and how far it has got. Nothing is made before its person says so, and closing this
// while it is under way stops it.

const Picked = Schema.instanceOf(globalThis.File)

const OpenFileMessage = UiSchema.TaggedEnum({
	Read: { summary: FileSummary },
	Refused: { reason: Schema.String },
	Toggled: { page: Schema.String, on: Schema.Boolean },
	PressedOpen: {},
	Heard: { opening: Opening },
	Closed: {},
})

export const OpenFileEvents = UiSchema.TaggedEnum({
	Closed: {},
	/** new designs were made of it */
	Opened: { ids: Schema.Array(Schema.String) },
})

const Step = UiSchema.TaggedEnum({
	Reading: {},
	Choosing: { summary: FileSummary, pages: Schema.Array(Schema.String) },
	Opening: { said: Schema.String, part: Schema.Finite },
	Refused: { reason: Schema.String },
})

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md },
	said: { margin: 0, color: color.muted, fontSize: font.base, lineHeight: 1.5 },
	pages: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		maxHeight: 280,
		overflowY: "auto",
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	page: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 },
	count: {
		flexShrink: 0,
		color: color.muted,
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
	},
	bar: { height: 6, borderRadius: 999, backgroundColor: color.hover, overflow: "hidden" },
	fill: (width: string) => ({
		width,
		height: "100%",
		borderRadius: 999,
		backgroundColor: color.accent,
	}),
})

/** A file's name with no ending, as what is made of it is called. */
const nameOf = (file: string): string => file.replace(/\.[a-z0-9]{1,8}$/iu, "").trim() || "Untitled"

const counted = (count: number, one: string) =>
	`${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`

/** What opening these pages comes to, before it is done. */
const comesTo = (summary: FileSummary, picked: ReadonlyArray<string>): string => {
	const pages = summary.pages.filter((page) => picked.includes(page.id))
	const fills = pages.reduce((sum, page) => sum + page.fills, 0)
	return pages.length === 0
		? "Pick a page to open."
		: fills > 1
			? "If this is more than one design holds, it opens as several, and an instance whose component is in another of them comes as plain layers."
			: "This opens as one new design."
}

export const OpenFile = Html.component({
	name: "OpenDesignFile",
	props: Schema.Struct({ file: Picked }),
	model: Schema.Struct({ step: Step }),
	message: OpenFileMessage,
	events: OpenFileEvents,
}).make({
	init: ($) =>
		$.set({ step: Step.Reading() }).run(
			ReadDesignFile.make({ file: $.props.file }).pipe(
				Command.match({
					onSuccess: (summary) => OpenFileMessage.Read({ summary }),
					onFailure: (reason) => OpenFileMessage.Refused({ reason }),
				}),
			),
		),
	update: ($, message) =>
		OpenFileMessage.match(message, {
			Read: ({ summary }) =>
				$.evolve({
					step: Step.Choosing({
						summary,
						// a page with nothing on it divides a list of them, and is no page of a design
						pages: summary.pages.flatMap((page) => (page.layers === 0 ? [] : [page.id])),
					}),
				}),
			Refused: ({ reason }) => $.evolve({ step: Step.Refused({ reason }) }),
			Toggled: ({ page, on }) => {
				const { step } = $.model
				return step._tag === "Choosing"
					? $.evolve({
							step: {
								...step,
								pages: on ? [...step.pages, page] : step.pages.filter((each) => each !== page),
							},
						})
					: $.model
			},
			PressedOpen: () => {
				const { step } = $.model
				return step._tag !== "Choosing" || step.pages.length === 0
					? $.model
					: $.evolve({ step: Step.Opening({ said: "Reading the file", part: 0 }) }).run(
							OpenDesignFile.make({
								file: $.props.file,
								title: nameOf($.props.file.name),
								pages: step.pages,
							}).pipe(
								Command.match({
									onSuccess: (opening) => OpenFileMessage.Heard({ opening }),
									onFailure: (reason) => OpenFileMessage.Refused({ reason }),
								}),
							),
						)
			},
			Heard: ({ opening }) =>
				Opening.match(opening, {
					Going: ({ said, part }) => $.evolve({ step: Step.Opening({ said, part }) }),
					Opened: ({ ids }) => $.emit(OpenFileEvents.Opened({ ids })),
				}),
			// its component goes with it, and what is under way stops
			Closed: () => $.emit(OpenFileEvents.Closed()),
		}),
	view: (h, { step }) =>
		Dialog(h, {
			key: "open-file",
			open: true,
			size: "sm",
			title: `Open ${h.props.file.name}`,
			onOpenChange: (open) => (open ? undefined : OpenFileMessage.Closed()),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.body)).children(
					step._tag === "Reading" &&
						h.p.attrs({ role: "status", ...sx(styles.said) }).children("Reading the file…"),
					step._tag === "Refused" && InlineNotice(h, { tone: "danger", text: step.reason }),
					step._tag === "Choosing" && [
						h.ul.attrs({ "aria-label": "Pages", ...sx(styles.pages) }).children(
							step.summary.pages.map((page) =>
								h.li
									.key(page.id)
									.attrs(sx(styles.page))
									.children(
										Checkbox(h, {
											key: page.id,
											checked: step.pages.includes(page.id),
											disabled: page.layers === 0,
											label: page.name === "" ? "Page" : page.name,
											onToggle: (on) => OpenFileMessage.Toggled({ page: page.id, on }),
										}),
										h.span.attrs(sx(styles.count)).children(counted(page.layers, "layer")),
									),
							),
						),
						h.p.attrs(sx(styles.said)).children(comesTo(step.summary, step.pages)),
						step.summary.fonts.length > 0 &&
							h.p
								.attrs(sx(styles.said))
								.children(
									`Its fonts are ${step.summary.fonts.join(", ")}. Those that are free to use come with it.`,
								),
						h.p
							.attrs(sx(styles.said))
							.children(
								"Links between frames, masks with soft edges and dashes come only in part, or not at all. A comment on the design says what was left out.",
							),
					],
					step._tag === "Opening" && [
						h.p.attrs({ role: "status", ...sx(styles.said) }).children(`${step.said}…`),
						h.div
							.attrs({
								role: "progressbar",
								"aria-label": "Opening the file",
								"aria-valuemin": "0",
								"aria-valuemax": "100",
								"aria-valuenow": String(Math.round(step.part * 100)),
								...sx(styles.bar),
							})
							.children(h.div.attrs(sx(styles.fill(`${Math.round(step.part * 100)}%`)))),
					],
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", OpenFileMessage.Closed())
					.children(step._tag === "Refused" ? "Close" : "Cancel"),
				step._tag !== "Refused" &&
					Button(h, { size: "sm" })
						.disabled(step._tag !== "Choosing" || step.pages.length === 0)
						.on("click", OpenFileMessage.PressedOpen())
						.children(step._tag === "Opening" ? "Opening…" : "Open"),
			],
		}),
})
