import type { Page } from "playwright-core"

// Blocks in short: "p:words", depth as dots before, "|" the caret, "[" "]" a selection.
// The seeded doc, block by block:
// 0 p First line, 1 h1, 2 h2, 3 h3, 4 b bull one, 5 b bull two, 6 .b bull deep, 7 b bull three,
// 8 n num one, 9 n num two, 10 t todo one, 11 x todo two, 12 q quoted, 13 c code, 14 p Last line

type Step = (page: Page) => Promise<unknown>
const key = (...keys: Array<string>): Step => async (page) => {
	for (const k of keys) await page.keyboard.press(k)
}
const type = (words: string, delay = 0): Step => (page) => page.keyboard.type(words, { delay })
const wait = (ms: number): Step => (page) => page.waitForTimeout(ms)
const at = (block: number, offset: number, toBlock = block, to = offset): Step => (page) =>
	page.evaluate(
		([b, o, tb, t]) => {
			const blocks = Array.from(document.querySelectorAll<HTMLElement>("[data-block]"))
			const point = (el: HTMLElement, offset: number): [Node, number] => {
				const box = el.querySelector<HTMLElement>("[data-text]") ?? el
				const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
				let left = offset < 0 ? Number.POSITIVE_INFINITY : offset
				let last: Text | null = null
				for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
					last = n as Text
					if (left <= last.data.length) return [last, left]
					left -= last.data.length
				}
				return last === null ? [box, 0] : [last, last.data.length]
			}
			const root = blocks[0]!.closest<HTMLElement>('[contenteditable="true"]')!
			root.focus()
			const [n, i] = point(blocks[b!]!, o!)
			const [m, j] = point(blocks[tb!]!, t!)
			document.getSelection()!.setBaseAndExtent(n, i, m, j)
			return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0))))
		},
		[block, offset, toBlock, to],
	)
const paste = (text: string, html = ""): Step => (page) =>
	page.evaluate(
		([t, h]) => {
			const data = new DataTransfer()
			data.setData("text/plain", t!)
			if (h !== "") data.setData("text/html", h!)
			const into = document.activeElement ?? document.body
			into.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
		},
		[text, html],
	)

const CODES: Record<string, string> = {
	paragraph: "p", heading1: "h1", heading2: "h2", heading3: "h3", bulleted: "b", numbered: "n",
	todo: "t", toggle: "g", quote: "q", callout: "o", code: "c", divider: "-", table: "T", toc: "C", image: "i",
}
const read = (page: Page, caret = true) =>
	page.evaluate(
		([codes, caret]) => {
			const sel = document.getSelection()
			const blocks = Array.from(document.querySelectorAll<HTMLElement>("[data-block]"))
			const offsetIn = (el: HTMLElement, node: Node | null, offset: number) => {
				if (node === null || !el.contains(node)) return -1
				const box = el.querySelector<HTMLElement>("[data-text]")
				if (box === null) return 0
				const r = document.createRange()
				r.selectNodeContents(box)
				if (!box.contains(node)) return 0
				r.setEnd(node, offset)
				return r.toString().length
			}
			const root = blocks[0]?.closest<HTMLElement>('[contenteditable="true"]')
			const step = 1.625 * Number.parseFloat(root ? getComputedStyle(root).fontSize : "16")
			return blocks
				.filter((el) => el.offsetParent !== null)
				.map((el) => {
					const t = el.dataset.type!
					const done = t === "todo" && el.querySelector<HTMLInputElement>("input")?.checked
					const deep = Math.round(Number.parseFloat(getComputedStyle(el).marginInlineStart) / step) || 0
					const box = el.querySelector<HTMLElement>("[data-text]")
					const marked = (n: Node): string => {
						if (n.nodeType === 3) return (n as Text).data
						const e = n as HTMLElement
						if (e.tagName === "BR") return e.dataset.trailing === undefined ? "\n" : ""
						const inner = Array.from(e.childNodes, marked).join("")
						return inner
					}
					let words = box === null ? "" : marked(box)
					if (caret && sel !== null && sel.rangeCount > 0) {
						const a = offsetIn(el, sel.anchorNode, sel.anchorOffset)
						const f = offsetIn(el, sel.focusNode, sel.focusOffset)
						const marks: Array<[number, string]> = sel.isCollapsed ? (f < 0 ? [] : [[f, "|"]]) : [...(a < 0 ? [] : [[a, "["] as [number, string]]), ...(f < 0 ? [] : [[f, "]"] as [number, string]])]
						for (const [i, m] of marks.sort((x, y) => y[0] - x[0])) words = words.slice(0, i) + m + words.slice(i)
					}
					const chosen = caret && el.dataset.selected !== undefined ? "*" : ""
					const looks = box === null ? "" : Array.from(box.querySelectorAll<HTMLElement>("[data-marks],a[href]"), (m) => `{${m.dataset.marks ?? "link"}=${m.textContent}}`).join("")
					return `${chosen}${".".repeat(deep)}${done ? "x" : (codes as Record<string, string>)[t] ?? t}:${words.replaceAll("\n", "\\n")}${looks}`
				})
				.join(" / ")
		},
		[CODES, caret] as const,
	)

// the seed's parts
const P = "p:First line"
const H = "h1:Head one / h2:Head two / h3:Head three"
const B = "b:bull one / b:bull two / .b:bull deep / b:bull three"
const N = "n:num one / n:num two"
const T = "t:todo one / x:todo two"
const Q = "q:quoted"
const C = "c:let a = 1\\nlet b = 2"
const L = "p:Last line"
const WHOLE = [P, H, B, N, T, Q, C, L].join(" / ")
const swap = (from: string, to: string) => {
	if (!WHOLE.includes(from)) throw new Error(from)
	return WHOLE.replace(from, () => to)
}

interface Case { readonly name: string; readonly do: ReadonlyArray<Step>; readonly want: string | null; readonly phone?: boolean }
const c = (name: string, steps: ReadonlyArray<Step>, want: string | null = null, phone = false): Case => ({ name, do: steps, want, phone })
const only = key("ControlOrMeta+a", "ControlOrMeta+a", "Backspace")
const fresh = [at(0, 0), only]

const CASES: ReadonlyArray<Case> = [
	c("enter start p", [at(0, 0), key("Enter"), type("X")], swap(P, "p: / p:X|First line"), true),
	c("enter mid p", [at(0, 5), key("Enter"), type("X")], swap(P, "p:First / p:X| line"), true),
	c("enter end p", [at(0, -1), key("Enter"), type("X")], swap(P, "p:First line / p:X|"), true),
	c("enter start h1", [at(1, 0), key("Enter"), type("X")], swap("h1:Head one", "p: / h1:X|Head one")),
	c("enter mid h1", [at(1, 4), key("Enter"), type("X")], null),
	c("enter end h1", [at(1, -1), key("Enter"), type("X")], swap("h1:Head one", "h1:Head one / p:X|")),
	c("enter start bullet", [at(5, 0), key("Enter"), type("X")], swap("b:bull two", "b: / b:X|bull two")),
	c("enter end bullet with child", [at(5, -1), key("Enter"), type("X")], null),
	c("enter mid bullet with child", [at(5, 4), key("Enter"), type("X")], null),
	c("enter end todo done", [at(11, -1), key("Enter"), type("X")], swap("x:todo two", "x:todo two / t:X|"), true),
	c("enter mid todo done", [at(11, 4), key("Enter")], null),
	c("enter empty bullet", [at(7, -1), key("Enter", "Enter"), type("X")], swap("b:bull three", "b:bull three / p:X|"), true),
	c("enter empty deep bullet", [at(6, -1), key("Enter", "Enter"), type("X")], swap(".b:bull deep", ".b:bull deep / b:X|")),
	c("enter empty deep bullet x3", [at(6, -1), key("Enter", "Enter", "Enter"), type("X")], null),
	c("enter quote end", [at(12, -1), key("Enter"), type("X")], null),
	c("enter quote end x2", [at(12, -1), key("Enter", "Enter"), type("X")], null),
	c("enter code mid", [at(13, 4), key("Enter"), type("X")], null),
	c("enter code end x3", [at(13, -1), key("Enter", "Enter", "Enter"), type("X")], swap(C, `${C} / p:X|`)),
	c("shift enter p", [at(0, 5), key("Shift+Enter"), type("X")], swap(P, "p:First\\nX| line"), true),
	c("shift enter end p", [at(0, -1), key("Shift+Enter"), type("X")], swap(P, "p:First line\\nX|")),
	c("shift enter twice then words", [at(0, -1), key("Shift+Enter", "Shift+Enter"), type("X")], swap(P, "p:First line\\n\\nX|")),
	c("shift enter in bullet", [at(4, -1), key("Shift+Enter"), type("X")], swap("b:bull one", "b:bull one\\nX|")),
	c("backspace start doc", [at(0, 0), key("Backspace"), type("X")], swap(P, "p:X|First line")),
	c("backspace start h1", [at(1, 0), key("Backspace"), type("X")], swap("h1:Head one", "p:X|Head one")),
	c("backspace start h1 x2", [at(1, 0), key("Backspace", "Backspace"), type("X")], swap(`${P} / h1:Head one`, "p:First lineX|Head one"), true),
	c("backspace start bullet", [at(7, 0), key("Backspace"), type("X")], swap("b:bull three", "p:X|bull three")),
	c("backspace bullet with child", [at(5, 0), key("Backspace"), type("X")], null),
	c("backspace bullet with child x2", [at(5, 0), key("Backspace", "Backspace"), type("X")], null),
	c("backspace deep bullet", [at(6, 0), key("Backspace"), type("X")], null),
	c("backspace deep bullet x2", [at(6, 0), key("Backspace", "Backspace"), type("X")], null),
	c("backspace deep bullet x3", [at(6, 0), key("Backspace", "Backspace", "Backspace"), type("X")], null),
	c("backspace after code", [at(14, 0), key("Backspace"), type("X")], null),
	c("backspace start code", [at(13, 0), key("Backspace"), type("X")], null),
	c("backspace mid", [at(0, 5), key("Backspace", "Backspace"), type("X")], swap(P, "p:FirX| line")),
	c("backspace all of a word", [at(0, -1), key(...Array(10).fill("Backspace"))], swap(P, "p:|"), true),
	c("backspace all of a bullet", [at(7, -1), key(...Array(11).fill("Backspace"))], null),
	c("ctrl backspace", [at(0, -1), key("Control+Backspace"), type("X")], swap(P, "p:First X|")),
	c("ctrl backspace at start", [at(7, 0), key("Control+Backspace"), type("X")], null),
	c("delete end p into h1", [at(0, -1), key("Delete"), type("X")], swap(`${P} / h1:Head one`, "p:First lineX|Head one"), true),
	c("delete start", [at(0, 0), key("Delete"), type("X")], swap(P, "p:X|irst line")),
	c("delete end bullet with child", [at(5, -1), key("Delete"), type("X")], null),
	c("delete end before code", [at(12, -1), key("Delete"), type("X")], null),
	c("delete end of doc", [at(14, -1), key("Delete"), type("X")], swap(L, "p:Last lineX|")),
	c("delete in empty p", [at(0, -1), key("Enter", "Delete"), type("X")], null),
	c("delete last char", [at(0, 9), key("Delete"), type(" X")], swap(P, "p:First lin X|")),

	c("md: heading and text", [...fresh, type("# Title"), key("Enter"), type("Words here.")], "h1:Title / p:Words here.|", true),
	c("md: all at once", [...fresh, type("# One"), key("Enter"), type("- a"), key("Enter"), type("b"), key("Enter", "Tab"), type("c"), key("Enter", "Enter", "Enter"), type("1. x"), key("Enter"), type("y"), key("Enter", "Enter"), type("[] z"), key("Enter", "Enter"), type("> q")], "h1:One / b:a / b:b / .b:c / n:x / n:y / t:z / g:q|", true),
	c("md: bold italic code strike", [...fresh, type("a **b** c *d* e `f` g ~~h~~ i __j__ k _l_ m")], "p:a b c d e f g h i j k l m|{bold=b}{italic=d}{code=f}{strike=h}{bold=j}{italic=l}", true),
	c("md: link", [...fresh, type("see [here](https://example.com) now")], "p:see here now|{link=here}"),
	c("md: snake and times", [...fresh, type("snake_case_name 2*3*4 a * b * c")], null),
	c("md: code block", [...fresh, type("```js"), key("Enter"), type("let x")], null, true),
	c("md: code fence only", [...fresh, type("```"), key("Enter"), type("let x")], "c:let x|"),
	c("md: rule", [...fresh, type("---"), key("Enter"), type("after")], "-: / p:after|"),
	c("md: rule then words", [...fresh, type("---after")], "-: / p:after|"),
	c("md: dashes in words", [...fresh, type("a --- b -- c")], "p:a --- b -- c|"),
	c("md: heading made at start of words", [at(0, 0), type("## ")], swap(P, "h2:|First line"), true),
	c("md: h1 to h2 by hashes", [at(1, 0), type("## ")], null),
	c("md: bullet to number", [at(4, 0), type("1. ")], null),
	c("md: h1 to bullet", [at(1, 0), type("- ")], null),
	c("md: number not one", [...fresh, type("3. three"), key("Enter"), type("four")], null),
	c("md: quote mark", [...fresh, type('" said'), key("Enter"), type("more")], null),
	c("md: a hash tag", [...fresh, type("#tag and # no")], "p:#tag and # no|"),
	c("md: typed words that look like markdown stay", [...fresh, type("a"), key("Enter"), type("*star"), key("Enter"), type("1) no"), key("Enter", "Enter"), type("[x"), key("Enter"), type("<b>hi</b> & &amp;")], null),
	c("md undo: heading back to hashes", [...fresh, type("# "), key("ControlOrMeta+z")], null),
	c("md undo: bold", [...fresh, type("a **b**"), key("ControlOrMeta+z")], "p:a **b**|", true),
	c("md then escape hatch: backspace", [...fresh, type("- "), key("Backspace"), type("x")], "p:x|"),
	c("md: spaces at ends", [...fresh, type("  two in front and behind  "), key("Enter"), type("x")], null),
	c("md: empty lines kept", [...fresh, type("a"), key("Enter", "Enter", "Enter"), type("b")], "p:a / p: / p: / p:b|", true),
	c("md: empty line last", [...fresh, type("a"), key("Enter", "Enter")], null),
	c("md: empty bullets kept", [...fresh, type("- a"), key("Enter"), key("ArrowUp", "End", "Enter"), type("b")], null),

	c("tab bullet", [at(5, 3), key("Tab"), type("X")], null, true),
	c("tab first bullet", [at(4, 0), key("Tab"), type("X")], null),
	c("tab bullet with child then shift", [at(5, 3), key("Tab", "Shift+Tab"), type("X")], swap("b:bull two", "b:bulX|l two")),
	c("shift tab deep", [at(6, 3), key("Shift+Tab"), type("X")], swap(".b:bull deep", "b:bulX|l deep"), true),
	c("shift tab at top", [at(5, 3), key("Shift+Tab"), type("X")], swap("b:bull two", "b:bulX|l two")),
	c("tab number and todo", [at(9, 3), key("Tab"), at(11, 2), key("Tab"), type("X")], swap("n:num two", ".n:num two").replace("x:todo two", ".x:toX|do two")),
	c("tab across selection", [at(5, 2, 7, 3), key("Tab")], null),
	c("tab p under bullet", [at(7, -1), key("Enter", "Enter", "Tab"), type("X")], null),
	c("tab in p", [at(0, 3), key("Tab"), type("X")], null),
	c("tab in code", [at(13, 0), key("Tab"), type("X")], null),
	c("shift tab in code", [at(13, 0), key("Tab", "Shift+Tab"), type("X")], null),
	c("tab new deeper list", [...fresh, type("- a"), key("Enter", "Tab"), type("b"), key("Enter", "Tab"), type("c"), key("Enter", "Shift+Tab"), type("d"), key("Enter", "Enter"), type("e")], "b:a / .b:b / ..b:c / .b:d / b:e|", true),
	c("tab todos", [...fresh, type("[] a"), key("Enter", "Tab"), type("b"), key("Enter"), type("c"), key("Enter", "Shift+Tab"), type("d")], "t:a / .t:b / .t:c / t:d|"),

	c("type over several", [at(0, 5, 2, 4), type("XY")], swap("p:First line / h1:Head one / h2:Head two", "p:FirstXY| two"), true),
	c("type over backwards", [at(2, 4, 0, 5), type("XY")], swap("p:First line / h1:Head one / h2:Head two", "p:FirstXY| two")),
	c("delete several", [at(4, 4, 7, 4), key("Delete"), type("X")], swap(B, "b:bullX| three"), true),
	c("delete parent to child", [at(4, 4, 5, -1), key("Backspace"), type("X")], null),
	c("delete whole lines to next start", [at(4, 0, 7, 0), key("Backspace"), type("X")], null),
	c("enter over several", [at(0, 5, 2, 4), key("Enter"), type("X")], null),
	c("cut several and paste back", [at(0, 5, 5, 4), key("ControlOrMeta+x", "ControlOrMeta+v"), type("X")], swap("b:bull two", "b:bullX| two"), true),
	c("copy list paste below", [at(4, 0, 7, -1), key("ControlOrMeta+c"), at(14, -1), key("Enter", "ControlOrMeta+v"), type("X")], `${WHOLE} / ${B}X|`, true),
	c("copy words paste mid", [at(0, 0, 0, 5), key("ControlOrMeta+c"), at(14, 4), key("ControlOrMeta+v"), type("X")], swap(L, "p:LastFirstX| line")),
	c("copy half lines paste mid", [at(0, 6, 1, 4), key("ControlOrMeta+c"), at(14, 4), key("ControlOrMeta+v"), type("X")], null),
	c("copy list paste mid of bullet", [at(4, 0, 5, -1), key("ControlOrMeta+c"), at(7, 4), key("ControlOrMeta+v"), type("X")], null),
	c("copy list into an empty bullet", [at(4, 0, 5, -1), key("ControlOrMeta+c"), at(7, -1), key("Enter", "ControlOrMeta+v"), type("X")], null),
	c("select all paste back", [at(0, 2), key("ControlOrMeta+a", "ControlOrMeta+a", "ControlOrMeta+c"), at(14, -1), key("Enter", "ControlOrMeta+v")], null),
	c("type over one block's words", [at(0, 0, 0, 5), type("Second")], swap(P, "p:Second| line"), true),
	c("type over whole block", [at(1, 0, 1, -1), type("New")], swap("h1:Head one", "h1:New|")),
	c("bold over several then type", [at(0, 6, 1, 4), key("ControlOrMeta+b")], null),
	c("bold word then go on", [...fresh, type("a "), key("ControlOrMeta+b"), type("b"), key("ControlOrMeta+b"), type(" c")], "p:a b c|{bold=b}"),
	c("type at the end of bold", [...fresh, type("a **b** c"), key("ArrowLeft", "ArrowLeft"), type("X")], null),

	c("paste text lines", [...fresh, paste("one\ntwo\n\nthree")], null, true),
	c("paste markdown", [...fresh, paste("# Title\n\nSome **bold** words\n\n- a\n  - b\n- c\n\n1. x\n2. y\n\n- [ ] t\n\n> q\n\n```js\nx\n```\n")], null, true),
	c("paste markdown mid line", [at(0, 5), paste("- a\n- b"), type("X")], null),
	c("paste list on a bullet", [at(7, -1), key("Enter"), paste("- a\n- b"), type("X")], null),
	c("paste html", [...fresh, paste("Title Some bold link a b", '<meta charset="utf-8"><h2>Title</h2><p>Some <b>bold</b> and <i>it</i> <a href="https://example.com">link</a></p><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol><li>x</li></ol><p></p><p>end</p>')], null, true),
	c("paste html of a word processor", [...fresh, paste("x", '<b style="font-weight:normal" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700">Bold</span><span style="font-weight:400"> and </span><span style="font-style:italic">slanted</span></p><br><ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span>one</span></p></li><ul><li dir="ltr" aria-level="2"><p><span>two</span></p></li></ul></ul></b>')], null),
	c("paste html inline mid", [at(0, 5), paste("bold", "<b>bold</b>"), type("X")], null),
	c("paste address over words", [at(0, 0, 0, 5), paste("https://example.com/a")], "", true),
	c("paste address alone", [at(0, -1), paste(" https://example.com/a"), type(" X")], null),
	c("paste over several", [at(0, 5, 2, 4), paste("XY"), type("Z")], swap("p:First line / h1:Head one / h2:Head two", "p:FirstXYZ| two")),
	c("paste lines in a todo", [at(10, -1), paste("a\nb\nc"), type("X")], null),
	c("paste in code", [at(13, 0), paste("# a\n- b\n"), type("X")], null),
	c("paste windows lines", [...fresh, paste("one\r\ntwo\r\n\r\nthree\r\n")], null),

	c("arrows down through", [at(0, 3), key("ArrowDown"), type("1"), key("ArrowDown"), type("2"), key("ArrowDown"), type("3")], null, true),
	c("arrow right across", [at(0, -1), key("ArrowRight"), type("X")], swap("h1:Head one", "h1:X|Head one"), true),
	c("arrow left across", [at(1, 0), key("ArrowLeft"), type("X")], swap(P, "p:First lineX|")),
	c("arrow right across bullets", [at(4, -1), key("ArrowRight"), type("X")], swap("b:bull two", "b:X|bull two")),
	c("arrow left across todo", [at(11, 0), key("ArrowLeft"), type("X")], swap("t:todo one", "t:todo oneX|")),
	c("arrow right into code", [at(12, -1), key("ArrowRight"), type("X")], null),
	c("arrow through an empty", [at(0, -1), key("Enter", "Enter", "ArrowUp"), type("X")], swap(P, "p:First line / p:X| / p:")),
	c("shift down twice delete", [at(0, 0), key("Shift+ArrowDown", "Shift+ArrowDown", "Backspace")], null, true),
	c("shift right across", [at(0, -1), key("Shift+ArrowRight", "Shift+ArrowRight", "Backspace")], null),
	c("shift end", [at(0, 3), key("Shift+End"), type("X")], swap(P, "p:FirX|")),
	c("home end", [at(0, 3), key("End"), type("X"), key("Home"), type("Y")], swap(P, "p:Y|First lineX")),
	c("cmd a once", [at(0, 3), key("ControlOrMeta+a"), type("X")], swap(P, "p:X|"), true),
	c("cmd a twice type", [at(0, 3), key("ControlOrMeta+a", "ControlOrMeta+a"), type("X")], null, true),
	c("cmd a twice cut paste", [at(0, 3), key("ControlOrMeta+a", "ControlOrMeta+a", "ControlOrMeta+x"), wait(200), key("ControlOrMeta+v")], null, true),
	c("cmd a twice delete then undo", [at(0, 3), key("ControlOrMeta+a", "ControlOrMeta+a", "Backspace", "ControlOrMeta+z")], null, true),

	c("undo typing caret", [at(0, 5), type("abc"), key("ControlOrMeta+z")], swap(P, "p:First| line"), true),
	c("undo split", [at(0, 5), key("Enter", "ControlOrMeta+z")], swap(P, "p:First| line"), true),
	c("undo split redo", [at(0, 5), key("Enter", "ControlOrMeta+z", "ControlOrMeta+Shift+z")], swap(P, "p:First / p:| line")),
	c("undo join", [at(1, 0), key("Backspace", "Backspace", "ControlOrMeta+z", "ControlOrMeta+z")], swap("h1:Head one", "h1:|Head one"), true),
	c("undo several deleted", [at(4, 4, 7, 4), key("Delete", "ControlOrMeta+z")], null, true),
	c("undo type over", [at(0, 0, 2, 4), type("XY"), key("ControlOrMeta+z")], null),
	c("undo paste", [at(0, 5), paste("a\nb"), key("ControlOrMeta+z")], swap(P, "p:First| line")),
	c("undo tab", [at(5, 3), key("Tab", "ControlOrMeta+z")], swap("b:bull two", "b:bul|l two")),
	c("undo all the way", [at(0, -1), type(" a"), key("Enter"), type("- b"), key("Enter", "Tab"), type("c **d** e"), ...Array(12).fill(key("ControlOrMeta+z"))], swap(P, "p:First line|"), true),
	c("undo all redo all", [at(0, -1), type(" a"), key("Enter"), type("- b"), key("Enter", "Tab"), type("c **d** e"), ...Array(12).fill(key("ControlOrMeta+z")), ...Array(12).fill(key("ControlOrMeta+Shift+z"))], swap(P, "p:First line a / b:b / .b:c d e|{bold=d}")),
	c("undo after a save", [at(0, -1), type(" a"), wait(2500), type(" b"), wait(2500), key("ControlOrMeta+z"), key("ControlOrMeta+z")], swap(P, "p:First line|")),
]

const open = async (page: Page, n: string) => {
	await page.goto(new URL(`/doc/wr_${n}`, page.url()).href)
	await page.waitForFunction(() => document.querySelectorAll("[data-block]").length > 0 && document.querySelector('[contenteditable="true"] [data-block]') !== null, undefined, { timeout: 60_000 })
	await page.waitForTimeout(250)
}

export default async (page: Page) => {
	const width = page.viewportSize()!.width
	const narrow = width < 600
	const size = narrow ? "narrow" : "wide"
	if (!narrow) await page.setViewportSize({ width: 1440, height: 900 })
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
	let n = 0
	let bad = 0
	for (const one of CASES) {
		if (narrow && one.phone !== true) continue
		n++
		try {
			await open(page, `${size}_${n}`)
			for (const step of one.do) await step(page)
			await page.waitForTimeout(60)
			const now = await read(page)
			const plain = await read(page, false)
			// straight away: what was typed has not been saved by the pause after typing
			await open(page, `${size}_${n}`)
			let after = await read(page, false)
			if (after !== plain) {
				await page.waitForTimeout(2500)
				const later = await read(page, false)
				after = later === plain ? `LATE ${after}` : later
			}
			const trim = (s: string) => s.replace(H, "H").replace(B, "B").replace(N, "N").replace(T, "T").replace(Q, "Q").replace(C, "C").replace(L, "L").replaceAll(" / ", " / ")
			const said = one.want === null ? "LOOK" : one.want === "" ? "LOOK" : one.want === now ? "ok" : "BAD"
			if (said === "BAD") bad++
			console.log(` ok ${width} ${said} ${one.name} => ${trim(now)}${said === "BAD" ? ` WANTED ${trim(one.want!)}` : ""}`)
			if (after !== plain) {
				bad++
				console.log(` ok ${width} RELOAD ${one.name} => ${trim(after)} WAS ${trim(plain)}`)
			}
		} catch (error) {
			bad++
			console.log(` BAD ${width} THREW ${one.name} ${String(error).slice(0, 300).replaceAll("\n", " ")}`)
		}
	}
	console.log(` ok ${width} done ${n} cases, ${bad} to look at`)
}
