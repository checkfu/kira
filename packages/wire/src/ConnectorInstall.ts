// Where the connector comes from and where it is kept on a machine: what Kira's pages show to copy,
// and what `kira-connector update` runs.

const SCRIPT = "https://raw.githubusercontent.com/checkfu/kira/main/apps/connector/install.sh"

/** Puts the connector on this computer, or its newest version in place of the one there. */
export const INSTALL_CONNECTOR = `curl -fsSL ${SCRIPT} | sh`

/** The same for a program to run: it fails when the script could not be fetched, where a pipe does not. */
export const UPDATE_CONNECTOR = `script=$(curl -fsSL ${SCRIPT}) && printf '%s\\n' "$script" | sh`

/** The connector once it is there, from any folder and whatever the terminal's own path is. */
export const CONNECTOR = "~/.kira/bin/kira-connector"
