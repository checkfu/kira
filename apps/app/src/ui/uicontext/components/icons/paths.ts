// The kit's line icons as path data, drawn on a 24 by 24 grid with round caps and joins. No host:
// the browser draws them as SVG (AppFrame's FrameIcon) and a phone through native SVG views
// (src/native/Icon.ts), so both show the same marks.

/** Two sheets: copy. Its own export, so a piece that draws only this mark doesn't load the whole set. */
export const copyMark = "M9 9h11v11H9zM5 15H4V4h11v1"

/** Three sliders: how a list is shown. Its own export, for a Display menu's button. */
export const slidersMark = "M4 7h9m4 0h3M15 5v4M4 12h3m4 0h9M9 10v4M4 17h11m4 0h1M17 15v4"

/** Arrows out and in: a panel fills the page, then goes back. Their own exports, for a dialog's Expand button. */
export const expandMark = "M14 4h6v6M10 20H4v-6M20 4l-6 6M4 20l6-6"
export const shrinkMark = "M4 14h6v6M20 10h-6V4M10 14l-6 6M14 10l6-6"

export const iconPaths = {
	sliders: slidersMark,
	issues:
		"M4 8V6a2 2 0 0 1 2-2h2m8 0h2a2 2 0 0 1 2 2v2m0 8v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2m10-4a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
	board: "M4 5h5v14H4zm5 0h11v14H9m6-14v14",
	timeline: "M4 6h9m-5 6h11M6 18h8",
	person: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
	people:
		"M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m15-18.87a4 4 0 0 1 0 7.75M23 21v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
	check: "m5 12 4 4L19 6",
	plus: "M12 5v14M5 12h14",
	minus: "M5 12h14",
	pulse: "M3 12h4l3-7 4 14 3-7h4",
	flow: "M9 3h6v6H9zm-6 12h6v6H3zm12 0h6v6h-6zM12 9v3M6 15v-3h12v3",
	grid: "M3 4h18v16H3zm0 5h18m-18 5h18M10 4v16",
	building: "M5 21V5l14-2v18M3 21h18M9 8h1m4 0h1m-6 4h1m4 0h1m-6 4h1m4 0h1",
	clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2",
	branch:
		"M6 8v8m0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 8v1a6 6 0 0 1-6 6H6m12-7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
	chat: "M4 5h16v11H9l-5 4V5Zm4 4h8m-8 3h5",
	thread: "M3 4h12v9H7l-4 3V4Zm12 4h6v12l-4-3h-7v-4",
	sun: "M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2m-17.1 7.1 1.4-1.4M17.7 6.3l1.4-1.4M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
	settings:
		"M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
	doc: "M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 0v5h5",
	inbox:
		"M4 13V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6M4 13v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M4 13h4l1.5 2.5h5L16 13h4",
	terminal: "m5 8 4 4-4 4m6 0h8M3 4h18v16H3z",
	bot: "M12 3v3m-6 3h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm3 5h.01M15 14h.01M9 17h6",
	spark:
		"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm7 11 .8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14Z",
	brain:
		"M9 3a3 3 0 0 0-3 3v.2A3 3 0 0 0 4 9a3 3 0 0 0 1 2.2A3 3 0 0 0 4 14a3 3 0 0 0 2 2.8V17a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm6 0a3 3 0 0 1 3 3v.2A3 3 0 0 1 20 9a3 3 0 0 1-1 2.2 3 3 0 0 1 1 2.8 3 3 0 0 1-2 2.8V17a3 3 0 0 1-6 0",
	monitor: "M3 4h18v12H3zm5 16h8m-4-4v4",
	calendar: "M4 6h16v14H4zm0 4h16M8 3v4m8-4v4",
	search: "m21 21-4.3-4.3M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z",
	star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z",
	folder: "M3 6h6l2 2h10v11H3z",
	trash: "M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 13h9.2l.9-13M10 11v5m4-5v5",
	plug: "M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v4",
	bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4a2 2 0 0 0 4 0",
	back: "M15 18l-6-6 6-6",
	forward: "M9 18l6-6-6-6",
	panel: "M3 4h18v16H3zM15 4v16",
	/** three lines: the menu a phone opens its navigation from */
	menu: "M4 6h16M4 12h16M4 18h16",
	flag: "M5 21V4m0 0h11l-2 4 2 4H5",
	more: "M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0Zm7 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0Zm7 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0Z",
	chevronDown: "m6 9 6 6 6-6",
	/** a small solid triangle, drawn filled: the mark of a section that folds */
	triangleDown: "M7 9.5h10l-5 6.5Z",
	/** to the one before and the one after, in a list read top to bottom */
	arrowUp: "M12 19V5m0 0-6 6m6-6 6 6",
	arrowDown: "M12 5v14m0 0-6-6m6 6 6-6",
	mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-7 9a7 7 0 0 0 14 0M12 19v3",
	speaker: "M11 5 6.5 9H3v6h3.5L11 19V5ZM15.5 9a4.2 4.2 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11",
	pause: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM10 9v6m4-6v6",
	expand: expandMark,
	shrink: shrinkMark,
	close: "M6 6l12 12M18 6 6 18",
	globe:
		"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20Z",
	files: "M14 3H6v18h12V7l-4-4Zm0 0v4h4",
	copy: copyMark,
	mail: "M3 5h18v14H3zm0 0 9 7 9-7",
	phone:
		"M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z",
	video: "M15 10l5-3v10l-5-3M4 7h11v10H4z",
	note: "M5 3h10l4 4v14H5zm4 7h6m-6 4h6m-6 4h3",
	/** a box and a ring: shapes drawn on a board */
	shapes: "M3 3h10v10H3zM21 16a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
	stage: "M4 12h13m-5-6 6 6-6 6",
	chart: "M4 20V10m6 10V4m6 16v-7m4 7H2",
	upload: "M12 16V4m0 0-5 5m5-5 5 5M4 16v4h16v-4",
	target:
		"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-4 0a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-4 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
	download: "M12 4v12m0 0-5-5m5 5 5-5M4 20h16",
	lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
	eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
	eyeOff:
		"M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2",
	key: "M15 7a4 4 0 1 1-3.9 4.9L3 20v-3l2-2v-2h2l2.1-2.1A4 4 0 0 1 15 7Zm1 0h.01",
	filter: "M4 5h16l-6 7v6l-4 2v-8L4 5Z",
	funnel: "M3 4h18l-7 9v6l-4 2v-8L3 4Z",
	grid4: "M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z",
	activity: "M3 12h4l3-7 4 14 3-7h4",
	send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
	archive: "M3 4h18v4H3zm2 4v12h14V8M10 12h4",
	alert:
		"M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
	// a cube in outline: a project, a body of work with sides
	cube: "M12 3 4 7.5v9L12 21l8-4.5v-9L12 3ZM4 7.5l8 4.5 8-4.5M12 12v9",
	// two layers: a saved view, the same issues seen another way
	layers: "M12 4 3.5 8.5 12 13l8.5-4.5L12 4ZM3.5 12.5 12 17l8.5-4.5",
	pencil: "M4 20h4L19 9l-4-4L4 16v4Zm11-15 4 4",
	// a four-pointed star and a small one: an effect that moves, as a shader layer is
	sparkle:
		"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
	// a painter's palette with its thumb notch and four daubs: what a design is made with
	palette:
		"M12 3C7 3 3 7 3 12s4 9 9 9c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.2s-.5-.7-.5-1.2c0-1 .8-1.8 1.8-1.8h1.7A4.5 4.5 0 0 0 21 11c0-4.4-4-8-9-8ZM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01",
	bag: "M5 8h14l-1 13H6L5 8Zm4 0V7a3 3 0 0 1 6 0v1",
	image: "M4 5h16v14H4zm0 11 5-5 4 4 2-2 5 5M15.5 9.5h.01",
	attach:
		"m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l8.1-8.1a3.3 3.3 0 0 1 4.7 4.7l-8.1 8.1a1.7 1.7 0 0 1-2.4-2.4L15 7",
	link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
	tag: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8ZM7.5 7.5h.01",
	thumbUp:
		"M7.5 10.5v9.75H4.2V10.5h3.3Zm0 0 3.6-6.6a2.1 2.1 0 0 1 3.9 1.2L14.4 9h4.5a1.95 1.95 0 0 1 1.95 2.25l-1.2 7.2a2.1 2.1 0 0 1-2.1 1.8H7.5",
	/** an arrow turning round on itself: do it again */
	refresh: "M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.7L21 8m0-5v5h-5",
	/** an arrow turning back: put something back to how it was */
	undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
	pin: "M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2v.8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.7l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1v3.8Z",
	quote: "M10 7H5v5h5V7Zm0 5v1a4 4 0 0 1-4 4m13-10h-5v5h5V7Zm0 5v1a4 4 0 0 1-4 4",
	/** four diamonds: a component, which others are drawn as */
	type: "M5 7V4h14v3M12 4v16M9 20h6",
	square: "M5 5h14v14H5Z",
	circle: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z",
	component:
		"M12 2.5l3 3-3 3-3-3 3-3ZM12 15.5l3 3-3 3-3-3 3-3ZM5.5 9l3 3-3 3-3-3 3-3ZM18.5 9l3 3-3 3-3-3 3-3Z",
	/** one diamond: an instance, drawn as its component */
	instance: "M12 3l9 9-9 9-9-9 9-9Z",
	thumbDown:
		"M16.5 13.5V3.75h3.3v9.75h-3.3Zm0 0-3.6 6.6a2.1 2.1 0 0 1-3.9-1.2L9.6 15H5.1a1.95 1.95 0 0 1-1.95-2.25l1.2-7.2A2.1 2.1 0 0 1 6.45 3.75h10.05",
} as const

export type IconName = keyof typeof iconPaths

export const isIconName = (name: string): name is IconName => name in iconPaths

export { agentMark, agentSpark } from "./agent.ts"
