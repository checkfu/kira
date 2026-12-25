import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import { buttonStyle } from "./Button.ts"
import { isHtmlElement } from "./Nodes.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, corner, font, space } from "./tokens.stylex.ts"

// What another site holds, a picture or a page of its own, in something written here. To load it is to
// tell that site it was read, by whom and when, and whatever its address was made to carry. So none
// loads by itself: the site's name stands in its place, with a button that shows it.

/** What is shown on a press, and the button's word for it. */
const SHOWS = {
	picture: "Show picture",
	page: "Show page",
	video: "Show video",
	audio: "Show recording",
} as const
const Kind = Schema.Literals(["picture", "page", "video", "audio"])

const Asked = Schema.Struct({
	kind: Kind,
	address: Schema.String,
	/** what it is called: a picture's words, a page's title */
	title: Schema.String,
})
export type Asked = typeof Asked.Type

/**
 * The site an address names, when that is another than this page's own: "maps.example". Nothing for a
 * path, a local preview or an inline picture, nor for this page's own address written whole, which a
 * reader would take for safe.
 */
export const siteOf = (address: string): string | undefined => {
	const trimmed = address.trim()
	if (!/^https?:\/\//iu.test(trimmed) || !URL.canParse(trimmed)) {
		return undefined
	}
	const { host, origin } = new URL(trimmed)
	return typeof location !== "undefined" && origin === location.origin ? undefined : host
}

/** What a framed page may do: run, play and open in a window of its own, never reach the page around it. */
const FRAME_SANDBOX =
	"allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"
const FRAME_ALLOW = "fullscreen; picture-in-picture; encrypted-media; autoplay"

/**
 * The addresses this reader pressed to see since they opened the app. In this page's memory and
 * nowhere else: a line drawn again (its words typed, the editor gone live) goes on showing what was
 * pressed, and a reload asks again.
 */
const pressed = new Set<string>()

const styles = stylex.create({
	box: {
		display: "inline-flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.md,
		maxInlineSize: "100%",
		paddingBlock: space.xs,
		paddingInline: space.md,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		color: color.muted,
		fontSize: font.sm,
		overflowWrap: "anywhere",
		userSelect: "none",
	},
	picture: {
		display: "block",
		maxInlineSize: "100%",
		blockSize: "auto",
		borderRadius: corner.control,
	},
	media: {
		display: "block",
		inlineSize: "100%",
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: color.panel,
	},
	page: { aspectRatio: "16 / 9" },
	player: { maxBlockSize: 480 },
})

const classOf = (...of: ReadonlyArray<Style>) => sx(...of).class ?? ""

/** The thing itself, asked for as soon as it is in the page. */
const media = ({ kind, address, title }: Asked): HTMLElement => {
	const src = address.trim()
	switch (kind) {
		case "picture": {
			const picture = document.createElement("img")
			picture.className = classOf(styles.picture)
			picture.referrerPolicy = "no-referrer"
			picture.alt = title
			picture.draggable = false
			picture.src = src
			return picture
		}
		case "page": {
			const page = document.createElement("iframe")
			page.className = classOf(styles.media, styles.page)
			page.title = title
			page.setAttribute("sandbox", FRAME_SANDBOX)
			page.setAttribute("allow", FRAME_ALLOW)
			// a player may only play for a page that says where it is
			page.referrerPolicy = "strict-origin-when-cross-origin"
			page.allowFullscreen = true
			page.src = src
			return page
		}
		case "video":
		case "audio": {
			const player = document.createElement(kind)
			player.className = classOf(styles.media, styles.player)
			player.controls = true
			player.preload = "metadata"
			player.setAttribute("aria-label", title)
			player.src = src
			return player
		}
	}
}

/** The site's name and the button, as the live editor draws them; the thing itself once it was pressed. */
export const elsewhereNode = (asked: Asked, site: string): HTMLElement => {
	if (pressed.has(asked.address)) {
		return media(asked)
	}
	const box = document.createElement("span")
	box.className = classOf(styles.box)
	const name = document.createElement("span")
	name.textContent = site
	const button = document.createElement("button")
	button.type = "button"
	button.className = classOf(...buttonStyle({ size: "sm" }))
	button.textContent = SHOWS[asked.kind]
	button.setAttribute("aria-label", `${SHOWS[asked.kind]} from ${site}`)
	button.addEventListener("click", (event) => {
		event.preventDefault()
		event.stopPropagation()
		pressed.add(asked.address)
		box.replaceWith(media(asked))
	})
	box.append(name, button)
	return box
}

/** Puts the thing beside its box when the button in it is pressed, and takes it away with the box's line. */
const ShowElsewhere = /* @__PURE__ */ Mount.makeStream(
	"ShowElsewhere",
	{ args: Asked.fields },
	(node: HTMLElement, args, changes) =>
		Stream.callback<never>(() =>
			Effect.gen(function* () {
				const [box, place] = [...node.children].filter(isHtmlElement)
				let asked: Asked = args
				let shown: string | undefined
				const show = () => {
					const showing = pressed.has(asked.address) ? asked.address : undefined
					if (showing === shown) {
						return
					}
					shown = showing
					if (box !== undefined) {
						box.style.display = showing === undefined ? "" : "none"
					}
					place?.replaceChildren(...(showing === undefined ? [] : [media(asked)]))
				}
				const press = (event: Event) => {
					// not the press of what holds the words: a description opens its text on one
					event.stopPropagation()
					pressed.add(asked.address)
					show()
				}
				const button = box?.querySelector("button")
				yield* Effect.acquireRelease(
					Effect.sync(() => button?.addEventListener("click", press)),
					() => Effect.sync(() => button?.removeEventListener("click", press)),
				)
				// the first is what it stands for now; another address in its place starts unpressed
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						asked = next
						show()
					}),
				)
			}),
		),
)

/** The site's name and a button in place of what it holds, which a press puts there. */
export const Elsewhere = <M>(h: Html.H<M>, asked: Asked, site: string) =>
	h.span.onMount(ShowElsewhere(asked)).children(
		h.span.attrs(sx(styles.box)).children(
			h.span.children(site),
			h.button
				.attrs({
					type: "button",
					"aria-label": `${SHOWS[asked.kind]} from ${site}`,
					...sx(...buttonStyle({ size: "sm" })),
				})
				.children(SHOWS[asked.kind]),
		),
		h.span.children(),
	)
