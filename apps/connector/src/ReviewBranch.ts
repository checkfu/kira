import { createHash } from "node:crypto"
import type { BranchReview, ReviewOutcome } from "@kira/wire/Machine"
import { holdsSecret } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import { filesOf } from "./Differing.ts"
import type { Run } from "./Landing.ts"
import type { Places } from "./Places.ts"

type File = BranchReview["files"][number]
const failed = (said: string) => ({ _tag: "Refused", why: "push_failed", said }) as const
const oid = /^[0-9a-f]{40,64}$/u
const maximum = 100

/** Only names returned by Git for this comparison are ever used to read a patch. */
export const reviewBranch = (
	places: Pick<Places, "landing">,
	run: Run,
	session: string,
): Effect.Effect<ReviewOutcome> =>
	Effect.gen(function* () {
		const at = yield* places.landing(session, true)
		if (at === undefined || at.regular === undefined) {
			return { _tag: "Refused", why: "no_worktree", said: "" } as const
		}
		const { path, branch, pull } = at
		const git = (...args: ReadonlyArray<string>) =>
			run("git", path, ["--no-optional-locks", "--literal-pathspecs", ...args])
		const read = (...args: ReadonlyArray<string>) =>
			Effect.flatMap(git(...args), (result) =>
				result.code === 0 && !result.out.includes("\uFFFD")
					? Effect.succeed(result.out)
					: Effect.fail("Git could not return a complete comparison."),
			)
		const head = (yield* read("rev-parse", "HEAD")).trim()
		const on = (yield* read("symbolic-ref", "HEAD")).trim()
		if (on !== "refs/heads/" + branch || !oid.test(head)) {
			return failed("The session branch is no longer checked out.")
		}
		const origin = yield* git("remote", "get-url", "--push", "origin")
		const refs = yield* git(
			"ls-remote",
			"--symref",
			"origin",
			"HEAD",
			...(pull ? ["refs/heads/" + pull.branch] : []),
		)
		const target = pull?.branch ?? /^ref: refs\/heads\/(\S+)\tHEAD$/mu.exec(refs.out)?.[1] ?? null
		const tip = refs.out
			.split("\n")
			.find(
				(line) =>
					!line.startsWith("ref:") &&
					line.endsWith("\t" + (pull ? "refs/heads/" + pull.branch : "HEAD")),
			)
			?.split("\t")[0]
		const known =
			refs.code === 0 &&
			tip &&
			oid.test(tip) &&
			target &&
			(yield* git("cat-file", "-e", tip + "^{commit}")).code === 0
		const remote =
			known &&
			tip &&
			(!pull || (!pull.fork && (yield* git("merge-base", "--is-ancestor", tip, head)).code === 0))
				? tip
				: null
		const base = remote === null ? at.base : (yield* read("merge-base", remote, head)).trim()
		const messages = (yield* read(
			"log",
			"--reverse",
			"--format=%h %s",
			(remote ?? base) + ".." + head,
		))
			.split("\n")
			.filter(Boolean)
		const commits = messages.slice(0, maximum).map((line) => line.slice(0, 500))
		const files: Array<File> = []
		let more = messages.length - commits.length
		let left = 180_000
		const hash = createHash("sha256").update(
			JSON.stringify([session, path, origin.out, pull, branch, head, base, target, remote]),
		)
		for (const side of ["Committed", "Staged", "Unstaged", "Untracked"] as const) {
			const range =
				side === "Committed" ? [base, head] : side === "Staged" ? ["--cached", head] : []
			const diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--full-index", "-M"]
			const names =
				side === "Untracked"
					? (yield* read("ls-files", "--others", "--exclude-standard", "-z"))
							.split("\0")
							.filter(Boolean)
							.map((name) => ({ path: name, kind: "added", from: undefined }))
					: filesOf("", yield* read(...diff, "--name-status", "-z", ...range))
			for (const { path: name, kind, from } of names) {
				if (files.length >= maximum) {
					more++
					continue
				}
				const paths = from === undefined ? [name] : [from, name]
				const entry = { side, path: name, kind, ...(from === undefined ? {} : { from }) }
				if (paths.some(holdsSecret)) {
					files.push({ ...entry, patch: null, omitted: "Sensitive file" })
					continue
				}
				if (side === "Untracked" && !(yield* at.regular(name))) {
					files.push({ ...entry, patch: null, omitted: "Not a regular file" })
					continue
				}
				const patch =
					side === "Untracked"
						? yield* git(...diff, "--no-index", "--", "/dev/null", name)
						: yield* git(...diff, ...range, "--", ...paths)
				if (patch.code !== (side === "Untracked" ? 1 : 0)) {
					return failed("The file list or patch is incomplete. Refresh the review.")
				}
				hash.update(patch.out)
				const omitted =
					patch.out.length > Math.min(32_000, left)
						? "Patch too large"
						: /^Binary files /mu.test(patch.out) || patch.out.includes("\uFFFD")
							? "Binary file"
							: null
				if (omitted === null) {
					left -= patch.out.length
				}
				files.push({ ...entry, patch: omitted === null ? patch.out : null, omitted })
			}
		}
		if (
			(yield* read("rev-parse", "HEAD")).trim() !== head ||
			(yield* read("symbolic-ref", "HEAD")).trim() !== on
		) {
			return failed("The branch changed during review.")
		}
		const snapshot = hash.update(JSON.stringify(files)).digest("hex")
		return {
			_tag: "Reviewed",
			branch,
			base,
			head,
			target,
			remote,
			commits,
			files,
			more,
			snapshot,
		} as const
	}).pipe(Effect.catch((error) => Effect.succeed(failed(error))))
