import type { KiraController } from "./kira-runtime"
import { loadScreens, mountKiraWindow } from "./kira-runtime"

const isTouch = window.matchMedia("(pointer: coarse)").matches
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
const enterGlyph = isTouch ? "" : " ↵"

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		window.setTimeout(resolve, reducedMotion ? 0 : ms)
	})

const escapeHtml = (value: string): string =>
	value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

const isElement = (value: unknown): value is Element =>
	typeof value === "object" && value !== null && "closest" in value

type ToolId =
	| "issues"
	| "docs"
	| "designs"
	| "whiteboards"
	| "chat"
	| "code"
	| "automations"
	| "bots"

interface EnterTarget {
	readonly container: HTMLElement
	readonly run: () => void
}

const enterTargets: Array<EnterTarget> = []

const distanceToViewportCenter = (target: EnterTarget): number => {
	const rect = target.container.getBoundingClientRect()
	if (rect.bottom < 0 || rect.top > window.innerHeight) {
		return Number.POSITIVE_INFINITY
	}
	return Math.abs((rect.top + rect.bottom) / 2 - window.innerHeight / 2)
}

document.addEventListener("keydown", (event) => {
	if (event.key !== "Enter") {
		return
	}
	if (isElement(event.target) && event.target.closest("input,textarea,a,button,[role=tab]")) {
		return
	}
	const nearest = [...enterTargets].sort(
		(a, b) => distanceToViewportCenter(a) - distanceToViewportCenter(b),
	)[0]
	if (nearest !== undefined && Number.isFinite(distanceToViewportCenter(nearest))) {
		event.preventDefault()
		nearest.run()
	}
})

/* ---------- Per-App Claude MCP Scripts ---------- */
interface McpCall {
	readonly fn: string
	readonly args: string
	readonly lines: ReadonlyArray<readonly ["ok" | "r", string]>
}

interface McpStep {
	readonly label: string
	readonly call: McpCall
	readonly then?: McpCall
	readonly go: string
	readonly after: boolean
}

const ATLAS_CHAT = `/bots/chats/chat_${"1".repeat(32)}`

const APP_MCP_STEPS: ReadonlyMap<ToolId, ReadonlyArray<McpStep>> = new Map([
	[
		"issues",
		[
			{
				label: "Search",
				call: {
					fn: "search",
					args: '{ query: "safari" }',
					lines: [["r", "KIR-11  Deploy button does nothing on Safari"]],
				},
				go: "/issue/KIR-11",
				after: false,
			},
			{
				label: "File issue",
				call: {
					fn: "act",
					args: 'IssueFile { title: "Link release notes", project: "Website" }',
					lines: [["ok", "✓ Filed KIR-12 in Website"]],
				},
				go: "/issue/KIR-12",
				after: true,
			},
			{
				label: "Board view",
				call: {
					fn: "read",
					args: '{ issues: "board" }',
					lines: [["ok", "✓ 11 issues · In Progress (3), Todo (4), Done (1)"]],
				},
				go: "/issues?view=board",
				after: false,
			},
		],
	],
	[
		"docs",
		[
			{
				label: "Suggest edit",
				call: {
					fn: "act",
					args: 'DocSuggest { doc: "Changelog 1.0", summary: "Add launch checks" }',
					lines: [["ok", "✓ Suggested 1 change on Changelog 1.0 · Accept or reject"]],
				},
				go: "/doc/doc_notes",
				after: true,
			},
			{
				label: "Open guide",
				call: {
					fn: "read",
					args: '{ doc: "Self-hosting guide" }',
					lines: [["ok", "✓ Self-hosting guide · bun run deploy --stage live_you"]],
				},
				go: "/doc/doc_runbook",
				after: false,
			},
			{
				label: "Changelog",
				call: {
					fn: "read",
					args: '{ doc: "Changelog 1.0" }',
					lines: [["ok", "✓ Changelog 1.0 · tracked in KIR-3, KIR-2"]],
				},
				go: "/doc/doc_notes",
				after: false,
			},
		],
	],
	[
		"designs",
		[
			{
				label: "Draw hero",
				call: {
					fn: "act",
					args: 'DesignDraw { design: "Landing hero", html: "<div>Open source…</div>" }',
					lines: [["ok", "✓ Drew on Landing hero"]],
				},
				then: {
					fn: "act",
					args: 'DesignChange { layer: "title", size: "48px" }',
					lines: [["ok", "✓ Updated title + CTA layers"]],
				},
				go: "/design/doc_design",
				after: true,
			},
			{
				label: "Undo edit",
				call: {
					fn: "act",
					args: 'HistoryUndo { design: "Landing hero", steps: 1 }',
					lines: [["ok", "✓ Reverted Landing hero to previous version"]],
				},
				go: "/design/doc_design",
				after: false,
			},
		],
	],
	[
		"whiteboards",
		[
			{
				label: "Add sticky",
				call: {
					fn: "act",
					args: 'BoardDraw { board: "Launch flow", sticky: "CI green ✓" }',
					lines: [["ok", "✓ Added CI green ✓ + arrow to Launch flow"]],
				},
				go: "/whiteboard/wb_launch",
				after: true,
			},
			{
				label: "All boards",
				call: {
					fn: "list",
					args: '{ kind: "whiteboards" }',
					lines: [["r", "Launch flow · MCP architecture"]],
				},
				go: "/whiteboards",
				after: false,
			},
			{
				label: "Open flow",
				call: {
					fn: "read",
					args: '{ board: "Launch flow" }',
					lines: [["ok", "✓ Launch flow · Freeze 1.0 → Ship 1.0"]],
				},
				go: "/whiteboard/wb_launch",
				after: false,
			},
		],
	],
	[
		"chat",
		[
			{
				label: "Post update",
				call: {
					fn: "act",
					args: 'MessagePost { channel: "#launch", body: "Hero + KIR-12 done" }',
					lines: [["ok", "✓ Posted in #launch as Claude (for Ana)"]],
				},
				go: "/chat/c_launch",
				after: true,
			},
			{
				label: "Check #support",
				call: {
					fn: "read",
					args: '{ channel: "#support", limit: 10 }',
					lines: [["r", "Theo: Safari 18 fix confirmed · kira/s_fix ready"]],
				},
				go: "/chat/c_support",
				after: false,
			},
			{
				label: "Back to #launch",
				call: {
					fn: "read",
					args: '{ channel: "#launch", limit: 10 }',
					lines: [["ok", "✓ #launch · 6 messages · 9 of 11 done"]],
				},
				go: "/chat/c_launch",
				after: false,
			},
		],
	],
	[
		"code",
		[
			{
				label: "Inspect trace",
				call: {
					fn: "read",
					args: '{ session: "s_fix", trace: true }',
					lines: [["ok", "✓ kira/s_fix · 1 file +2 -2 · 4 tests passing"]],
				},
				go: "/code/s_fix",
				after: true,
			},
			{
				label: "Rate limit",
				call: {
					fn: "read",
					args: '{ session: "s_rate" }',
					lines: [["ok", "✓ kira/s_rate · 60 req/min limit · 6 tests passing"]],
				},
				go: "/code/s_rate",
				after: false,
			},
			{
				label: "CSV export",
				call: {
					fn: "read",
					args: '{ session: "s_csv" }',
					lines: [["ok", "✓ kira/s_csv · RFC 4180 export · 5 tests passing"]],
				},
				go: "/code/s_csv",
				after: false,
			},
		],
	],
	[
		"automations",
		[
			{
				label: "All rules",
				call: {
					fn: "list",
					args: '{ automations: "all" }',
					lines: [["ok", "✓ 4 active automations · $1.00 spend cap each"]],
				},
				go: "/automations",
				after: false,
			},
			{
				label: "Trigger run",
				call: {
					fn: "act",
					args: 'AutomationRun { name: "Triage new bug reports" }',
					lines: [["ok", "✓ #4 · Done · $0.01 of $1.00"]],
				},
				go: "/automations/runs",
				after: true,
			},
		],
	],
	[
		"bots",
		[
			{
				label: "Ask Atlas",
				call: {
					fn: "act",
					args: 'BotAsk { bot: "Atlas", q: "blockers for 1.0?" }',
					lines: [["ok", "✓ Atlas checked 3 blockers: KIR-11, KIR-2, KIR-3"]],
				},
				go: ATLAS_CHAT,
				after: false,
			},
			{
				label: "Audit log",
				call: {
					fn: "read",
					args: '{ bots: "sessions" }',
					lines: [["ok", "✓ Every bot edit logged · 1-click undo"]],
				},
				go: "/bots",
				after: false,
			},
			{
				label: "All bots",
				call: {
					fn: "list",
					args: '{ bots: "yours" }',
					lines: [["ok", "✓ Atlas, Standup, Triage, Docs Writer · Ready"]],
				},
				go: "/bots/yours",
				after: false,
			},
		],
	],
])

const routeToToolId = (route: string): ToolId => {
	if (route.startsWith("/doc")) {
		return "docs"
	}
	if (route.startsWith("/design")) {
		return "designs"
	}
	if (route.startsWith("/whiteboard")) {
		return "whiteboards"
	}
	if (route.startsWith("/chat")) {
		return "chat"
	}
	if (route.startsWith("/code")) {
		return "code"
	}
	if (route.startsWith("/automation")) {
		return "automations"
	}
	if (route.startsWith("/bot")) {
		return "bots"
	}
	return "issues"
}

/* ---------- Unified Interactive Kira Window & "Own your" Rail ---------- */
const kiraWin = document.getElementById("kira-kwin")
let kiraCtrl: KiraController | null = null
let onAppChanged: ((toolId: ToolId) => void) | null = null

const flashKira = (): void => {
	if (!kiraWin) {
		return
	}
	kiraWin.classList.remove("mcp-flash")
	void kiraWin.offsetWidth
	kiraWin.classList.add("mcp-flash")
	window.setTimeout(() => {
		kiraWin.classList.remove("mcp-flash")
	}, 700)
}

const suiteItems = [...document.querySelectorAll<HTMLButtonElement>("[data-suite-id]")]

const syncSuiteRail = (route: string, scrollTab = false): void => {
	const toolId = routeToToolId(route)
	for (const item of suiteItems) {
		const active = item.dataset.suiteId === toolId
		item.classList.toggle("active", active)
		item.setAttribute("aria-selected", active ? "true" : "false")
		if (active && scrollTab && window.matchMedia("(max-width: 960px)").matches) {
			item.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" })
		}
	}
	onAppChanged?.(toolId)
}

const activateSuiteItem = (button: HTMLButtonElement): void => {
	const route = button.dataset.suiteRoute ?? "/issues"
	kiraCtrl?.show(route, false, false)
	syncSuiteRail(route, true)
}

const initSuiteRail = (): void => {
	suiteItems.forEach((button, index) => {
		button.addEventListener("click", () => activateSuiteItem(button))
		button.addEventListener("keydown", (event) => {
			if (event.key === "ArrowDown" || event.key === "ArrowRight") {
				event.preventDefault()
				const next = suiteItems[(index + 1) % suiteItems.length]
				if (next) {
					next.focus()
					activateSuiteItem(next)
				}
			} else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
				event.preventDefault()
				const prev = suiteItems[(index - 1 + suiteItems.length) % suiteItems.length]
				if (prev) {
					prev.focus()
					activateSuiteItem(prev)
				}
			}
		})
	})
}

/* ---------- Floating Draggable Per-App Claude MCP Terminal ---------- */
const initDraggableTerminal = (term: HTMLElement, handle: HTMLElement): void => {
	const stage = document.getElementById("suite-stage")
	let offsetX = 0
	let offsetY = 0
	let dragPointerId: number | null = null
	let startClientX = 0
	let startClientY = 0
	let baseX = 0
	let baseY = 0

	const applyPosition = (): void => {
		term.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`
	}

	const clampOffsets = (nextX: number, nextY: number): readonly [number, number] => {
		if (!stage) {
			return [nextX, nextY]
		}
		const maxLeft = -(stage.clientWidth - term.offsetWidth + 32)
		const maxRight = 24
		const maxUp = -(stage.clientHeight - term.offsetHeight + 16)
		const maxDown = 48
		return [Math.min(maxRight, Math.max(maxLeft, nextX)), Math.min(maxDown, Math.max(maxUp, nextY))]
	}

	handle.addEventListener("pointerdown", (event) => {
		if (window.matchMedia("(max-width: 960px)").matches || event.button !== 0) {
			return
		}
		dragPointerId = event.pointerId
		startClientX = event.clientX
		startClientY = event.clientY
		baseX = offsetX
		baseY = offsetY
		term.classList.remove("snapping")
		term.classList.add("dragging")
		handle.setPointerCapture(event.pointerId)
	})

	handle.addEventListener("pointermove", (event) => {
		if (dragPointerId !== event.pointerId) {
			return
		}
		const [clampedX, clampedY] = clampOffsets(
			baseX + (event.clientX - startClientX),
			baseY + (event.clientY - startClientY),
		)
		offsetX = clampedX
		offsetY = clampedY
		applyPosition()
	})

	const stopDrag = (event: PointerEvent): void => {
		if (dragPointerId !== event.pointerId) {
			return
		}
		dragPointerId = null
		term.classList.remove("dragging")
		if (handle.hasPointerCapture(event.pointerId)) {
			handle.releasePointerCapture(event.pointerId)
		}
	}

	handle.addEventListener("pointerup", stopDrag)
	handle.addEventListener("pointercancel", stopDrag)

	handle.addEventListener("dblclick", () => {
		if (window.matchMedia("(max-width: 960px)").matches) {
			return
		}
		offsetX = 0
		offsetY = 0
		term.classList.add("snapping")
		applyPosition()
	})
}

const initMcpTerminal = (): void => {
	const term = document.getElementById("mcp-terminal")
	const dragHandle = document.getElementById("mcp-drag")
	const titleEl = document.getElementById("mtitle")
	const log = document.getElementById("mlog")
	const nextBtn = document.getElementById("mnext")
	const cmd = document.getElementById("mcmd")
	const btnLabel = document.getElementById("mbtn")

	if (!term || !log || !nextBtn || !cmd || !btnLabel) {
		return
	}

	if (dragHandle) {
		initDraggableTerminal(term, dragHandle)
	}

	let activeApp: ToolId = "issues"
	let stepIndex = 0
	let busy = false
	let runToken = 0

	const getSteps = (): ReadonlyArray<McpStep> => APP_MCP_STEPS.get(activeApp) ?? []

	const appendLine = (cls: string, html: string): HTMLDivElement => {
		const div = document.createElement("div")
		div.className = cls
		div.innerHTML = html
		log.append(div)
		log.scrollTop = log.scrollHeight
		return div
	}

	const syncUi = (): void => {
		const steps = getSteps()
		const previewStep = steps[stepIndex] ?? steps[0]
		if (previewStep) {
			cmd.textContent = `${previewStep.call.fn} ${previewStep.call.args}`
			btnLabel.textContent = `${previewStep.label}${enterGlyph}`
		}
		if (titleEl) {
			titleEl.textContent = `claude — mcp · ${activeApp}`
		}
	}

	const switchApp = (toolId: ToolId, force = false): void => {
		if (!force && toolId === activeApp) {
			return
		}
		runToken += 1
		busy = false
		nextBtn.classList.remove("busy")
		activeApp = toolId
		stepIndex = 0
		log.innerHTML = ""
		appendLine("note", `# Connected to kira/${escapeHtml(toolId)} over MCP.`)
		syncUi()
	}

	const typeCall = async (call: McpCall, token: number): Promise<boolean> => {
		const row = appendLine(
			"call",
			`<span class="pr-inline">›</span> <b>${escapeHtml(call.fn)}</b> `,
		)
		for (let pos = 0; pos <= call.args.length; pos += 4) {
			if (token !== runToken) {
				return false
			}
			row.innerHTML = `<span class="pr-inline">›</span> <b>${escapeHtml(call.fn)}</b> ${escapeHtml(call.args.slice(0, pos))}`
			log.scrollTop = log.scrollHeight
			await sleep(8)
		}
		if (token !== runToken) {
			return false
		}
		row.innerHTML = `<span class="pr-inline">›</span> <b>${escapeHtml(call.fn)}</b> ${escapeHtml(call.args)}`
		await sleep(200)
		if (token !== runToken) {
			return false
		}
		for (const [kind, text] of call.lines) {
			appendLine(kind === "ok" ? "r ok" : "r", escapeHtml(text))
		}
		return true
	}

	const runNextStep = async (): Promise<void> => {
		if (busy) {
			return
		}
		const steps = getSteps()
		if (steps.length === 0) {
			return
		}

		const token = ++runToken
		busy = true
		nextBtn.classList.add("busy")

		if (stepIndex >= steps.length) {
			log.innerHTML = ""
			stepIndex = 0
		}

		const step = steps[stepIndex]
		if (!step) {
			busy = false
			nextBtn.classList.remove("busy")
			return
		}

		const okFirst = await typeCall(step.call, token)
		if (!okFirst) {
			return
		}
		if (step.then) {
			await sleep(140)
			const okSecond = await typeCall(step.then, token)
			if (!okSecond) {
				return
			}
		}
		await sleep(100)
		if (token !== runToken) {
			return
		}

		kiraCtrl?.show(step.go, step.after)
		flashKira()

		stepIndex += 1
		if (stepIndex === steps.length) {
			appendLine("note", "# Recorded as Claude (for Ana) · undoable.")
		}

		busy = false
		nextBtn.classList.remove("busy")
		syncUi()
	}

	nextBtn.addEventListener("click", () => {
		void runNextStep()
	})

	enterTargets.push({
		container: term,
		run: () => {
			void runNextStep()
		},
	})

	onAppChanged = (toolId) => {
		switchApp(toolId)
	}
	switchApp("issues", true)
}

/* ---------- Deploy Terminal & Copy Button ---------- */
const DEPLOY_STEPS: ReadonlyArray<
	readonly [string, ReadonlyArray<readonly ["d" | "ok" | "", string]>]
> = [
	["git clone https://github.com/checkfu/kira && cd kira", [["d", "Cloning into 'kira'…"]]],
	["bun install", [["d", "382 packages installed"]]],
	[
		"bun run deploy --stage live_you",
		[
			["d", "Signing in to Cloudflare…"],
			["", "[KiraServer] created"],
			["", "[Files] created"],
			["", "[App] created  behind Cloudflare Access"],
			["", "[Door] created"],
			["ok", "{ app: 'https://kira-app-live.your-account.workers.dev',"],
			["ok", "  door: 'https://kira-door-live.your-account.workers.dev' }"],
		],
	],
]

const initDeployTerminal = (): void => {
	const term = document.getElementById("dep")
	const log = document.getElementById("dlog")
	const nextBtn = document.getElementById("dnext")
	const cmd = document.getElementById("dcmd")
	const btnLabel = document.getElementById("dbtn")

	if (!term || !log || !nextBtn || !cmd || !btnLabel) {
		return
	}

	let stepIndex = 0
	let busy = false

	const appendLine = (cls: string, text: string): HTMLDivElement => {
		const div = document.createElement("div")
		div.className = cls
		div.textContent = text
		log.append(div)
		log.scrollTop = log.scrollHeight
		return div
	}

	const syncPrompt = (): void => {
		const previewStep = DEPLOY_STEPS[stepIndex] ?? DEPLOY_STEPS[0]
		if (previewStep) {
			cmd.textContent = previewStep[0]
		}
		if (stepIndex === 0) {
			btnLabel.textContent = `Run${enterGlyph}`
		} else if (stepIndex >= DEPLOY_STEPS.length) {
			btnLabel.textContent = `Replay${enterGlyph}`
		} else {
			btnLabel.textContent = `Next${enterGlyph}`
		}
	}

	const runStep = async (): Promise<void> => {
		if (busy) {
			return
		}
		busy = true
		nextBtn.classList.add("busy")

		if (stepIndex >= DEPLOY_STEPS.length) {
			log.innerHTML = ""
			stepIndex = 0
		}

		const current = DEPLOY_STEPS[stepIndex]
		stepIndex += 1
		if (current) {
			const [commandText, output] = current
			const row = appendLine("call", "")
			for (let pos = 0; pos <= commandText.length; pos += 2) {
				row.textContent = `$ ${commandText.slice(0, pos)}`
				await sleep(14)
			}
			row.textContent = `$ ${commandText}`
			await sleep(200)
			for (const [kind, lineText] of output) {
				const cls = kind === "ok" ? "r ok" : kind === "d" ? "r dim" : "r"
				appendLine(cls, lineText)
				await sleep(180)
			}
			if (stepIndex === DEPLOY_STEPS.length) {
				appendLine("note", "# Kira is live in your Cloudflare account.")
			}
		}

		busy = false
		nextBtn.classList.remove("busy")
		syncPrompt()
	}

	nextBtn.addEventListener("click", () => {
		void runStep()
	})
	enterTargets.push({
		container: term,
		run: () => {
			void runStep()
		},
	})
	appendLine("note", "# Deploy Kira to your Cloudflare account.")
	syncPrompt()
}

const initCopyButton = (): void => {
	const btn = document.getElementById("copy-quickstart")
	if (!btn) {
		return
	}
	const copyText = async (): Promise<void> => {
		const text = btn.dataset.copy ?? ""
		try {
			await navigator.clipboard.writeText(text)
			btn.textContent = "Copied"
			btn.classList.add("copied")
			window.setTimeout(() => {
				btn.textContent = "Copy"
				btn.classList.remove("copied")
			}, 1600)
		} catch {
			btn.textContent = "Copy"
		}
	}
	btn.addEventListener("click", () => {
		void copyText()
	})
}

/* ---------- Boot ---------- */
initSuiteRail()
initMcpTerminal()
initDeployTerminal()
initCopyButton()

const screens = await loadScreens()
if (kiraWin) {
	kiraCtrl = mountKiraWindow(kiraWin, screens, syncSuiteRail)
}
