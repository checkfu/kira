import * as Schema from "effect/Schema"

/**
 * The words a machine and Kira say to each other about a session: said on
 * the wire, and kept by the board under its own names.
 *
 * This file is schemas only and imports nothing but the schema library: it
 * is the one thing of another Kira package the board takes, so taking it
 * must bring nothing else along. Nothing of a server, a platform or an API's
 * declaration belongs here.
 */

/** The coding tools a machine runs, on its person's own sign-in there. */
export const MachineTool = Schema.Literals(["claude-code", "codex"])
export type MachineTool = typeof MachineTool.Type

/**
 * How a session's coding agent stands in its terminal, as its machine says:
 * at work, waiting on its person (a question, a permission), idle at its
 * prompt, or ended with its terminal.
 */
export const SessionState = Schema.Literals(["working", "waiting", "idle", "ended"])
export type SessionState = typeof SessionState.Type

/**
 * Why a machine could not start a session: its coding tool is not there, the
 * folder it was to start in is not there, or something else. One word the
 * machine picks; nothing it printed is sent.
 */
export const StartFailed = Schema.Literals(["tool_missing", "folder_missing", "other"])
export type StartFailed = typeof StartFailed.Type

/** The terminal a session runs in, as its machine names it: "t7". */
export const TerminalAddress = Schema.String.check(Schema.isPattern(/^[a-z0-9._-]{1,64}$/u))
