import { createHash } from "node:crypto"
import { canCommitFile } from "@kira/wire/Machine"
import type { CommitOutcome, LocalCommit, ReviewOutcome } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import type { Machine } from "./Machine.ts"
import { paths } from "./Paths.ts"
import { withoutSecrets } from "./Secrets.ts"
import type { PersonsCommit } from "./TurnNotes.ts"

const { join } = paths
interface Checkout {
	readonly path: string
	readonly common: string
	readonly dir: string
	readonly branch: string
	readonly session: string
}
const changed = "The branch or worktree changed. Review its files again."
const uncertain =
	"Check the local branch and index before trying again. The commit may have completed."
const rejected = (reason: string) =>
	({ _tag: "Rejected", reason: withoutSecrets(reason).slice(-2000) }) as const

/** Where the commits its person made from kira are kept, in the worktree's own git folder: a file each, named for the ask and holding the commit. */
const RECEIPTS = "kira-commits"

/** The commits its person made from kira on what a worktree has checked out, after a commit, the oldest first. */
export const committedSince = ({ files, git }: Machine, path: string, since: string) =>
	Effect.gen(function* () {
		const dir = yield* git(path, ["rev-parse", "--absolute-git-dir"])
		const receipts = join(dir.out.trim(), RECEIPTS)
		if (dir.code !== 0 || !(yield* files.exists(receipts))) {
			return []
		}
		const names = yield* files.readDirectory(receipts)
		const theirs = new Set(
			yield* Effect.forEach(names, (name) => files.readFileString(join(receipts, name))),
		)
		const log = yield* git(path, ["log", "--reverse", "--format=%H%x09%h%x09%s", `${since}..HEAD`])
		return log.out.split("\n").flatMap((each): ReadonlyArray<PersonsCommit> => {
			const [head = "", name = "", ...subject] = each.split("\t")
			return theirs.has(head) ? [{ name, subject: subject.join("\t") }] : []
		})
		// a note its agent goes without, never a turn that can't begin
	}).pipe(Effect.orElseSucceed((): ReadonlyArray<PersonsCommit> => []))

/** A private HEAD and index let Git run its hooks before we advance the actual branch. */
export const commitFiles =
	({ files, git }: Machine, { path, common, dir, branch, session }: Checkout) =>
	(request: LocalCommit, review: Effect.Effect<ReviewOutcome>): Effect.Effect<CommitOutcome> =>
		Effect.scoped(
			Effect.gen(function* () {
				const { message, snapshot } = request
				const selected = [...new Set(request.paths)].sort()
				if (!message.trim() || message.includes("\0") || !selected.length) {
					return rejected("Select files and enter a commit message.")
				}
				const run = (args: ReadonlyArray<string>, env?: Readonly<Record<string, string>>) =>
					Effect.flatMap(git(path, ["--literal-pathspecs", ...args], env), (result) =>
						result.code === 0
							? Effect.succeed(result.out.trim())
							: Effect.fail(result.err || "Git could not finish the local commit."),
					)
				const key = createHash("sha256")
					.update(JSON.stringify([session, snapshot, selected, message]))
					.digest("hex")
				const receipts = join(dir, RECEIPTS)
				const receipt = join(receipts, key)
				const index = join(dir, "index")
				const lock = index + ".lock"
				if (yield* files.exists(receipt)) {
					const head = yield* files.readFileString(receipt)
					if (
						!/^[a-f0-9]{40,64}$/u.test(head) ||
						(yield* run(["rev-parse", "HEAD"])) !== head ||
						(yield* files.exists(lock)) ||
						(yield* git(path, [
							"--literal-pathspecs",
							"diff",
							"--cached",
							"--quiet",
							head,
							"--",
							...selected,
						])).code !== 0
					) {
						return rejected(uncertain)
					}
					return { _tag: "Committed", head } as const
				}
				const seen = yield* review
				if (
					seen._tag !== "Reviewed" ||
					seen.snapshot !== snapshot ||
					seen.more > 0 ||
					seen.branch !== branch
				) {
					return rejected(changed)
				}
				for (const name of selected) {
					if (!canCommitFile(seen, name)) {
						return rejected(
							"Select reviewable whole files only. Resolve partial staging and renames on your machine.",
						)
					}
				}
				if ((yield* run(["ls-files", "-u"])) !== "" || (yield* files.exists(lock))) {
					return rejected("Finish the current Git operation first.")
				}
				for (const name of [
					"MERGE_HEAD",
					"REVERT_HEAD",
					"CHERRY_PICK_HEAD",
					"rebase-merge",
					"rebase-apply",
					"sequencer",
				]) {
					if (yield* files.exists(join(dir, name))) {
						return rejected("Finish the current Git operation first.")
					}
				}
				const work = yield* files.makeTempDirectoryScoped({ prefix: "kira-commit-" })
				const env = { GIT_DIR: work, GIT_WORK_TREE: path, GIT_INDEX_FILE: join(work, "index") }
				yield* files.writeFileString(join(work, "commondir"), common + "\n")
				yield* files.writeFileString(join(work, "HEAD"), seen.head + "\n")
				yield* run(["read-tree", seen.head], env)
				yield* run(["add", "-A", "--", ...selected], env)
				const tree = yield* run(["write-tree"], env)
				const matching = Effect.gen(function* () {
					const now = yield* review
					return now._tag === "Reviewed" && now.snapshot === snapshot
				})
				// Compare the actual index prepared for commit, even if a concurrent edit was reverted.
				for (const name of selected) {
					const file = seen.files.find((entry) => entry.side !== "Committed" && entry.path === name)
					const staged = yield* run(
						[
							"diff",
							"--no-ext-diff",
							"--no-textconv",
							"--no-color",
							"--full-index",
							"--cached",
							seen.head,
							"--",
							name,
						],
						env,
					)
					if (staged !== file?.patch?.trim()) {
						return rejected(changed)
					}
				}
				yield* run(["commit", "--cleanup=verbatim", "-m", message], env)
				const head = yield* run(["rev-parse", "HEAD"], env)
				if (
					(yield* run(["rev-parse", "HEAD^", "HEAD^{tree}"], env)) !== seen.head + "\n" + tree ||
					(yield* run(["log", "-1", "--format=%B"], env)) !== message.trim()
				) {
					return rejected("A hook or another edit changed the reviewed files. Review them again.")
				}
				yield* files.makeDirectory(receipts, { recursive: true, mode: 0o700 })
				let installed = false
				yield* Effect.acquireRelease(
					files.writeFileString(lock, "", { flag: "wx", mode: 0o600 }),
					() => (installed ? Effect.void : Effect.ignore(files.remove(lock))),
				)
				if (!(yield* matching)) {
					return rejected(changed)
				}
				yield* files.copyFile(index, lock)
				const pending = selected.filter(
					(name) => !seen.files.some((file) => file.side === "Staged" && file.path === name),
				)
				if (pending.length > 0) {
					yield* run(["restore", "--staged", "--source=" + head, "--", ...pending], {
						GIT_INDEX_FILE: lock,
					})
				}
				yield* run(["diff", "--cached", "--quiet", head, "--", ...selected], {
					GIT_INDEX_FILE: lock,
				})
				if ((yield* run(["symbolic-ref", "HEAD"])) !== "refs/heads/" + branch) {
					return rejected(changed)
				}
				yield* files.writeFileString(receipt, head, { flag: "wx", mode: 0o600 })
				return yield* Effect.uninterruptible(
					Effect.gen(function* () {
						yield* run(["update-ref", "refs/heads/" + branch, head, seen.head])
						yield* files.rename(lock, index)
						installed = true
						return { _tag: "Committed", head } as const
					}),
				).pipe(Effect.orElseSucceed(() => rejected(uncertain)))
			}),
		).pipe(
			Effect.catch((error) =>
				Effect.succeed(rejected(typeof error === "string" ? error : uncertain)),
			),
		)
