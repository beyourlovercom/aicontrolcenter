# Design

## UI
- Render the recovery action only for an offline device that has a recovery entry in the static device allowlist.
- Open a modal with the exact shell name, instructions, and fixed command.
- Attempt clipboard copy from the explicit Owner click; keep the command selectable for manual copy.
- Close through the close control, backdrop, or Escape.
- Preserve existing online Check and signed Reconnect behavior.

## Agent readiness probe
- The control center is the Gateway-origin status authority for the device list.
- A device is healthy only when /healthz succeeds, the reported tool count is greater than zero, and the signed get_config tool call succeeds with a non-empty config object.
- A local TCP listener or successful /healthz response alone is intermediate evidence, not final recovery PASS.
- For dedicated Windows node, the existing short retry may be used for the full health/tool probe to accommodate startup.

## Command model
- Resolve recovery commands only by fixed registered device ID.
- Do not accept shell, path, PID, task name, executable, URL, or command fragments from request parameters.
- Never include credentials, bearer tokens, private keys, or secret-store values.
- Windows recovery validates the expected Tailscale IP, exact scheduled-task action executable and arguments, and exact Agent executable/command line before restarting only the intended Agent child.
- Missing prerequisites and ambiguous Agent process matches fail closed.
- No generated recovery command is executed by the control center.

## Safe rendering
- Agent-derived version/platform/config strings must be HTML-escaped before interpolation into innerHTML.
- Prefer textContent for modal instructions and command display.
- The HTML escaping helper must be independently unit-tested against markup and attribute payloads.

## Verification
- Unit-test device allowlisting, command contents, credential absence, unsupported device rejection, Windows guard structure, Agent readiness, and HTML escaping.
- Parse-check Node, ZSH, and PowerShell source without executing recovery commands.
- Run an isolated browser preview with fixture data to verify offline-only action visibility, modal opening, command visibility, close, and Escape.
- Final Owner visual UAT remains separate from automated preview evidence.
