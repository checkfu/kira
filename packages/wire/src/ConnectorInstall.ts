// How the connector is run on a machine: from a clone of this repository, which kira's pages show
// to copy. Updating it is `git pull` there.

/** The connector, run from the clone's folder: `bun connector connect <door>`. */
export const CONNECTOR = "bun connector"

/** Gets that clone, on a computer that has git and Bun 1.4 or newer; the commands after it are run inside. */
export const CLONE_KIRA = "git clone https://github.com/checkfu/kira && cd kira"
