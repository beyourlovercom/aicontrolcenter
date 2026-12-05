# BYL DC Interactive Desktop V1.0 — MVP release candidate

Scope: 007windows only. Existing OAuth and Agent transport, one dedicated user-authorized browser profile, bounded exact business-page plans, local approval, signed receipts and cancellation. Disabled by default. Not a production release.

## Build and verification
- Use package-lock.json (MCP SDK 1.30.0, Puppeteer Core 25.13.0); npm ci --ignore-scripts.
- Compile BrowserCompanion.V1.cs with .NET Framework 4 C# compiler, references System.Windows.Forms, System.Drawing and System.Web.Extensions. Verify its embedded SHA-256 source/lockfile pins and sign the exact binary through the approved release signer.
- Run affected parity, browser plan/device/relay and Agent integration tests; perform exact-head CI and independent source review. Prior synthetic Dev evidence is not final business UAT.

## Private deployment prerequisites (do not put actual values in Git)
- Trusted private OAuth policy resolver exports resolveScope and receiptPublicKeyFile; existing Operator Policy must explicitly allow the scoped plan operations and status/cancel. Enable BYL_MCP_BROWSER_MVP_ENABLED only after the release gate.
- Device-side dedicated service SID and protected local profile, file staging, state directory, trusted manifest, public Gateway key and private device receipt key. Never reuse an existing main Chrome profile or give the service permission to modify private resources or impersonate local approval.
- Agent DC_AGENT_BROWSER_COMPANION_EXE and exact internal relay allowlist; signed native executable and locked dependency graph. Local companion startup uses a trusted private configuration, fixed Node binary and service SID. No deployment/install command is authorized by this document.

## One final business UAT
Use one specifically approved non-production business page and five approved test images. Review the actual plan in the local UI and approve once; verify the page action, file selection and actual server-side upload confirmation, screenshot, signed terminal result, and existing DC compatibility. Selecting a file does not itself prove server upload. Verify denial and disconnect/lock on the changed path with proportional checks. The current source candidate has not completed this UAT.

## Rollback and release
Keep default-OFF. Preserve existing Agent/Gateway and browser. If a separately approved deployment fails, disable the browser feature, close only its dedicated companion/browser relay, restore the verified prior version/configuration using the existing release process, and verify legacy DC operations. Do not restart the user's existing Chrome. D6 requires separate exact candidate approval after signing, CI, review and UAT.
