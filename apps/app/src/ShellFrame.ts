/**
 * How the app's frame is set, for the frame wherever it is drawn: the app's own, and a page that
 * draws it around itself (a design, whose side is the column's).
 */
export const SHELL_FRAME = {
	title: "kira",
	storageKey: "kira",
	// the sidebar's heading lines up with the rail and the page title; ⌘B still hides it
	sidebarToggle: false,
	// the page's header leads with the button that shows and hides the sidebar, the same on every
	// page, so the rail never moves
	showSidebarAt: "page",
} as const
