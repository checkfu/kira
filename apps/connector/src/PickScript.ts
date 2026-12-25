import type { Picked, PickPost } from "@kira/wire/MachineApi"
import type * as Schema from "effect/Schema"

// What runs in the app's page while its person points at an element there. Both functions are sent as
// their own text, so neither may use anything from outside itself: not an import, not a constant of
// this file.

interface PageText {
	readonly nodeType: 3
	readonly textContent: string | null
}
interface PageOther {
	readonly nodeType: 8
}
/** Where frameworks keep what made an element, in development. None of it is theirs to promise. */
interface Fiber {
	readonly _debugSource?: {
		readonly fileName?: Schema.Json
		readonly lineNumber?: Schema.Json
	} | null
	readonly return?: Fiber | null
}
interface MadeBy {
	readonly [fiber: `__reactFiber$${string}`]: Fiber | undefined
	readonly __svelte_meta?: {
		readonly loc?: { readonly file?: Schema.Json; readonly line?: Schema.Json }
	}
	readonly __vueParentComponent?: { readonly type?: { readonly __file?: Schema.Json } }
}
export interface PageElement extends MadeBy {
	readonly nodeType: 1
	readonly tagName: string
	readonly attributes: ArrayLike<{ readonly name: string; readonly value: string }>
	readonly childNodes: ArrayLike<PageText | PageOther | PageElement>
	readonly parentElement: PageElement | null
	readonly children: ArrayLike<PageElement>
	readonly getBoundingClientRect: () => {
		readonly left: number
		readonly top: number
		readonly width: number
		readonly height: number
	}
}

/**
 * An element as it is told. What a person typed or chose is never in it: no field's value, no hidden
 * or password field, nothing written in an editor on the page.
 */
export const pickedFrom = (
	element: PageElement,
	styleOf: (property: string) => string,
	path: string,
	most: number,
): Picked => {
	const named = (of: PageElement) => of.tagName.toLowerCase()
	const attribute = (of: PageElement, name: string) =>
		Array.from(of.attributes).find((each) => each.name.toLowerCase() === name)?.value
	const isEditor = (of: PageElement) =>
		named(of) === "textarea" || (attribute(of, "contenteditable") ?? "false") !== "false"
	const cut = (text: string, at: number) => (text.length > at ? `${text.slice(0, at - 1)}…` : text)

	const words: Array<string> = []
	let html = ""
	const tell = (of: PageElement, within: boolean): void => {
		const tag = named(of)
		const type = attribute(of, "type")?.toLowerCase()
		if (
			html.length > most ||
			["script", "style", "noscript", "template"].includes(tag) ||
			(tag === "input" && type === "hidden")
		) {
			return
		}
		html += `<${tag}`
		for (const { name, value } of Array.from(of.attributes)) {
			const lower = name.toLowerCase()
			if (
				["value", "checked", "selected", "nonce"].includes(lower) ||
				(type === "password" && lower !== "type")
			) {
				continue
			}
			html += ` ${name}="${cut(value, 300).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"`
		}
		html += ">"
		const typed = within || isEditor(of)
		for (const child of Array.from(of.childNodes)) {
			if (child.nodeType === 1) {
				tell(child, typed)
			} else if (child.nodeType === 3 && !typed) {
				const said = (child.textContent ?? "").replaceAll(/\s+/gu, " ")
				words.push(said)
				html += said.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
			}
		}
		if (!["input", "img", "br", "hr", "source", "wbr", "area", "embed", "track"].includes(tag)) {
			html += `</${tag}>`
		}
	}

	const steps: Array<string> = []
	let inEditor = false
	let found = false
	for (let at: PageElement | null = element; at !== null; at = at.parentElement) {
		inEditor ||= at !== element && isEditor(at)
		if (found) {
			continue
		}
		const { tagName } = at
		const tag = named(at)
		// read as it is written: a form's own `id` is its field of that name, where it has one
		const id = attribute(at, "id") ?? ""
		if (id !== "") {
			steps.unshift(
				/^[a-z][\w-]*$/iu.test(id) ? `${tag}#${id}` : `${tag}[id=${JSON.stringify(id)}]`,
			)
			found = true
			continue
		}
		const alike: ReadonlyArray<PageElement> = Array.from(at.parentElement?.children ?? []).filter(
			(each) => each.tagName === tagName,
		)
		steps.unshift(alike.length > 1 ? `${tag}:nth-of-type(${alike.indexOf(at) + 1})` : tag)
	}
	tell(element, inEditor)

	const lineOf = (file: Schema.Json | undefined, line?: Schema.Json) =>
		typeof file !== "string" ? null : typeof line === "number" ? `${file}:${line}` : file
	const sourceOf = (): string | null => {
		const key = Object.keys(element).find((name): name is `__reactFiber$${string}` =>
			name.startsWith("__reactFiber$"),
		)
		let fiber: Fiber | null | undefined = key === undefined ? undefined : element[key]
		for (let up = 0; up < 20 && fiber !== undefined && fiber !== null; up += 1) {
			const line = lineOf(fiber._debugSource?.fileName, fiber._debugSource?.lineNumber)
			if (line !== null) {
				return line
			}
			fiber = fiber.return
		}
		const loc = element.__svelte_meta?.loc
		return lineOf(loc?.file, loc?.line) ?? lineOf(element.__vueParentComponent?.type?.__file)
	}
	const source = sourceOf()
	const styles = [
		"width",
		"height",
		"display",
		"color",
		"background-color",
		"font-family",
		"font-size",
		"font-weight",
		"line-height",
		"margin",
		"padding",
		"gap",
		"border-radius",
	]
	return {
		selector: cut(steps.join(" > "), 1000),
		tag: cut(named(element), 100),
		html: cut(html, most),
		text: cut(words.join("").replaceAll(/\s+/gu, " ").trim(), 1000),
		styles: styles.map((name) => [name, cut(styleOf(name), 300)] as const),
		source: source === null ? null : cut(source, 500),
		path: cut(path, 2000),
	}
}

interface PageEvent {
	readonly type: string
	readonly isTrusted: boolean
	readonly key?: string
	readonly composedPath: () => ReadonlyArray<PageElement | { readonly nodeType?: 9 | 11 }>
	readonly preventDefault: () => void
	readonly stopImmediatePropagation: () => void
}
interface Mark {
	readonly style: { cssText: string }
	readonly remove: () => void
}
interface Page {
	readonly document: {
		readonly createElement: (tag: "div") => Mark
		readonly documentElement: { readonly append: (mark: Mark) => void }
	}
	readonly location: { readonly pathname: string }
	readonly parent: { readonly postMessage: (said: PickPost, to: string) => void }
	readonly getComputedStyle: (of: PageElement) => {
		readonly getPropertyValue: (name: string) => string
	}
	readonly addEventListener: (
		type: string,
		heard: (event: PageEvent) => void,
		how: { readonly capture: true; readonly passive: false },
	) => void
	readonly removeEventListener: (
		type: string,
		heard: (event: PageEvent) => void,
		how: { readonly capture: true },
	) => void
}
interface Pointing {
	readonly token: string
	/** kira's page: the one origin it says anything to */
	readonly to: string
	readonly most: number
}

/** Marks what is pointed at, and tells kira's page the one element clicked. The app hears no click of it. */
const pointing = (page: Page, { token, to, most }: Pointing, describe: typeof pickedFrom): void => {
	const mark = page.document.createElement("div")
	const pressed = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]
	const heard = [
		...pressed,
		"click",
		"auxclick",
		"dblclick",
		"contextmenu",
		"pointerover",
		"keydown",
	]
	const over = (event: PageEvent) =>
		event.composedPath().find((each): each is PageElement => each.nodeType === 1)
	const done = (picked: Picked | null) => {
		for (const type of heard) {
			page.removeEventListener(type, hear, { capture: true })
		}
		mark.remove()
		page.parent.postMessage({ kira: "picked", token, picked }, to)
	}
	const hear = (event: PageEvent) => {
		// what the app's own code presses is the app's
		if (!event.isTrusted) {
			return
		}
		const element = over(event)
		if (event.type === "keydown") {
			if (event.key === "Escape") {
				event.preventDefault()
				event.stopImmediatePropagation()
				done(null)
			}
			return
		}
		if (event.type === "pointerover") {
			if (element !== undefined) {
				const { left, top, width, height } = element.getBoundingClientRect()
				mark.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;border:2px solid #2f6fed;background:rgb(47 111 237 / 15%);left:${left}px;top:${top}px;width:${width}px;height:${height}px`
				page.document.documentElement.append(mark)
			}
			return
		}
		event.stopImmediatePropagation()
		// a touch that is refused never becomes the click this waits for
		if (!event.type.startsWith("touch")) {
			event.preventDefault()
		}
		if (event.type === "click" && element !== undefined) {
			const style = page.getComputedStyle(element)
			done(describe(element, (name) => style.getPropertyValue(name), page.location.pathname, most))
		}
	}
	for (const type of heard) {
		page.addEventListener(type, hear, { capture: true, passive: false })
	}
}

/** The picker as a page is given it. */
export const pickScript = (how: Pointing): string =>
	`(${String(pointing)})(window, ${JSON.stringify(how)}, ${String(pickedFrom)})\n`
