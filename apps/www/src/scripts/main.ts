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
				label: "File issue",
				call: {
					fn: "act",
					args: 'IssueFile { title: "Fix mobile tab overflow on iOS Safari", project: "Website" }',
					lines: [["ok", "✓ Filed KIR-12 · In Progress · assigned to Theo"]],
				},
				go: "/issues",
				after: true,
			},
			{
				label: "Inspect KIR-12",
				call: {
					fn: "read",
					args: '{ issue: "KIR-12" }',
					lines: [["r", "KIR-12  Fix mobile tab overflow on iOS Safari"]],
				},
				go: "/issue/KIR-12",
				after: true,
			},
			{
				label: "Board view",
				call: {
					fn: "read",
					args: '{ issues: "board" }',
					lines: [["ok", "✓ 11 issues · In Progress (4), In Review (2), Todo (3)"]],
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
					args: 'DocSuggest { doc: "Changelog 1.0", summary: "Add verified launch checks" }',
					lines: [["ok", "✓ Proposed inline edit on Changelog 1.0 · Accept or reject"]],
				},
				go: "/doc/doc_notes",
				after: true,
			},
			{
				label: "Read guide",
				call: {
					fn: "read",
					args: '{ doc: "Self-hosting guide" }',
					lines: [["ok", "✓ Self-hosting guide · git clone → bun install → bun run deploy"]],
				},
				go: "/doc/doc_runbook",
				after: false,
			},
			{
				label: "MCP spec",
				call: {
					fn: "read",
					args: '{ doc: "MCP tool reference" }',
					lines: [["ok", "✓ <door URL>/mcp · scoped per agent · one-click undo"]],
				},
				go: "/doc/doc_mcp",
				after: false,
			},
		],
	],
	[
		"designs",
		[
			{
				label: "Redesign hero",
				call: {
					fn: "act",
					args: 'DesignDraw { design: "Landing hero", html: "<section>Own your context…</section>" }',
					lines: [["ok", "✓ Drew updated hero on Landing hero"]],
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
				label: "Add check",
				call: {
					fn: "act",
					args: 'BoardDraw { board: "Launch flow", sticky: "CI green ✓" }',
					lines: [["ok", "✓ Added CI green ✓ + arrow to Launch flow"]],
				},
				go: "/whiteboard/wb_launch",
				after: true,
			},
			{
				label: "MCP diagram",
				call: {
					fn: "read",
					args: '{ board: "MCP architecture" }',
					lines: [["ok", "✓ MCP architecture · Agent → Door Worker → SQLite DO"]],
				},
				go: "/whiteboard/wb_mcp",
				after: false,
			},
			{
				label: "Launch flow",
				call: {
					fn: "read",
					args: '{ board: "Launch flow" }',
					lines: [["ok", "✓ Launch flow · Freeze 1.0 → Green CI? → Ship 1.0"]],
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
					args: 'MessagePost { channel: "#launch", body: "Hero + Changelog + KIR-12 ready" }',
					lines: [["ok", "✓ Posted in #launch as Claude (for Ana)"]],
				},
				go: "/chat/c_launch",
				after: true,
			},
			{
				label: "Read #support",
				call: {
					fn: "read",
					args: '{ channel: "#support", limit: 10 }',
					lines: [["r", "Theo: Safari redirect fix verified · kira/s_fix ready"]],
				},
				go: "/chat/c_support",
				after: false,
			},
			{
				label: "Back to #launch",
				call: {
					fn: "read",
					args: '{ channel: "#launch", limit: 10 }',
					lines: [["ok", "✓ #launch · 6 messages · 9 of 11 complete"]],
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
				label: "Inspect diff",
				call: {
					fn: "read",
					args: '{ session: "s_fix", trace: true }',
					lines: [["ok", "✓ kira/s_fix · apps/app/worker.ts +3 -1 · 4 tests passing"]],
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
				label: "Run triage",
				call: {
					fn: "act",
					args: 'AutomationRun { name: "Triage new bug reports" }',
					lines: [["ok", "✓ #4 · Done · $0.01 of $1.00 spend cap"]],
				},
				go: "/automations/runs",
				after: true,
			},
			{
				label: "Inspect rules",
				call: {
					fn: "list",
					args: '{ automations: "all" }',
					lines: [["ok", "✓ 4 active automations · $1.00 spend cap each"]],
				},
				go: "/automations",
				after: false,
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
					args: '{ bots: "activity" }',
					lines: [["ok", "✓ Every agent write logged · one-click undo"]],
				},
				go: "/bots",
				after: false,
			},
			{
				label: "Your bots",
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

/* ---------- Unified Interactive kira Window & "Own your" Rail ---------- */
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
interface DeployResource {
	readonly name: string
	readonly meta: string
	readonly time: string
	readonly ms: number
}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const

const DEPLOY_COMMANDS: ReadonlyArray<{
	readonly cmd: string
	readonly steps: ReadonlyArray<DeployResource>
}> = [
	{
		cmd: "git clone https://github.com/checkfu/kira && cd kira",
		steps: [{ name: "checkfu/kira", meta: "cloned", time: "0.8s", ms: 340 }],
	},
	{
		cmd: "bun install",
		steps: [{ name: "dependencies", meta: "555 packages installed", time: "1.3s", ms: 380 }],
	},
	{
		cmd: "bun run deploy",
		steps: [
			{ name: "Cloudflare Access", meta: "sign-in configured", time: "1.9s", ms: 340 },
			{ name: "Checkfu v0.0.7", meta: "agents_live_you ready", time: "4.2s", ms: 460 },
			{ name: "Workspace DO", meta: "SQLite database + R2 bucket", time: "1.4s", ms: 340 },
			{ name: "App & Door", meta: "Workers deployed", time: "2.1s", ms: 360 },
		],
	},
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

	let busy = false
	let ranOnce = false
	let runToken = 0

	const appendLine = (cls: string, text: string): HTMLDivElement => {
		const div = document.createElement("div")
		div.className = cls
		div.textContent = text
		log.append(div)
		log.scrollTop = log.scrollHeight
		return div
	}

	const runResource = async (step: DeployResource, token: number): Promise<boolean> => {
		const row = document.createElement("div")
		row.className = "dep-step"
		const icon = document.createElement("span")
		icon.className = "dep-icon"
		icon.textContent = SPINNER_FRAMES[0]
		const name = document.createElement("span")
		name.className = "dep-name"
		name.textContent = step.name
		const meta = document.createElement("span")
		meta.className = "dep-meta"
		meta.textContent = step.meta
		const time = document.createElement("span")
		time.className = "dep-time"
		row.append(icon, name, meta, time)
		log.append(row)
		log.scrollTop = log.scrollHeight

		if (!reducedMotion) {
			const frames = Math.max(3, Math.round(step.ms / 70))
			for (let f = 0; f < frames; f++) {
				if (token !== runToken) {
					return false
				}
				icon.textContent = SPINNER_FRAMES[f % SPINNER_FRAMES.length] ?? "⠋"
				await sleep(70)
			}
		}
		if (token !== runToken) {
			return false
		}
		row.classList.add("done")
		icon.textContent = "✓"
		time.textContent = step.time
		log.scrollTop = log.scrollHeight
		return true
	}

	const appendResultCard = (): void => {
		const card = document.createElement("div")
		card.className = "dep-card"
		const entries: ReadonlyArray<readonly [string, string]> = [
			["app", "https://kira-app-live.your-account.workers.dev"],
			["door", "https://kira-door-live.your-account.workers.dev"],
		]
		for (const [k, v] of entries) {
			const row = document.createElement("div")
			row.className = "dep-card-row"
			const keyEl = document.createElement("span")
			keyEl.className = "dep-card-k"
			keyEl.textContent = k
			const valEl = document.createElement("span")
			valEl.className = "dep-card-v"
			valEl.textContent = v
			row.append(keyEl, valEl)
			card.append(row)
		}
		log.append(card)
		log.scrollTop = log.scrollHeight
	}

	const syncPrompt = (): void => {
		cmd.textContent = "bun run deploy"
		btnLabel.textContent = ranOnce ? `Replay${enterGlyph}` : `Deploy${enterGlyph}`
	}

	const runFullDeploy = async (): Promise<void> => {
		if (busy) {
			return
		}
		const token = ++runToken
		busy = true
		ranOnce = true
		nextBtn.classList.add("busy")
		cmd.textContent = "deploying to cloudflare…"
		btnLabel.textContent = "Running…"
		log.innerHTML = ""

		for (const stage of DEPLOY_COMMANDS) {
			if (token !== runToken) {
				return
			}
			const row = appendLine("call", "")
			if (reducedMotion) {
				row.innerHTML = `<span class="pr-inline">$</span> ${escapeHtml(stage.cmd)}`
			} else {
				const stepSize = Math.max(2, Math.ceil(stage.cmd.length / 18))
				for (let pos = 0; pos <= stage.cmd.length; pos += stepSize) {
					if (token !== runToken) {
						return
					}
					row.innerHTML = `<span class="pr-inline">$</span> ${escapeHtml(stage.cmd.slice(0, pos))}`
					await sleep(16)
				}
				row.innerHTML = `<span class="pr-inline">$</span> ${escapeHtml(stage.cmd)}`
			}
			await sleep(100)
			for (const res of stage.steps) {
				const ok = await runResource(res, token)
				if (!ok) {
					return
				}
			}
			await sleep(140)
		}

		if (token !== runToken) {
			return
		}
		appendResultCard()
		appendLine("note", "# Live in your Cloudflare account. 100% yours.")

		busy = false
		nextBtn.classList.remove("busy")
		syncPrompt()
	}

	nextBtn.addEventListener("click", () => {
		void runFullDeploy()
	})
	enterTargets.push({
		container: term,
		run: () => {
			void runFullDeploy()
		},
	})

	appendLine("note", "# Zero config. No .env. One command to deploy.")
	syncPrompt()

	// Auto-run once when scrolled into view so visitors immediately see the deploy come alive
	if ("IntersectionObserver" in window) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting) && !ranOnce && !busy) {
					observer.disconnect()
					void runFullDeploy()
				}
			},
			{ threshold: 0.45 },
		)
		observer.observe(term)
	}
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
