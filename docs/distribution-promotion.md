# Distribution promotion policy

Production main remains unchanged until the repository owner explicitly authorizes promotion of an exact candidate SHA. No release or registry publication is required.

## Gates

- Verify successful build and install acceptance for the exact candidate runtime and source; check provenance source, upstream revision, run and attempt, and SHA256SUMS against the complete runtime inventory.
- Require candidate to descend from current main. Re-read remote main and candidate before promotion; reject stale or divergent candidates. Never force push or rebase a validated artifact.
- Use a separately authorized publisher with contents:write only in the promotion job, not in the build or rehearsal job. Require owner approval of the exact candidate and expected main SHA. A protected environment with required reviewer is recommended where supported; configuration must be verified before enabling automated production writes.
- Push the validated candidate to main in one fast-forward ref update. A concurrent divergent update must fail; do not retry automatically. Verify remote main equals the authorized candidate after push.
- Keep production publishing disabled until explicit owner authorization and final acceptance. The rehearsal uses a temporary bare remote and read-only GitHub credentials.

Checksums detect corruption, not independent authenticity. No production publishing workflow or environment protection is enabled by this document.
