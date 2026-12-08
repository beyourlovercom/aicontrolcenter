# Current User Maintenance V1 — R1.3–R1.4 Dev checkpoint

Work Package: BYL-DC-CURRENT-USER-MAINTENANCE-V1
Authority base: 21edde5f9ec1243cce904df9271fcbf054f314a0
Previous protocol candidate: 2ee0f4cab37f6cc84a812ec77b506861a4814493; GitHub PR #126.
Scoped executor authorization: Owner 2026-12-07; GPT through formal BYL DC, no Claude dependency or global governance change.
State: DEV_INTEGRATION_CANDIDATE / NO_PRODUCTION_ACTIVATION.

## Implemented
- Worker: private fixed state, durable exclusive consume-once, bounded audit, one active lock, authorization rechecks and latch, signed pending and terminal receipts, fixed status/diagnosis/repair actions.
- Repair: independent signed release, complete archive digest, fresh private candidate and profile, fixed launch test, byte-identical config backup, atomic switch and guarded rollback. A stale lock after process crash deliberately fails closed for local recovery; crash recovery and actual approved browser package must be verified before release.
- Native helper: WinVerifyTrust and Google publisher validation, fixed trusted ZIP layout, limits and traversal/duplicate/reparse/signature checks; no shell or PowerShell execution policy alteration. Native helper is currently unsigned Dev source, NOT production release.
- Existing native Companion: same-user Session 1 pipe and actual desktop unlock heartbeat; separate maintenance handshake, shared single request cycle with existing browser plans, fixed child executable mode, four additional source pins. Existing browser operation and signature domain remain unchanged.
- Maintenance Agent relay: fixed pinned native executable, exact request identity, no arbitrary process args; Gateway: independent signed request/receipt verification and private durable registry, existing OAuth operator/audit policy, strict empty action args, explicit request status/cancel, feature default OFF. HTTP surface dependency checks before route creation. Production private launcher binding, existing PairDoll LocalService bridge and current-user installer remain untouched, and require R2 integration.
- Component release update/rollback NOT IMPLEMENTED. The repair transaction backs up and restores DC browser configuration; it is not a general component upgrade tool. Status currently returns signed fixed result code, not a full inventory.

## Verified
- Previous head CI: 3/3 SUCCESS.
- Current local focused regression: 278/278 pass, 0 failures; 35 maintenance tests included. Ten native source SHA pins checked. npm lock unchanged.
- Actual Windows test (existing authorized YBY Windows user Session 1, isolated Dev folder, no production component changes): native helper compiled and verified Google Chrome 158.0.8127.88; 26/27 tests pass, 1 POSIX symlink test platform-skipped; signed worker STATUS_OK and BROWSER_LAUNCH_PASS, 1733ms diagnostic. Test identity was injected for worker test only.
- Actual native pipe test: exact candidate native source except fixed alternate Dev pipe name; ten source pins verified, unsigned Dev host compiled and ran; actual same-user SID and native desktop heartbeat; ephemeral fixture OAuth principal and keys, real Gateway adapter/relay/worker and real isolated Chrome. PENDING and COMPLETED verified for status and diagnosis (1701ms and 1697ms); original config unchanged. Test host stopped and ephemeral receipt private key deleted. Public evidence archived privately on US Mac, SHA256 3394300F413A84D54AB8E176AEF0C0582C3523E9915ED8AACC8C5CA7DC0D6AD9; independently verified both signed receipts. Subsequent Gateway/relay hardening (distinct receipt/transport keys and spawn error cleanup) covered in local tests.
- Native helper actual negative tests: traversal, case-insensitive duplicate, unsigned browser fixtures correctly denied; no escape created. Repair positive/rollback tests use NONEXECUTABLE fixtures, not a genuine Chrome for Testing archive.
- Windows original Agent SHA256 55352C84239D501254E4A07EA26304312DECFE794DF1508B5D3086BEEDCBD4F7 unchanged. PairDoll Agent SHA256 90E1F427A5E797AED96387B8E03AAAF46E973236253C3D53055EDD7623AC905C unchanged; Supervisor Running, existing Session 1 Companion and relay healthy. No production policy or system permissions modified.

## Release gate / remaining
- Exact-head CI and independent security review required. No merge or deploy authorized by test results.
- R2: assemble and sign complete installer, source and binary pins, trusted local ACLs/consent/revocation, independent release signer enrollment; verify real native helper trust and complete reviewed official browser archive, durable crash recovery, authenticated existing Agent loopback binding and formal private Gateway configuration. One local user authorization; no general shell or administrator permission grant.
- R3: actual formal PairDoll maintenance signed status/diagnosis/repair against approved browser release, actual launch within 15s and rollback proof.
- R4: genuine nine browser operation fixture, signed receipts/audits, no repeat historical tests. Original daily Chrome and other production devices unchanged.
