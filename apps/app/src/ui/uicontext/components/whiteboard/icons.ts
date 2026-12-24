import type { Html } from "effect/ui/html"

// The board's icons: 24px line drawings, drawn at 20px. The canvas tools, the Style panel's options
// and the chrome.

const paths = {
	select: "M6 3l12 9.5-5.6.9L15.4 20l-2.6 1.2-3-6.6L6 18z",
	hand: "M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-6.5v-1a1.5 1.5 0 0 1 3 0V12m0-6.5a1.5 1.5 0 0 1 3 0V13m0-4.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L5 14.6a1.5 1.5 0 0 1 2.4-1.8L8 13.6",
	rect: "M4 6h16v12H4z",
	diamond: "M12 3l9 9-9 9-9-9z",
	ellipse: "M21 12a9 7 0 1 1-18 0 9 7 0 0 1 18 0Z",
	arrow: "M4 12h15m-5-5 5 5-5 5",
	line: "M4 12h16",
	pen: "M3 21c3-1 5-3 6-6l8-8a2.1 2.1 0 0 0-3-3l-8 8c-3 1-5 3-6 6zM14 4l3 3",
	// a stylus on the line it draws
	penMode: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3M13 20h7",
	text: "M5 6V4h14v2M12 4v16m-3 0h6",
	image: "M4 5h16v14H4zm0 11 5-5 4 4 3-3 4 4M15 9h.01",
	eraser: "M7 21h10M5 15l9.5-9.5a2.1 2.1 0 0 1 3 0l2 2a2.1 2.1 0 0 1 0 3L12 18H8z",
	sticky: "M5 4h14v10l-6 6H5zM13 20v-6h6",
	frame: "M8 3v18M16 3v18M3 8h18M3 16h18",
	laser:
		"M12 12h.01M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1",
	comment: "M4 5h16v11H9l-5 4z",
	lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
	unlock: "M7 11V8a5 5 0 0 1 9.6-2M5 11h14v10H5z",
	// two sliders: the look of what is picked
	style: "M4 8h9m4 0h3M4 16h3m4 0h9M15 6v4M9 14v4",
	sparkle:
		"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
	menu: "M4 7h16M4 12h16M4 17h16",
	undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
	redo: "m15 14 5-5-5-5m5 5H9.5a5.5 5.5 0 0 0 0 11H13",
	share:
		"M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4",
	present: "M3 4h18v12H3zM12 16v4m-4 0h8m-6-12 5 3-5 3z",
	play: "M7 4l13 8-13 8z",
	close: "M6 6l12 12M18 6 6 18",
	left: "m15 18-6-6 6-6",
	right: "m9 18 6-6-6-6",
	help: "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
	// the Style panel
	hachure: "M4 4h16v16H4zM4 12 12 4M4 20 20 4M12 20l8-8",
	cross: "M4 4h16v16H4zM4 12 12 4M4 20 20 4M12 20l8-8M12 4l8 8M4 4l16 16M4 12l8 8",
	solid: "M4 4h16v16H4z",
	thin: "M4 12h16",
	dashed: "M3 12h4m3 0h4m3 0h4",
	dotted: "M4 12h.01M8 12h.01M12 12h.01M16 12h.01M20 12h.01",
	straight: "M5 19 19 5",
	elbow: "M5 19v-7h14V5",
	curved: "M4 19C5 9 11 5 20 5",
	crop: "M7 2v15h15M2 7h15v15",
	points:
		"M6.6 16.4l3.8-7.8M13.6 8.6l3.8 7.8M7.5 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM14 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM20.5 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
	back: "M4 18h16M12 4v10m-4-4 4 4 4-4",
	backward: "M12 4v12m-4-4 4 4 4-4",
	forward: "M12 20V8m-4 4 4-4 4 4",
	arrowUp: "M12 20V5m-5 5 5-5 5 5",
	arrowDown: "M12 4v15m-5-5 5 5 5-5",
	front: "M4 6h16M12 20V10m-4 4 4-4 4 4",
	alignLeft: "M4 3v18M8 7h12v4H8zM8 14h7v4H8z",
	alignCenterH: "M12 3v18M6 7h12v4H6zM8.5 14h7v4h-7z",
	alignRight: "M20 3v18M4 7h12v4H4zM9 14h7v4H9z",
	alignTop: "M3 4h18M7 8v12h4V8zM14 8v7h4V8z",
	alignCenterV: "M3 12h18M7 6v12h4V6zM14 8.5v7h4v-7z",
	alignBottom: "M3 20h18M7 4v12h4V4zM14 9v7h4V9z",
	distributeH: "M4 3v18M20 3v18M9 8h6v8H9z",
	distributeV: "M3 4h18M3 20h18M8 9h8v6H8z",
	duplicate: "M8 8h12v12H8zM4 16V4h12",
	trash: "M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3",
	group: "M4 4h6v2M14 4h6v6M20 14v6h-6M10 20H4v-6M4 10V8M9 9h6v6H9z",
	ungroup: "M4 4h7v7H4zM13 13h7v7h-7z",
	link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
	plus: "M12 5v14M5 12h14",
	follow: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
	download: "M12 4v11m-5-5 5 5 5-5M4 20h16",
	/** how hand-drawn: a clean stroke, a wavering one, a wild one */
	smooth: "M4 15c4-6 12-6 16 0",
	wobbly: "M4 15c2-5 5-6 8-5s5 0 8 5",
	wild: "M4 16c1-6 3-8 5-5s3-6 5-4 3 4 6 5M5 13c3-5 6-3 9-4s4 2 6 5",
	/** corners */
	sharp: "M5 19V5h14",
	round: "M5 19v-8a6 6 0 0 1 6-6h8",
	/** where words sit in their line */
	textLeft: "M4 6h16M4 12h10M4 18h14",
	textCenter: "M4 6h16M7 12h10M5 18h14",
	textRight: "M4 6h16M10 12h10M6 18h14",
} as const

export type IconName = keyof typeof paths

/** An icon at `size` px, hidden from assistive technology: its button carries the name. */
export const Icon = <M>(h: Html.H<M>, name: IconName, size = 20) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.75",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attrs({ d: paths[name] }))
