import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppRoute, codeMachinesHref, projectHref } from "./routes.ts"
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
	mark: {
		inlineSize: 14,
		blockSize: 14,
		marginBlockStart: 2,
		borderRadius: "50%",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.muted,
		boxSizing: "border-box",
	},
	done: { color: color.muted, marginBlockStart: 1 },
	title: { margin: 0, fontSize: font.sm, color: color.fg },
	titleDone: { color: color.muted, textDecorationLine: "line-through" },
	detail: { margin: 0, marginBlockStart: space.xxs, fontSize: font.sm, color: color.muted },
	link: { color: color.fg, textUnderlineOffset: "2px" },
})

/** What Code's first run knows of this workspace. */
export interface FirstRun {
	/** the agents' host is set up: it lists models */
	readonly host: boolean
	/** a machine of the person's own is connected: sessions can run there, host or no host */
	readonly machine: boolean
	/** a project that has a repository, if any does */
	readonly repoProject: { readonly id: string; readonly title: string } | undefined
	/** the code host has told Kira of a pull request: its hook is set up */
	readonly github: boolean
	/** the workspace's issue prefix, for the example */
	readonly prefix: string
	/** the project picked on home, if any */
	readonly picked: string | null
}

/** A suggestion for a first session, said on the checklist. */
export const FIRST_PROMPT = "Read the README and tell me how to run the tests."

/** The steps of Code's first run, as a checklist that ticks itself. */
export const CodeFirstRun = <M>(h: Html.H<M>, run: FirstRun) => {
	const step = (
		key: string,
		done: boolean,
		title: string,
		detail: string,
		link?: { readonly href: string; readonly label: string },
	) =>
		h.li
			.key(key)
			.attrs({ "aria-label": `${title}: ${done ? "done" : "to do"}`, ...sx(styles.step) })
			.children(
				done
					? h.span.attrs(sx(styles.done)).children(FrameIcon(h, "check", 14))
					: h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }),
				h.div.children(
					h.p.attrs(sx(styles.title, done && styles.titleDone)).children(title),
					!done &&
						h.p
							.attrs(sx(styles.detail))
							.children(
								detail,
								link !== undefined &&
									h.a.attrs({ href: link.href, ...sx(styles.link) }).children(link.label),
							),
				),
			)
	const where = run.picked === null ? AppRoute.print(AppRoute.Projects()) : projectHref(run.picked)
	return h.section
		.attrs({ "aria-labelledby": h.id("code-first-run"), ...sx(styles.list) })
		.children(
			h.h2.attrs({ id: h.id("code-first-run"), ...sx(styles.heading) }).children("Getting started"),
			h.ol.attrs(sx(styles.steps)).children(
				// somewhere to run a session: a machine of your own is the nearest, the host the other
				step(
					"where",
					run.host || run.machine,
					run.host
						? "Connect the agents' host"
						: run.machine
							? "Connect a machine of your own"
							: "Connect a machine of your own, or set up the agents' host",
					"Sessions run on a machine you connect: your computer, or any machine or container that runs the Kira connector. Or on the agents' host, for the whole workspace: whoever runs it sets CHECKFU_URL and CHECKFU_API_KEY and deploys again; the README says how. ",
					{ href: codeMachinesHref(), label: "Connect a machine" },
				),
				step(
					"repo",
					run.repoProject !== undefined,
					run.repoProject === undefined
						? "Give a project its repository (optional)"
						: `Give a project its repository: ${run.repoProject.title} has one`,
					"On a project's page, under Repository. Its sessions then work on a copy of it; without one they work with the project's description and issues. ",
					{ href: where, label: run.picked === null ? "Open projects" : "Open the project" },
				),
				step(
					"github",
					run.github,
					"Let GitHub tell Kira about pull requests (optional)",
					`Whoever runs this workspace adds a webhook to the repository, for pull requests and check runs. A pull request that says "Fixes ${run.prefix}-12" then moves that issue along, and its checks show on the issue and in Reviews.`,
				),
				step(
					"first",
					false,
					"Start your first session",
					`Ask for something below. Try: "${FIRST_PROMPT}"`,
				),
			),
		)
}
