// Where the connector comes from and where it is kept on a machine: what Kira's pages show to copy,
// and what `kira-connector update` runs.

/** Puts the connector on this computer, or its newest version in place of the one there. */
export const INSTALL_CONNECTOR =
	"curl -fsSL https://raw.githubusercontent.com/checkfu/kira/main/apps/connector/install.sh | sh"

/** The connector once it is there, from any folder and whatever the terminal's own path is. */
export const CONNECTOR = "~/.kira/bin/kira-connector"
