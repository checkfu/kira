import type { ShellShortcut } from "../ui/uicontext/components/AppShell.ts"

/** What the keys do on a design, as ⌘/ lists them under the frame's own. */
export const DESIGN_KEYS: ReadonlyArray<ShellShortcut> = [
	{ keys: "mod+z", label: "Undo the last change" },
	{ keys: "mod+shift+z", label: "Redo" },
	{ keys: "mod+d", label: "Duplicate the selected layer" },
	{ keys: "mod+c", label: "Copy the selected layer as HTML" },
	{ keys: "mod+x", label: "Cut the selected layer" },
	{ keys: "mod+v", label: "Paste HTML, a picture or words" },
	{ keys: "mod+alt+c", label: "Copy the selected layer's styles" },
	{ keys: "mod+alt+v", label: "Paste styles onto the selected layers" },
	{ keys: "mod+alt+g", label: "Group the selected layers in a frame" },
	{ keys: "mod+shift+g", label: "Ungroup the selected frame" },
	{ keys: "mod+shift+h", label: "Hide or show the selected layer" },
	{ keys: "mod+shift+l", label: "Lock or unlock the selected layer" },
	{ keys: "]", label: "Move the selected layer forward among the layers beside it" },
	{ keys: "[", label: "Move the selected layer back among the layers beside it" },
	{ keys: "backspace", label: "Delete the selected layers" },
	{ keys: "escape", label: "Select nothing" },
	{ keys: "mod+=", label: "Zoom in" },
	{ keys: "mod+-", label: "Zoom out" },
	{ keys: "mod+0", label: "Zoom to 100%" },
	{ keys: "shift+1", label: "Fit every frame" },
	{ keys: "shift+2", label: "Fit the selected layer" },
	{ keys: "f2", label: "Rename the layer whose row has focus" },
]
