---
Status: accepted
---

# The Marketplace upload is manual

`make publish` bumps the version, builds the `.vsix`, commits and pushes the bump, and creates the GitHub release. The release notes list the PRs merged since the last release, below the optional `NOTES=` text. It does not upload to the Marketplace. It prints the upload steps, opens the Marketplace manage page and shows the `.vsix` in Finder. The maintainer uploads the file on the page.

Microsoft retired global Personal Access Tokens in Azure DevOps on 2026-12-01. `vsce` has no local, token-free publish for a single publisher, so the old `vsce publish` step cannot work.

**Considered options:**

- Trusted Publishing (`vsce publish --oidc`). It works only from GitHub Actions. Publishing stays out of CI, so the release does not run there.
- Microsoft Entra ID (`vsce publish --azure-credential`). It needs Azure Pipelines and a managed identity. The set-up takes more work than one manual upload for each release.
- A token with a narrower scope. The Marketplace accepts only a global token from `vsce`, and these are retired.

**Consequences:**

- The upload on the web page uses the maintainer's browser login, so no secret is stored on the machine, in the repo or in CI.
- A failed upload does not need a new version. The maintainer uploads the same `.vsix` again.
- The upload is a step that the script cannot check. The GitHub release can be up when the Marketplace still has the old version.
