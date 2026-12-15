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
	c("NEW shift enter left at end", [at(0, -1), key("Shift+Enter")], null, true),
	c("NEW dash line in a p", [...fresh, type("List:"), key("Shift+Enter"), type("- milk"), key("Shift+Enter"), type("1. eggs")], null, true),
	c("NEW undone bullet kept as words", [...fresh, type("- "), key("ControlOrMeta+z"), type("x")], null),
	c("NEW cmd a twice then undo", [at(0, 3), key("ControlOrMeta+a", "ControlOrMeta+a"), type("New page"), key("ControlOrMeta+z")], null),
	c("NEW cmd a twice paste", [at(0, 3), key("ControlOrMeta+a", "ControlOrMeta+a"), paste("only this"), type("X")], null),
	c("NEW cmd a twice cut", [at(0, 3), key("ControlOrMeta+a", "ControlOrMeta+a", "ControlOrMeta+x"), wait(200)], null),
	c("NEW esc copy paste real", [at(5, 3), key("Escape", "ControlOrMeta+c"), wait(150), key("ControlOrMeta+v"), type("X")], null),
	c("NEW esc type", [at(5, 3), key("Escape"), type("X")], null),
	c("NEW tab over code lines", [at(13, 2, 13, 14), key("Tab"), type("")], null),
	c("NEW tab from code to p", [at(13, 2, 14, 3), key("Tab")], null),
	c("NEW real copy to the clipboard", [at(4, 0, 6, -1), key("ControlOrMeta+c"), at(0, 5), key("ControlOrMeta+v"), type("X")], null),
	c("NEW fence unknown word", [...fresh, type("```hello"), key("Enter"), type("x")], null),
	c("enter end bullet with child", [at(5, -1), key("Enter"), type("X")], null),

	c("md: snake and times", [...fresh, type("snake_case_name 2*3*4 a * b * c")], null),
	c("md: code block", [...fresh, type("```js"), key("Enter"), type("let x")], null, true),
	c("md: h1 to h2 by hashes", [at(1, 0), type("## ")], null),
	c("md: bullet to number", [at(4, 0), type("1. ")], null),
	c("md: h1 to bullet", [at(1, 0), type("- ")], null),
	c("md: number not one", [...fresh, type("3. three"), key("Enter"), type("four")], null),
	c("md: typed words that look like markdown stay", [...fresh, type("a"), key("Enter"), type("*star"), key("Enter"), type("1) no"), key("Enter", "Enter"), type("[x"), key("Enter"), type("<b>hi</b> & &amp;")], null),
	c("md: spaces at ends", [...fresh, type("  two in front and behind  "), key("Enter"), type("x")], null),

	c("tab bullet", [at(5, 3), key("Tab"), type("X")], null, true),
	c("shift tab at top", [at(5, 3), key("Shift+Tab"), type("X")], swap("b:bull two", "b:bulX|l two")),
	c("tab in code", [at(13, 0), key("Tab"), type("X")], null),
	c("shift tab in code", [at(13, 0), key("Tab", "Shift+Tab"), type("X")], null),

	c("cut several and paste back", [at(0, 5, 5, 4), key("ControlOrMeta+x", "ControlOrMeta+v"), type("X")], swap("b:bull two", "b:bullX| two"), true),
	c("copy half lines paste mid", [at(0, 6, 1, 4), key("ControlOrMeta+c"), at(14, 4), key("ControlOrMeta+v"), type("X")], null),
	c("copy list paste mid of bullet", [at(4, 0, 5, -1), key("ControlOrMeta+c"), at(7, 4), key("ControlOrMeta+v"), type("X")], null),
	c("select all paste back", [at(0, 2), key("ControlOrMeta+a", "ControlOrMeta+a", "ControlOrMeta+c"), at(14, -1), key("Enter", "ControlOrMeta+v")], null),

	c("paste html", [...fresh, paste("Title Some bold link a b", '<meta charset="utf-8"><h2>Title</h2><p>Some <b>bold</b> and <i>it</i> <a href="https://example.com">link</a></p><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol><li>x</li></ol><p></p><p>end</p>')], null, true),
	c("paste html of a word processor", [...fresh, paste("x", '<b style="font-weight:normal" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700">Bold</span><span style="font-weight:400"> and </span><span style="font-style:italic">slanted</span></p><br><ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span>one</span></p></li><ul><li dir="ltr" aria-level="2"><p><span>two</span></p></li></ul></ul></b>')], null),
	c("paste lines in a todo", [at(10, -1), paste("a\nb\nc"), type("X")], null),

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
	// the last words, the page reloaded or its tab closed right after the last key
	page.on("dialog", (d) => void d.accept())
	const tally: Record<string, Array<string>> = {}
	const note = (name: string, ok: boolean, was: string) => ((tally[name] ??= []).push(ok ? "kept" : `LOST(${was.slice(0, 40)})`))
	const times = narrow ? 3 : 10
	for (let i = 0; i < times; i++) {
		for (const [name, how, settle, more] of [["reload at once", "reload", 250, false], ["reload", "reload", 1500, false], ["close", "close", 1500, false], ["close at once", "close", 250, false], ["close while saving", "close", 1500, true]] as const) {
			n++
			try {
				let on = page
				if (how === "close") { on = await page.context().newPage(); await on.setViewportSize(page.viewportSize()!); await on.goto(page.url()) }
				await open(on, `${size}_${n}`)
				await on.waitForTimeout(settle)
				await at(0, -1)(on)
				await on.keyboard.type(" the last words")
				if (more) { await on.waitForTimeout(1503); await on.keyboard.type(" and more") }
				const want = `p:First line the last words${more ? " and more" : ""} /`
				if (how === "reload") { await on.reload(); await on.waitForFunction(() => document.querySelector("[data-block]") !== null); await on.waitForTimeout(2500) }
				else { await on.close({ runBeforeUnload: false }); await page.waitForTimeout(700); await open(page, `${size}_${n}`); await page.waitForTimeout(800); on = page }
				const now = await read(on, false)
				note(name, now.startsWith(want), now)
			} catch (error) { note(name, false, `threw ${String(error).slice(0, 80)}`) }
		}
	}
	for (const [name, all] of Object.entries(tally)) console.log(` ok ${width} LAST ${name}: ${all.filter((x) => x === "kept").length} of ${all.length} kept ${all.filter((x) => x !== "kept").join(" ")}`)

	// two tabs on one doc
	const two = async (name: string, go: (a: Page, b: Page) => Promise<unknown>) => {
		n++
		const b = await page.context().newPage()
		await b.setViewportSize(page.viewportSize()!)
		await b.goto(page.url())
		try {
			await open(page, `${size}_${n}`)
			await open(b, `${size}_${n}`)
			await page.waitForTimeout(1500)
			await go(page, b)
			await page.waitForTimeout(6000)
			const [x, y] = [await read(page), await read(b)]
			const said = await page.evaluate(() => document.body.innerText.match(/(changed while|Someone|not saved|kept)[^\n]*/g)?.join(" | ") ?? "")
			console.log(` ok ${width} TWO ${name} A=> ${x.split(" / h1")[0]} B=> ${y.split(" / h1")[0]} ${x.replaceAll(/[|[\]]/g, "") === y.replaceAll(/[|[\]]/g, "") ? "same" : "DIFFER"} said: ${said}`)
			await page.screenshot({ path: `.look/two-${width}-${n}.png` })
		} catch (error) { console.log(` BAD ${width} THREW two ${name} ${String(error).slice(0, 200)}`) }
		await b.close()
	}
	const slow = (p: Page, words: string) => p.keyboard.type(words, { delay: 90 })
	await two("neighbouring blocks at once", async (a, b) => { await at(0, -1)(a); await at(1, -1)(b); await Promise.all([slow(a, " one two three four five six seven"), slow(b, " uno dos tres cuatro cinco seis siete")]) })
	await two("same block, one end each", async (a, b) => { await at(0, -1)(a); await at(0, 0)(b); await Promise.all([slow(a, " one two three four five six"), slow(b, "uno dos tres cuatro cinco ")]) })
	await two("same block, one after the other", async (a, b) => { await at(0, -1)(a); await slow(a, " from A"); await a.waitForTimeout(4000); await at(0, 0)(b); await slow(b, "From B "); await b.waitForTimeout(4000); await slow(a, " again A") })
	await two("one adds lines above the other", async (a, b) => { await at(1, -1)(a); await at(0, -1)(b); await Promise.all([slow(a, " one two three four five six seven eight nine"), (async () => { for (let i = 0; i < 4; i++) { await b.keyboard.press("Enter"); await slow(b, `new ${i}`) } })()]) })
	await two("one deletes the block the other writes in", async (a, b) => { await at(0, -1)(a); await slow(a, " mine"); await at(0, 0, 0, -1)(b); await b.keyboard.press("Backspace"); await b.keyboard.press("Delete"); await slow(a, " more") })
	// how it looks, light and dark
	n++
	await open(page, `${size}_${n}`)
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme })
		await page.waitForTimeout(500)
		await at(5, 0, 11, 3)(page)
		await page.waitForTimeout(500)
		await page.screenshot({ path: `.look/doc-${width}-${colorScheme}.png`, fullPage: false })
	}
	await page.emulateMedia({ colorScheme: "light" })
	console.log(` ok ${width} done ${n} cases, ${bad} to look at`)
}
