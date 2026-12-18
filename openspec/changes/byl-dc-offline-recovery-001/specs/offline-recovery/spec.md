# Offline local recovery

## Requirements

### Requirement: Offline device recovery command
The authenticated control center MUST show a local recovery action only when a registered device is offline and has a fixed recovery command in the static device allowlist.

#### Scenario: Offline registered device
- GIVEN a registered device is offline and has a fixed recovery entry
- WHEN the Owner opens its recovery action
- THEN the control center shows that device's exact shell, instructions, and command
- AND attempts to copy the command only from the Owner's explicit click
- AND leaves the command visible for manual copy

### Requirement: No remote command execution
The control center MUST NOT execute, proxy, or submit the recovery command to the Gateway or any remote device.

#### Scenario: Recovery action selected
- GIVEN an offline device with a recovery entry
- WHEN the Owner selects the recovery action
- THEN the UI only displays and copies the fixed command
- AND does not invoke a remote shell, Agent restart, reboot, or credential operation

### Requirement: Fixed device allowlist
The recovery command generator MUST resolve only registered device IDs and MUST reject unknown IDs or caller-supplied command fragments.

#### Scenario: Unknown device
- GIVEN an unknown device ID
- WHEN recovery command lookup is requested
- THEN the generator returns no command and performs no action

### Requirement: Exact Windows process scope
Windows recovery MUST validate the expected Tailscale IP, exact scheduled-task action executable and arguments, and exact Agent executable/script invocation before restarting only the intended Agent process.

#### Scenario: Task or process identity mismatch
- GIVEN a task action, Agent executable, or Agent command line differs from the registered fixed value
- WHEN the recovery command runs locally
- THEN it fails closed without terminating any process

#### Scenario: Ambiguous process match
- GIVEN more than one process exactly matches the registered Agent executable and script invocation
- WHEN the recovery command runs locally
- THEN it fails closed without terminating any process

### Requirement: Agent readiness health and tool probe
The Gateway-origin control-center status MUST report an Agent healthy only when its health endpoint succeeds, its reported tool count is greater than zero, and the signed get_config tool probe succeeds with a non-empty configuration.

#### Scenario: Health endpoint succeeds but tool probe fails
- GIVEN an Agent responds successfully to /healthz
- AND its tool count is zero or the signed get_config call fails or returns no config
- WHEN the control center refreshes status
- THEN the Agent MUST NOT be reported healthy
- AND its status MUST remain eligible for the fixed local recovery action

### Requirement: Safe Agent-derived rendering
The control center MUST HTML-escape Agent-derived values before inserting them into HTML.

#### Scenario: Malicious Agent version string
- GIVEN an Agent returns a version or platform string containing HTML markup or event-handler attributes
- WHEN the control center renders the device list
- THEN the value is displayed as inert text
- AND no markup or script from the Agent response executes

### Requirement: Preserve online recovery
The existing online Check and signed Reconnect controls MUST remain available under their existing online-state rules for healthy devices.

#### Scenario: Device healthy
- GIVEN a registered device passes the complete health and tool probe
- WHEN the control-center device list is rendered
- THEN the offline local recovery action is not presented in place of the existing Check and signed Reconnect controls
