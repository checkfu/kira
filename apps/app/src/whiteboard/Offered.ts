import type { CanvasTool } from "../ui/uicontext/components/canvas/Viewport.core.ts"
import { boardTools, extraTools } from "../ui/uicontext/components/whiteboard/Toolbar.ts"

// Which of the canvas's tools this whiteboard offers. The canvas knows more tools than the bar
// shows (a highlighter, a comment pin, a pointer for presenting) and has a letter for each; a
// tool the bar does not show is one no key picks and the keys sheet does not list.

/** Tools not offered yet: the pointer for presenting comes with its own piece. */
export const LEFT_OUT: ReadonlyArray<CanvasTool> = ["laser"]

const ON_THE_BAR = [...boardTools, ...extraTools].filter((each) => !LEFT_OUT.includes(each.tool))

const OFFERED: ReadonlySet<CanvasTool> = new Set(ON_THE_BAR.map((each) => each.tool))

/** The bar shows this tool, so a key may pick it. */
export const offered = (tool: CanvasTool): boolean => OFFERED.has(tool)

const NAMES: ReadonlySet<string> = new Set(ON_THE_BAR.map((each) => each.label))

/** A line of the keys sheet's tools names a tool the bar shows. */
export const offeredByName = (label: string): boolean => NAMES.has(label)
