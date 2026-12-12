import * as stylex from "@stylexjs/stylex"
import { Effect } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"

// Present: a page's top frames over the whole window, one at a time.

const styles = stylex.create({
	// the presentation covers the whole window, its bar above the frame shown
	present: {
		position: "fixed",
		inset: 0,
		zIndex: 50,
		display: "flex",
		flexDirection: "column",
		backgroundColor: "#0b0b0c",
		outline: "none",
	},
	bar: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		paddingBlock: 8,
		paddingInline: 16,
		color: "#e4e4e7",
		fontSize: 13,
		borderBottom: "1px solid rgb(255 255 255 / 0.08)",
	},
	name: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	frame: { flex: 1, width: "100%", borderWidth: 0, backgroundColor: "#0b0b0c" },
})

/** What takes the keys as it opens: the presentation, so its arrows and Escape are heard. */
const FocusHere = Mount.make("Present.FocusHere", {}, (node: HTMLElement) =>
	Effect.sync(() => node.focus({ preventScroll: true })).pipe(Effect.as(Component.noop)),
)

/**
 * A frame as a page of its own, to present: the engine's HTML of it, defining the file's
 * tokens, on a dark ground, with the rules that load the fonts the file carries (`faces`, as
 * the engine writes them). Shown in a frame that may load this file's pictures and fonts but
 * runs no script, so what is drawn is only ever looked at.
 */
export const presented = (html: string, faces = "") =>
	`<!doctype html><html><head><meta charset="utf-8"><style>` +
	`html,body{margin:0}body{background:#0b0b0c;display:flex;justify-content:center;` +
	`align-items:flex-start;padding:40px 16px;min-height:100vh;box-sizing:border-box;` +
	// what the canvas draws on: words with no font of their own read as they do there
	`font-family:Inter,system-ui,sans-serif;color:#111111}` +
	`[hidden]{display:none!important}${faces}</style></head><body>${html}</body></html>`

/** The frame shown after stepping by `by` from `at`, kept among the `count` there are. */
export const stepped = (at: number, by: number, count: number) =>
	Math.min(count - 1, Math.max(0, at + by))

/** Where a key takes the presentation: another frame, null when it ends, undefined when the key does nothing. */
export const presentKey = (at: number, key: string, count: number): number | null | undefined => {
	if (key === "Escape") {
		return null
	}
	const by =
		key === "ArrowRight" || key === "ArrowDown" || key === " " || key === "PageDown"
			? 1
			: key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp"
				? -1
				: 0
	return by === 0 ? undefined : stepped(at, by, count)
}

/** The presentation: a bar naming the frame and where it is among them, over the frame drawn. */
export const Present = <M>(
	h: Html.H<M>,
	options: {
		/** the design's title, which names the dialog */
		readonly title: string
		readonly frame: { readonly id: string; readonly label: string }
		/** the frame's place among the page's top frames, from 0 */
		readonly at: number
		readonly count: number
		/** the frame's HTML, with the file's tokens defined */
		readonly html: string
		/** the rules that load the file's fonts */
		readonly faces: string
		readonly to: {
			readonly stepped: (by: number) => M
			readonly closed: () => M
			readonly pressed: (key: string) => M
		}
	},
) =>
	h.div
		.key("present")
		.attrs({
			role: "dialog",
			"aria-modal": "true",
			"aria-label": `Presenting ${options.title}`,
			tabindex: "-1",
			...sx(styles.present),
		})
		.onMount(FocusHere())
		.on("keydown", ({ key }) => options.to.pressed(key))
		.children(
			h.div.attrs(sx(styles.bar)).children(
				h.span.attrs(sx(styles.name)).children(options.frame.label),
				h.span.children(`${options.at + 1} / ${options.count}`),
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-label": "Previous frame", disabled: options.at === 0 ? "" : undefined })
					.on("click", options.to.stepped(-1))
					.children("←"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({
						"aria-label": "Next frame",
						disabled: options.at === options.count - 1 ? "" : undefined,
					})
					.on("click", options.to.stepped(1))
					.children("→"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", options.to.closed())
					.children("Done"),
			),
			h.iframe.key(options.frame.id).attrs({
				title: options.frame.label,
				sandbox: "allow-same-origin",
				srcdoc: presented(options.html, options.faces),
				...sx(styles.frame),
			}),
		)
