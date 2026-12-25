import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ConnectMachineLink } from "./CodeConnect.ts"
import { AppRoute, codeNewHref, codeWorkspaceHref } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Code's first run: before anyone has started a session here, home says what it takes, each
// step ticking itself as it is done. It gives way once a session has been started.

const styles = stylex.create({
	list: {
		display: "grid",
		gap: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		paddingBlock: space.lg,
		paddingInline: space.xl,
	},
	steps: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: space.md },
	heading: { margin: 0, fontSize: font.sm, fontWeight: 600, color: color.fg },
	step: {
		display: "grid",
		gridTemplateColumns: "18px 1fr",
		columnGap: space.md,
		alignItems: "start",
	},
	// a step's number: these are steps in order, not choices to pick
	mark: {
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
		color: color.muted,
		textAlign: "center",
	},
	done: { color: color.muted, marginBlockStart: 1 },
	title: { margin: 0, fontSize: font.sm, color: color.fg },
	titleDone: { color: color.muted, textDecorationLine: "line-through" },
	detail: { margin: 0, marginBlockStart: space.xxs, fontSize: font.sm, color: color.muted },
	link: { color: color.fg, textUnderlineOffset: "2px" },
})

/** What Code's first run knows of this workspace. */
interface FirstRun {
	/** the agents' host is set up: it lists models */
	readonly host: boolean
	/** the service is connected and takes keys from kira, yet lists no model: what is missing is a key */
	readonly needsKey: boolean
	/** who can add that key, said to a person who can't; null for an admin */
	readonly askForKey: string | null
	/** a machine of the person's own is connected: sessions can run there, host or no host */
	readonly machine: boolean
	/** a machine of the person's own is connected now: Local can start a session there */
	readonly machineOnline: boolean
	/** a project that has a repository, if any does */
	readonly repoProject: { readonly id: string; readonly title: string } | undefined
	/** the code host has told kira of a pull request: its hook is set up */
	readonly github: boolean
	/** the project picked on home, if any */
	readonly picked: string | null
}

/** A suggestion for a first session, said on the checklist. */
const FIRST_PROMPT = "Read the README and tell me how to run the tests."

/** The steps of Code's first run, as a checklist that ticks itself. */
export const CodeFirstRun = <M>(h: Html.H<M>, run: FirstRun) => {
	const step = <R = never>(
		key: string,
		number: number,
		done: boolean,
		title: string,
		/** what it takes, when the page does not say so elsewhere */
		detail: string | null,
		link?: { readonly href: string; readonly label: string },
		/** more after the detail, such as a control that opens a panel */
		after?: View.Input<M, R>,
	) =>
		h.li
			.key(key)
			.attrs({ "aria-label": `${title}: ${done ? "done" : "to do"}`, ...sx(styles.step) })
			.children(
				done
					? h.span.attrs(sx(styles.done)).children(FrameIcon(h, "check", 14))
					: h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children(String(number)),
				h.div.children(
					// done, the first step says what stands, a fact with nothing to strike through; the
					// others are instructions, struck once done
					h.p.attrs(sx(styles.title, done && key !== "where" && styles.titleDone)).children(title),
					!done &&
						detail !== null &&
						h.p
							.attrs(sx(styles.detail))
							.children(
								detail,
								link !== undefined &&
									h.a.attrs({ href: link.href, ...sx(styles.link) }).children(link.label),
							),
					after,
				),
			)
	const where = run.picked === null ? codeNewHref() : codeWorkspaceHref(run.picked)
	return h.section
		.attrs({ "aria-labelledby": h.id("code-first-run"), ...sx(styles.list) })
		.children(
			h.h2.attrs({ id: h.id("code-first-run"), ...sx(styles.heading) }).children("Getting started"),
			h.ol.attrs(sx(styles.steps)).children(
				// somewhere to run a session: a machine of your own is the nearest, the host the other.
				// Said here once, with the way to connect one: the start field under the card says
				// nothing more of it (KIR-1379)
				step(
					"where",
					1,
					run.host || run.machine,
					run.host
						? "The agent service is connected"
						: run.machine
							? "A machine of your own is connected"
							: run.needsKey
								? "Add a model key, or connect a machine of your own"
								: "Connect a machine of your own, or set up the agent service",
					run.machine
						? null
						: run.needsKey
							? `The agent service is set up; it needs a model key to run sessions. ${run.askForKey ?? "Add one in "}`
							: "A machine of your own runs sessions on the coding tools signed in there, through the kira connector. Or whoever runs kira here turns on the agent service, which runs them in the cloud. ",
					run.needsKey && !run.machine && run.askForKey === null
						? {
								href: AppRoute.SettingsSection.href({ params: { section: "models" } }),
								label: "Settings → AI models",
							}
						: undefined,
					!run.host &&
						ConnectMachineLink(h, {
							key: "connect-machine",
							props: { label: "Connect a machine", offered: !run.machine },
						}),
				),
				// with a host, somewhere to run is already there: a machine of your own is the other,
				// said apart from it, and optional. Without a host the step above and the note say how.
				run.host &&
					step(
						"machine",
						2,
						run.machineOnline,
						"Run sessions on your computer (optional)",
						"Local runs a session on your own machine, on the coding tools signed in there; no keys go to kira. ",
						undefined,
						ConnectMachineLink(h, {
							key: "connect-machine",
							props: { label: "Connect a machine", offered: !run.machineOnline },
						}),
					),
				step(
					"repo",
					run.host ? 3 : 2,
					run.repoProject !== undefined,
					run.repoProject === undefined
						? "Add a workspace for your repository"
						: `Add a workspace for your repository: ${run.repoProject.title} has one`,
					"Paste the repository's address under New workspace. Its sessions then work on their own copy of that repository. ",
					{ href: where, label: run.picked === null ? "New workspace" : "Open the workspace" },
				),
				step(
					"github",
					run.host ? 4 : 3,
					run.github,
					"Let GitHub tell kira about pull requests (optional)",
					"A session then shows its pull request and how its checks stand. This is ticked once the first one reaches kira. Connect it in ",
					{
						href: AppRoute.SettingsSection.href({ params: { section: "github" } }),
						label: "Settings → GitHub",
					},
				),
				// the box to ask in is drawn only once something can run a session
				step(
					"first",
					run.host ? 5 : 4,
					false,
					"Start your first session",
					`${run.host || run.machineOnline ? "Ask for something below" : run.machine ? "Once your machine is online, ask for something in the box that appears here" : "Once step 1 is done, ask for something in the box that appears here"}. Try: "${FIRST_PROMPT}"`,
				),
			),
		)
}
