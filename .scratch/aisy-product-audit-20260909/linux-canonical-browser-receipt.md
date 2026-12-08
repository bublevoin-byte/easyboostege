# Canonical Linux browser receipt — 2026-09-09

**PASS: tool exec22244 terminated with actual exit 0.** The unchanged canonical command `node scripts/run-aisy-release-e2e.js` completed **28 unique Chromium scenarios**. Complete output is retained in `linux-canonical-e2e-internal.log`; this is a new complete receipt, not a rewrite of any historical failed JSON/log.

Raw log SHA-256: `37403dfec422ddd71b5ded4978b42c505171c22b7e7d78f8e91fa61fae8eafd2`.

- Frozen source closure: 1687 files, manifest SHA-256 `49bbc5072ea753dc98487d7b5bbf35e1e0385310c96dc02fc5557224f46bf1d3`. All file hashes were rechecked after the command terminated and remained unchanged.
- Frontend artifact: `84a7228872a7fdcea6da71990891c7c34e22203f0ae428dd73515704db6a993f`, 553 assets, independently reverified after completion.
- Exact prepared runtime image: `sha256:d653538974d215f70e700198e996bcc3cd8762ddb605450536df58fef1274db3`; Node 22.23.2, official Chromium headless shell 151.0.7922.34 / Playwright revision 1234.
- Owned container: `14ed6587191de2578a82af30993ac123df85e8bd89e55bec68518c57ecaf47e8` (`aisy-linux-browser-online-20260909`), normal PID namespace, cap-drop ALL, no-new-privileges, 4 CPUs / 4 GiB memory / 512 PIDs / 512 MiB shm. No host binds, Docker socket, credentials or published ports.
- Its sole Docker network `aisy-linux-browser-internal-20260909` was verified internal-only and contained exactly this one owned container. The interface supplied natural online state without external egress; offline transitions remained real browser context operations.
- Existing native release-maintenance launcher and every canonical scenario assertion remained active. No test retries, guard bypasses, navigator spoof, arbitrary sleeps or paid calls were added to this command.
- The PWA scenario also passed independently first (exec28989 exit 0, `linux-pwa-postcompat.log`) and again inside canonical28, including exact predecessor/current consent and close quorum, offline boot, private bypass, Aisy-only cache pruning and persistent-profile CDP installability.
- After terminal completion and hash checks, the exact owned browser container was stopped with Docker's 20-second grace and retained. No further browser rerun is needed.

Historical Windows Job/PWA and network-none demo failures remain separately documented and are not relabelled PASS. This receipt does not claim the full unit suite or deployment passed.
