/**
 * The date every Worker's runtime behaves as of. Named here, not left to the library that deploys
 * them, whose own default moves with its version: an update of it would change how all of kira's
 * Workers run and say nothing. Move it on purpose, in a change of its own, and never to before
 * 2026-07-28: their traces need that one.
 */
export const COMPATIBILITY_DATE = "2026-11-17"
