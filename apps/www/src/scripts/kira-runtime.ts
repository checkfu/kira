export type ScreenMap = ReadonlyMap<string, string>

export interface KiraController {
	readonly show: (route: string, after?: boolean, reset?: boolean) => void
	readonly setTheme: (theme: "light" | "dark") => void
}

const ATLAS_CHAT = `/bots/chats/chat_${"1".repeat(32)}`

const ROUTE_MAP = new Map<string, string>([
	["/", "/issues"],
	["/my-issues", "/my-issues"],
	["/docs", "/doc/doc_notes"],
	["/designs", "/design/doc_design"],
	["/chat", "/chat/c_launch"],
	["/code", "/code/s_fix"],
	["/bots/sessions", "/bots"],
	["/triage", "/issues"],
])

const BY_ARIA_LABEL = new Map<string, string>([
	["Home", "/issues"],
	["Docs", "/doc/doc_notes"],
	["Designs", "/design/doc_design"],
	["Whiteboards", "/whiteboard/wb_launch"],
	["Chat", "/chat/c_launch"],
	["Code", "/code/s_fix"],
	["Automations", "/automations/runs"],
	["Bots", "/bots/yours"],
])

const SIZES = {
	wide: [1180, 740] as const,
	narrow: [390, 480] as const,
}

const isElement = (value: unknown): value is Element =>
	typeof value === "object" && value !== null && "closest" in value

const parseScreenMap = (raw: unknown): ScreenMap => {
	const map = new Map<string, string>()
	if (typeof raw !== "object" || raw === null) {
		return map
	}
	for (const [key, value] of Object.entries(raw)) {
		if (typeof value === "string") {
			map.set(key, value)
		}
	}
	return map
}

let cachedScreens: Promise<ScreenMap> | null = null

export const loadScreens = (): Promise<ScreenMap> => {
	if (cachedScreens !== null) {
		return cachedScreens
	}
	cachedScreens = (async () => {
		const response = await fetch("/demo/screens.bin?v=7")
		if (!response.ok) {
			throw new Error(`Failed to load demo screens (${response.status})`)
		}
		const buffer = await response.arrayBuffer()
		const bytes = new Uint8Array(buffer)
		const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
		const text = isGzip
			? await new Response(
					new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
				).text()
			: new TextDecoder().decode(bytes)
		return parseScreenMap(JSON.parse(text))
	})()
	return cachedScreens
}

const normalizeRoute = (raw: string): string => {
	const trimmed = raw.replace(/^(\/issue\/[A-Z]+-\d+)\/.*$/u, "$1")
	return ROUTE_MAP.get(trimmed) ?? trimmed
}

const pickRoute = (screens: ScreenMap, raw: string, after: boolean): string | null => {
	const route = normalizeRoute(raw)
	if (after && screens.has(`wide:@${route}`)) {
		return `@${route}`
	}
	if (screens.has(`wide:${route}`)) {
		return route
	}
	// Direct match before normalization (e.g. clicking "All automations" at /automations)
	if (screens.has(`wide:${raw}`)) {
		return raw
	}
	return null
}

const sanitizeRenderedScreen = (container: HTMLElement): void => {
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
	let node: Node | null = walker.nextNode()
	while (node !== null) {
		if (node.nodeValue !== null && node.nodeValue.includes("Kira")) {
			node.nodeValue = node.nodeValue.replaceAll(/\bKira\b/gu, "kira")
		}
		node = walker.nextNode()
	}

	container.querySelectorAll("[aria-label*='Kira'],[title*='Kira']").forEach((el) => {
		for (const attr of ["aria-label", "title"]) {
			const val = el.getAttribute(attr)
			if (val !== null) {
				el.setAttribute(attr, val.replaceAll(/\bKira\b/gu, "kira"))
			}
		}
	})

	container.querySelectorAll("*").forEach((el) => {
		const text = el.textContent ?? ""
		if (
			el.childElementCount === 0 &&
			/taking longer than it should|can(?:'t|not) open a pull request/u.test(text)
		) {
			let target: Element | null = el
			for (let i = 0; i < 3 && target.parentElement !== null; i++) {
				target = target.parentElement
			}
			target.remove()
		} else if (
			el.childElementCount === 0 &&
			/Couldn't read (this workspace's address|the files)|Reading this workspace's address/u.test(
				text,
			)
		) {
			el.remove()
		}
	})

	container.querySelectorAll("input,textarea").forEach((field) => {
		field.setAttribute("tabindex", "-1")
		field.setAttribute("readonly", "")
	})
}

export const mountKiraWindow = (
	win: HTMLElement,
	screens: ScreenMap,
	onRouteChange?: (route: string) => void,
): KiraController | null => {
	const narrowOk = !win.hasAttribute("data-wide")
	win.innerHTML =
		'<div class="kwin-bar"><i></i><i></i><i></i><button type="button" class="back" aria-label="Back" disabled>←</button><span class="kwin-t">kira</span></div><div class="kwin-view"><div class="kscreen"></div><div class="ktoast" role="status"></div></div>'

	const view = win.querySelector<HTMLElement>(".kwin-view")
	const screen = win.querySelector<HTMLElement>(".kscreen")
	const back = win.querySelector<HTMLButtonElement>(".back")
	const titleEl = win.querySelector<HTMLElement>(".kwin-t")
	const toast = win.querySelector<HTMLElement>(".ktoast")

	if (!view || !screen || !back || !titleEl || !toast) {
		return null
	}

	let currentRoute = pickRoute(screens, win.dataset.start ?? "/issues", false) ?? "/issues"
	let currentSize: "wide" | "narrow" = "wide"
	let afterState = false
	const historyStack: Array<string> = []
	let toastTimer: number | undefined

	const draw = (): void => {
		currentSize =
			narrowOk && win.clientWidth < 560 && !/design|whiteboard/u.test(currentRoute)
				? "narrow"
				: "wide"
		const [width, height] = SIZES[currentSize]
		const scale =
			view.clientWidth > 0
				? currentSize === "narrow"
					? view.clientWidth / width
					: Math.min(1, view.clientWidth / width)
				: 1
		screen.style.width = `${width}px`
		screen.style.height = `${height}px`
		screen.style.transform = `scale(${scale})`
		const crop = Number(win.dataset.crop ?? "1") || 1
		view.style.height = `${Math.round(height * scale * crop)}px`
	}

	const say = (message: string, event?: MouseEvent): void => {
		if (event) {
			const rect = view.getBoundingClientRect()
			toast.style.top = `${Math.min(rect.height - 40, Math.max(8, event.clientY - rect.top + 16))}px`
			toast.style.bottom = "auto"
		}
		toast.textContent = message
		toast.classList.add("on")
		window.clearTimeout(toastTimer)
		toastTimer = window.setTimeout(() => {
			toast.classList.remove("on")
		}, 1600)
	}

	const show = (route: string, isBack = false): void => {
		if (!isBack && currentRoute !== "" && route !== currentRoute && screen.innerHTML !== "") {
			historyStack.push(currentRoute)
			if (historyStack.length > 30) {
				historyStack.shift()
			}
		}
		back.disabled = historyStack.length === 0
		currentRoute = route
		draw()

		const html = screens.get(`${currentSize}:${route}`) ?? screens.get(`wide:${route}`) ?? ""
		screen.innerHTML = html.replaceAll(/ autofocus(="[^"]*")?/gu, "")
		sanitizeRenderedScreen(screen)

		const breadcrumb = screen.querySelector('[aria-label="Breadcrumb"]')
		const parts: Array<string> = []
		if (breadcrumb) {
			for (const node of breadcrumb.querySelectorAll("a,span,li,div")) {
				const text = node.textContent?.trim() ?? ""
				if (node.children.length === 0 && text.length > 1) {
					parts.push(text)
				}
			}
		}
		const cleanRoute = route.replace("@", "")
		const cleanSegment = cleanRoute.split("/")[1] ?? "workspace"
		titleEl.textContent = `kira · ${parts.at(-1) ?? breadcrumb?.textContent?.trim() ?? cleanSegment}`
		win.dataset.route = cleanRoute
		onRouteChange?.(cleanRoute)
	}

	const controller: KiraController = {
		show: (route: string, after?: boolean, reset?: boolean) => {
			if (after !== undefined) {
				afterState = after
			}
			const target = pickRoute(screens, route, afterState)
			if (reset) {
				historyStack.length = 0
			}
			if (target !== null && target !== currentRoute) {
				show(target)
			}
			if (reset) {
				historyStack.length = 0
				back.disabled = true
			}
		},
		setTheme: (theme: "light" | "dark") => {
			win.dataset.theme = theme
		},
	}

	back.addEventListener("click", () => {
		const previous = historyStack.pop()
		if (previous !== undefined) {
			show(previous, true)
		}
		back.disabled = historyStack.length === 0
	})

	const observer = new ResizeObserver(() => {
		const previousSize = currentSize
		draw()
		if (previousSize !== currentSize || screen.innerHTML === "") {
			show(currentRoute, true)
		}
	})
	observer.observe(win)

	draw()
	show(currentRoute, true)

	screen.addEventListener("click", (event) => {
		event.preventDefault()
		if (!isElement(event.target)) {
			return
		}
		const link = event.target.closest<HTMLAnchorElement>("a[href]")
		if (link) {
			const href = link.getAttribute("href")
			if (href !== null) {
				const picked = pickRoute(screens, href, afterState)
				if (picked !== null) {
					show(picked)
					return
				}
			}
		}

		const button = event.target.closest<HTMLElement>("button,[role=tab],[role=radio]")
		const text = button?.textContent?.trim()
		if (text === "Board") {
			controller.show("/issues?view=board")
			return
		}
		if (text === "List") {
			controller.show("/issues")
			return
		}
		if (text === "Open your conversation" && screens.has(`wide:${ATLAS_CHAT}`)) {
			controller.show(ATLAS_CHAT)
			return
		}

		const ariaLabel = event.target.closest("[aria-label]")?.getAttribute("aria-label")
		const mapped = ariaLabel ? BY_ARIA_LABEL.get(ariaLabel) : undefined
		if (mapped !== undefined) {
			controller.show(mapped)
			return
		}

		if (
			event.target.closest(
				"button,input,textarea,select,a,[role=button],[role=tab],[role=radio],[role=menuitem],[contenteditable],[tabindex]",
			)
		) {
			say("Read-only demo · deploy Kira to edit", event)
		}
	})

	screen.addEventListener(
		"submit",
		(event) => {
			event.preventDefault()
		},
		true,
	)

	return controller
}
