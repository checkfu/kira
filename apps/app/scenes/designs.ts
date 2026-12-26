import type { Board } from "@kira/board/Board"
import type { Op } from "@kira/board/Canvas"
import { fromHtml } from "@kira/board/CanvasHtml"
import { FIRST_PAGE } from "@kira/board/CanvasStore"
import { bea } from "./scene.ts"
import type { Scene } from "./scene.ts"

/** A design holding these frames, written as HTML as a bot draws one. */
const drawing = (name: string, html: string): Scene => {
	const id = `look_design_${name}`
	return {
		path: `/design/${id}`,
		ready: "[data-plane] [data-layer]",
		seed: (board: Board) => {
			board.docs.create({ id, kind: "design", title: "Home screen" }, bea(1), id)
			const read = fromHtml(html)
			if (typeof read === "string") {
				throw new Error(`The scene's HTML is not a design: ${read}`)
			}
			board.designs.draw(id, { page: FIRST_PAGE }, read.layers, bea(2), `${id}-draw`)
		},
	}
}

const CARD = "display:flex;flex-direction:column;row-gap:12px;padding:24px;background-color:#ffffff"

/** A frame of words and a button: what most designs are. */
export const basic = drawing(
	"basic",
	`
	<div data-name="Card" style="${CARD};width:320px;border:1px solid #d4d4d8;border-radius:12px">
		<h2 style="font-size:24px;color:#18181b">Ship the launch</h2>
		<p style="font-size:14px;line-height:20px;color:#52525b">Three things are left.<br>Two are yours.</p>
		<div data-name="Button" style="display:flex;justify-content:center;padding:10px;background-color:#2563eb;border-radius:8px">
			<span style="font-size:14px;color:#ffffff">Open the list</span>
		</div>
	</div>`,
)

const ACTION =
	"display:flex;justify-content:center;padding:12px;border-radius:8px;background-color:#1d4ed8;hover:background-color:#1e40af;pressed:background-color:#172554;focus:outline-color:#2563eb;focus:outline-style:solid;focus:outline-width:3px;disabled:background-color:#64748b"

export const states = drawing(
	"states",
	`
 <div data-name="Invitations" style="${CARD};width:320px;border:1px solid #cbd5e1;border-radius:12px">
  <h2 style="font-size:22px;color:#0f172a">Team invitations</h2>
  <button data-name="Invite" style="${ACTION}"><span style="font-size:16px;color:#ffffff">Invite a teammate</span></button>
  <button disabled data-name="Pending" style="${ACTION}"><span style="font-size:16px;color:#ffffff">Invitation sent</span></button>
 </div>`,
)

/** Layers placed by hand, over each other, one turned. */
export const placed = drawing(
	"placed",
	`
	<div data-name="Board" style="position:relative;width:480px;height:320px;background-color:#f4f4f5">
		<div data-name="Back" style="position:absolute;left:40px;top:40px;width:200px;height:140px;background-color:#fca5a5"></div>
		<div data-name="Front" style="position:absolute;left:160px;top:100px;width:200px;height:140px;background-color:#93c5fd;opacity:0.8"></div>
		<div data-name="Turned" style="position:absolute;left:330px;top:200px;width:80px;height:80px;background-color:#86efac;rotate:20deg"></div>
	</div>`,
)

/** Fills, borders, corners and shadows. */
export const looks = drawing(
	"looks",
	`
	<div data-name="Looks" style="display:flex;column-gap:24px;padding:32px;background-color:#ffffff">
		<div data-name="Linear" style="width:120px;height:120px;background-image:linear-gradient(90deg,#f97316 0%,#db2777 100%)"></div>
		<div data-name="Radial" style="width:120px;height:120px;border-radius:60px;background-image:radial-gradient(circle,#fde047 0%,#ca8a04 100%)"></div>
		<div data-name="Edged" style="width:120px;height:120px;border:4px dashed #2563eb;border-radius:16px"></div>
		<div data-name="Raised" style="width:120px;height:120px;background-color:#ffffff;box-shadow:0px 8px 24px rgba(0,0,0,0.3)"></div>
	</div>`,
)

/** A grid of cards, as wide as its columns say. */
export const grid = drawing(
	"grid",
	`
	<div data-name="Grid" style="display:grid;grid-template-columns:120px 120px 120px;row-gap:16px;column-gap:16px;padding:16px;background-color:#e4e4e7">
		${["One", "Two", "Three", "Four", "Five"]
			.map(
				(word) =>
					`<div data-name="${word}" style="display:flex;padding:16px;background-color:#ffffff"><p style="font-size:16px;color:#18181b">${word}</p></div>`,
			)
			.join("")}
	</div>`,
)

const PRICES = `display:grid;grid-template-columns:minmax(0,1fr);wide-480:grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:16px;background-color:#e4e4e7`

/** One design of a frame at two widths: three columns where it is wide, and one where it is not. */
export const widths = drawing(
	"widths",
	[560, 260]
		.map(
			(width) => `
	<div data-name="Prices ${width}" style="${PRICES};width:${width}px">
		${["Free", "Team", "Company"]
			.map(
				(word) =>
					`<div data-name="${word}" style="display:flex;padding:16px;background-color:#ffffff;wide-480:background-color:#dbeafe"><p style="font-size:14px;wide-480:font-size:18px;color:#18181b">${word}</p></div>`,
			)
			.join("")}
	</div>`,
		)
		.join(""),
)

/** A drawing: strokes and fills of its own. */
export const vector = drawing(
	"vector",
	`
	<div data-name="Icons" style="display:flex;column-gap:32px;padding:32px;background-color:#ffffff">
		<svg data-name="Tick" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M7 12l4 4 6-8"/></svg>
		<svg data-name="Star" width="96" height="96" viewBox="0 0 24 24" fill="#facc15" stroke="#a16207" stroke-width="1"><path d="M12 2l3 7h7l-5.500 4.500 2 7.500-6.500-4.500-6.500 4.500 2-7.500L2 9h7z"/></svg>
	</div>`,
)

/** What a frame saved as an SVG has to say: words, turns, borders, shadows, and what an SVG can't. */
export const lockup = drawing(
	"lockup",
	`
	<div data-name="Lockup" style="position:relative;width:480px;height:640px;padding:24px;display:flex;flex-direction:column;gap:16px;background-image:linear-gradient(160deg,#fff7ed 0%,#fecaca 60%,#c7d2fe 100%);border:3px solid #7c3aed;border-radius:28px;overflow:hidden">
	<div data-name="Brand" style="display:flex;gap:12px;align-items:center;padding:12px 16px;background-color:#ffffff;border-radius:14px;box-shadow:0 1px 2px rgba(0,0,0,.2), 0 12px 24px rgba(76,29,149,.25)"><svg data-name="Mark" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:#db2777"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg><p data-name="Name" style="font-size:28px;font-weight:700;letter-spacing:-0.5px">Northwind <span style="color:#7c3aed;font-style:italic">&amp; Co</span></p></div>
	<p data-name="Body" style="font-size:15px;line-height:1.6;color:#334155">A lockup of frames, words and drawings leaves as one file. It wraps over <b>several lines</b>, with <u>an underline</u> and <s>a strike</s>, and keeps its spacing.</p>
	<p data-name="Caps" style="font-size:12px;letter-spacing:2px;text-transform:uppercase;text-align:right;color:#0f766e">Set in capitals</p>
	<p data-name="Fade" style="font-size:40px;font-weight:800;color:transparent;background-image:linear-gradient(90deg,#f97316,#db2777);background-clip:text;-webkit-background-clip:text">Gradient words</p>
	<div data-name="Row" style="display:flex;gap:16px;align-items:center"><div data-name="Turned" style="width:70px;height:70px;background-color:#86efac;border-radius:10px;rotate:20deg;display:flex;align-items:center;justify-content:center"><p data-name="In turned" style="font-size:14px">Turn</p></div><div data-name="Radial" style="width:80px;height:80px;border-radius:40px;background-image:radial-gradient(circle,#fde047 0%,#ca8a04 100%)"></div><div data-name="Inner" style="width:80px;height:80px;border-radius:12px;background-color:#fff;box-shadow:inset 0 4px 10px rgba(0,0,0,.4)"></div><div data-name="Sides" style="width:80px;height:80px;border-top:6px solid #ef4444;border-right:2px solid #3b82f6;border-bottom:10px solid #22c55e;border-left:4px solid #eab308;border-radius:16px 4px 24px 0;background-color:#fafafa"></div><div data-name="Faded" style="width:40px;height:40px;opacity:.4;background-color:#000;filter:blur(3px)"></div></div>
	<div data-name="Row2" style="display:flex;gap:16px;align-items:center"><div data-name="Dial" style="width:80px;height:80px;border-radius:40px;background-image:conic-gradient(#ef4444,#22c55e,#3b82f6,#ef4444);display:flex;align-items:center;justify-content:center"><p data-name="Dial words" style="font-size:16px;color:#fff">42</p></div><div data-name="Dashed" style="width:80px;height:60px;border:2px dashed #64748b"></div><p data-name="Cut" style="width:90px;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Far too long to fit</p><div data-name="Drop" style="width:50px;height:50px;border-radius:25px;background-color:#f472b6;filter:drop-shadow(4px 6px 4px rgba(0,0,0,.5))"></div></div>
	<p data-name="Shade" style="font-size:22px;text-shadow:2px 2px 3px rgba(0,0,0,.5)">Shadowed · شكرا · 日本語</p>
	<div data-name="Corner" style="position:absolute;right:-30px;bottom:-30px;width:140px;height:140px;border-radius:70px;background-color:rgba(124,58,237,.3)"></div></div>`,
)

/** Where a layer placed by hand on the page stands. */
const at = (left: number, top: number) => ({
	position: "absolute",
	left: `${left}px`,
	top: `${top}px`,
})
/** A padding of the same size on every side, as the canvas keeps it. */
const padded = (all: number) => ({
	"padding-top": `${all}px`,
	"padding-right": `${all}px`,
	"padding-bottom": `${all}px`,
	"padding-left": `${all}px`,
})
const BUTTON = {
	display: "flex",
	"justify-content": "center",
	...padded(10),
	"background-color": "#2563eb",
}
// on one line: a frame placed on the page hugs its words, and would wrap them a word to a line
const WORDS = { "font-size": "14px", color: "#ffffff", "white-space": "nowrap" }
const CARD_LOOK = {
	display: "flex",
	"flex-direction": "column",
	"row-gap": "8px",
	width: "220px",
	...padded(16),
	"background-color": "#ffffff",
}
/**
 * Components drawn: a button with a choice of look and words of its own, used twice (one as it
 * comes, one in the other look with other words), and a card with a slot holding a layer of its
 * instance's own. What each instance draws is the component under what the instance sets.
 */
export const components: Scene = (() => {
	const id = "look_design_components"
	const put = (
		layer: string,
		kind: string,
		home: { readonly page: string } | { readonly parent: string },
		place: string,
		more: {
			readonly name?: string
			readonly content?: string
			readonly styles?: Record<string, string>
		} = {},
	): Op => ({
		id: `${id}-add-${layer}`,
		_tag: "AddLayer",
		layer,
		kind,
		home,
		place,
		...more,
	})
	const set = (
		layer: string,
		slot: Extract<Op, { _tag: "SetLayer" }>["slot"],
		value: string,
	): Op => ({ id: `${id}-${slot}-${layer}`, _tag: "SetLayer", layer, slot, value })
	return {
		path: `/design/${id}`,
		ready: "[data-plane] [data-layer]",
		seed: (board: Board) => {
			board.docs.create({ id, kind: "design", title: "Components" }, bea(1), id)
			board.designs.change(
				id,
				[
					put("button", "frame", { page: FIRST_PAGE }, "a", {
						name: "Button",
						styles: { ...BUTTON, ...at(40, 40) },
					}),
					put("button-label", "text", { parent: "button" }, "a", {
						content: "Open the list",
						styles: WORDS,
					}),
					set("button", "component", "1"),
					set(
						"button",
						"props",
						JSON.stringify([
							{
								_tag: "Choice",
								id: "look",
								name: "Look",
								default: "primary",
								options: [
									{ id: "primary", name: "Primary", parts: {} },
									{
										id: "danger",
										name: "Danger",
										parts: { "": { styles: { "background-color": "#dc2626" } } },
									},
								],
							},
							{ _tag: "Text", id: "words", name: "Words", layer: "button-label" },
						]),
					),
					put("plain", "frame", { page: FIRST_PAGE }, "b", { name: "Plain", styles: at(40, 120) }),
					set("plain", "master", "button"),
					put("danger", "frame", { page: FIRST_PAGE }, "c", {
						name: "Danger",
						styles: at(240, 120),
					}),
					set("danger", "master", "button"),
					{
						id: `${id}-look`,
						_tag: "SetGiven",
						layer: "danger",
						part: "",
						prop: "look",
						value: "danger",
					},
					{
						id: `${id}-says`,
						_tag: "SetGiven",
						layer: "danger",
						part: "",
						prop: "words",
						value: "Delete it",
					},
					put("card", "frame", { page: FIRST_PAGE }, "d", {
						name: "Card",
						styles: { ...CARD_LOOK, ...at(480, 40) },
					}),
					put("card-title", "text", { parent: "card" }, "a", {
						content: "Card title",
						styles: { "font-size": "16px", color: "#18181b" },
					}),
					put("well", "frame", { parent: "card" }, "b", {
						styles: {
							display: "flex",
							"flex-direction": "column",
							...padded(8),
							"min-height": "40px",
							"background-color": "#f4f4f5",
						},
					}),
					set("card", "component", "1"),
					set("well", "opening", "1"),
					put("filled", "frame", { page: FIRST_PAGE }, "e", {
						name: "Filled",
						styles: at(480, 200),
					}),
					set("filled", "master", "card"),
					put("held", "text", { parent: "filled~well" }, "a", {
						content: "Held in the slot",
						styles: { "font-size": "14px", color: "#52525b" },
					}),
				],
				bea(2),
				`${id}-draw`,
			)
		},
	}
})()
