# BYL Remote MCP Offline Local Recovery

## Why
When a registered BYL Remote MCP Agent is offline, the authenticated control center must still provide a safe recovery path. The Owner should not need a working remote session to obtain the recovery command.

## What Changes
- Add an offline-only local recovery action to the existing /control/ device list.
- Show fixed, device-specific command text and local execution instructions in a modal.
- Copy the command on the Owner's click while preserving a manual-copy fallback.
- Harden the Windows recovery commands so only the exact registered watchdog/supervisor and Agent process can be affected.
- Preserve online Check and signed Reconnect behavior.

## Non-Goals
- No remote shell or server-side execution of recovery commands.
- No reboot, credential reset, OAuth mutation, installation, production deploy, or device restart.
- No change to /mcp, Gateway routing, device identities, or other devices.
