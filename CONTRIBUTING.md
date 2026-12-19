# How to contribute

> [!NOTE]
> If you are viewing this on GitHub, the source of truth has moved to [DevTools Frontend (`for_agents/`)](https://chromium.googlesource.com/devtools/devtools-frontend/+/main/for_agents). This GitHub repository is a read-only mirror; please submit code contributions via [Chromium Gerrit](https://chromium-review.googlesource.com/q/project:devtools/devtools-frontend) and [file issues on `crbug.com`](https://issues.chromium.org/issues/new?component=2369434).

We'd love to accept your patches and contributions to this project. For general prerequisites (CLA, community guidelines, Gerrit code review workflow, and checkout instructions), see the [Chrome DevTools Contribution Guide](https://chromium.googlesource.com/devtools/devtools-frontend/+/main/docs/contributing/README.md).

## Reporting issues

Issues are tracked in the [Chromium issue tracker (`Chromium > Platform > DevTools > CD4A`)](https://issues.chromium.org/issues?q=componentid:2369434). To report a bug or request a feature, [file an issue on `crbug.com`](https://issues.chromium.org/issues/new?component=2369434).

## Development process

### Release process

Because `for_agents/` is developed in DevTools Frontend and mirrored read-only
to GitHub, release commits are prepared locally as Gerrit CLs using the release
script:

```sh
cd for_agents
npm run release -- <major|minor|patch> [--dry-run]
```

You must explicitly specify the semver bump (`major`, `minor`, or `patch`). The
script reads `release-please-config.json` and `package.json`, updates
`package.json`, `package-lock.json`, all configured `extra-files` (including
`src/version.ts`, `server.json`, and plugin manifests), and prepends a generated
release section to `CHANGELOG.md`.
Review `CHANGELOG.md` and `git diff`, run `npm run test` and
`npm run check-format`, then commit and upload the CL with the suggested
`chore(main): release chrome-devtools-mcp <version>` title and
`Bug: none` / `Skip-Node-Modules-Check: version bump only` footers.

Once the CL lands and Copybara mirrors it to
[ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp),
create the `chrome-devtools-mcp-v<version>` tag on the mirror using the `gh` CLI
wrapper (requires `gh auth login`):

```sh
cd for_agents
npm run release:tag -- --dry-run
npm run release:tag
```

### How to update the Lighthouse dependency

- `lighthouse-devtools-mcp-bundle.js` and `LIGHTHOUSE_MCP_BUNDLE_THIRD_PARTY_NOTICES` live in `../front_end/third_party/lighthouse/` and are updated together with Chromium's Lighthouse roll (see `../front_end/third_party/lighthouse/README.chromium`).
- Update `src/third_party/lighthouse-devtools-mcp-bundle.d.ts` if any vendored Lighthouse types changed (the `lighthouse` npm package is no longer in `package.json`).
- If new dependencies are added via the bundle, update the snapshot with `npm run test:update-snapshots -- tests/third_party_notices.test.ts`.

## Installation

Follow the [DevTools Frontend checkout guide](https://chromium.googlesource.com/devtools/devtools-frontend/+/main/docs/get_the_code.md) to install `depot_tools` and check out `devtools-frontend`, then build `for_agents`:

```sh
mkdir devtools
cd devtools
fetch devtools-frontend
cd devtools-frontend
gclient sync
cd for_agents
npm run build:gn
```

### Building changes from a standalone GitHub mirror

The mirror does not contain the Chromium DevTools Frontend bundles or GN
toolchain, so `npm install && npm run build:gn` alone cannot build it. The CI
helper `scripts/setup-devtools-frontend.ts` checks out the exact upstream
revision recorded in the mirror's `GitOrigin-RevId` trailer and syncs its build
dependencies. For local changes, first run it with `--skip-build` in a separate
directory, then copy the changed source and BUILD.gn files (including new
files) into its `for_agents/` directory before building. The helper does not
overlay uncommitted mirror changes automatically. Use a clean destination,
not your active installation.

```sh
mirror="$(pwd)" # Run from the mirror's root.
build_dir="$(mktemp -d)"
node "$mirror/scripts/setup-devtools-frontend.ts" --mirror "$mirror" \
  --dest "$build_dir/devtools-frontend" \
  --depot-tools "$build_dir/depot_tools" --skip-build
# Copy the local changed files to "$build_dir/devtools-frontend/for_agents/".
cd "$build_dir/devtools-frontend"
export PATH="$build_dir/depot_tools:$PATH"
# macOS: use the pinned build tools installed by the setup helper.
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max_old_space_size=4096"
buildtools/mac/gn gen out/Default
third_party/ninja/ninja -C out/Default for_agents
cd for_agents
# Set PUPPETEER_EXECUTABLE_PATH to the Chrome for Testing executable.
hook_url=$(node -p "require('node:url').pathToFileURL(require('node:path').resolve('../scripts/node_modules_hook.mjs')).href")
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import $hook_url"
NODE_TEST_REPORTER=spec npm run test:no-build -- --test-concurrency=1
# Stage the compiled JavaScript into an isolated destination, if required:
node scripts/stage-npm-package.ts --devtools-dir=.. --dest="$build_dir/staged"
```

On macOS, if the synced Chrome archive has lost executable permissions or
framework symlinks, extract the matching official Chrome for Testing ZIP with
`ditto -x -k` and point `PUPPETEER_EXECUTABLE_PATH` at its executable.
Verify startup with an isolated profile before running the suite.

For focused changes that only touch the MCP request boundary, a quicker
isolated check is to type-check the new utility against the pinned MCP SDK,
transpile the changed entry point and utility into a temporary copy of the
matching published npm package, and exercise its MCP transport there.
This is a partial build/test against release bundles, not a replacement for
the full pinned-source GN build. In particular, if the mirror HEAD is ahead
of the npm release, untouched modules may differ.

Run commands below from the `for_agents/` directory (make sure you are using the Node version specified in `.nvmrc`).

### Testing with @modelcontextprotocol/inspector

```sh
npx @modelcontextprotocol/inspector node ../out/Default/gen/for_agents/src/bin/chrome-devtools-mcp.js
```

### Testing with an MCP client

Add the MCP server to your client's config.

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "node",
      "args": [
        "/<path-to-devtools-frontend>/out/Default/gen/for_agents/src/bin/chrome-devtools-mcp.js"
      ]
    }
  }
}
```

#### Using with VS Code SSH

When running the `@modelcontextprotocol/inspector` it spawns 2 services - one on port `6274` and one on `6277`.
Usually VS Code automatically detects and forwards `6274` but fails to detect `6277` so you need to manually forward it.

### Debugging

To write debug logs to `log.txt` in the working directory, run with the following commands:

```sh
npx @modelcontextprotocol/inspector node ../out/Default/gen/for_agents/src/bin/chrome-devtools-mcp.js --log-file=/your/desired/path/log.txt
```

You can use the `NODE_DEBUG` environment variable as usual to control categories that are logged.

### Updating documentation

When adding a new tool or updating a tool name or description, make sure to run `npm run gen` to generate the tool reference documentation.

### Contributing to Evals

We use Gemini to evaluate the MCP server tools in `scripts/eval_scenarios`.
Each scenario is a TypeScript file that exports a `scenario` object implementing `TestScenario`.

- **prompt**: The prompt to send to the model.
- **maxTurns**: Maximum number of conversation turns.
- **expectations**: A function that verifies the tool calls made by the model.
- **htmlRoute** (Optional): Serve custom HTML content for the test at a specific path.

We look to test that the tools are used correctly without too rigid assertions. Avoid asserting exact argument values if they can vary (e.g., natural language reasoning), but ensure the core parameters (like URLs or selectors) were correct.

Example:

```ts
import {TestScenario} from '../eval_gemini.js';

export const scenario: TestScenario = {
  prompt: 'Navigate to example.com',
  maxTurns: 2,
  expectations: calls => {
    // Check that at least one call was 'browse_page'
    const navigation = calls.find(c => c.name === 'browse_page');
    if (!navigation) throw new Error('Model did not browse the page');
    // Verify essential args
    if (navigation.args.url !== 'http://example.com') {
      throw new Error(`Wrong URL: ${navigation.args.url}`);
    }
  },
};
```

## Restrictions on JSON schema

- no .nullable(), no .object() types. Enforced by the `@devtools/enforce-zod-schema` ESLint rule.
- represent complex object as a short formatted string.

## Syncing from DevTools Frontend to GitHub

[DevTools Frontend (`for_agents/`)](https://chromium.googlesource.com/devtools/devtools-frontend/+/main/for_agents) is the source of truth. Every commit on `main` that touches this directory is mirrored automatically to [ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp) by [Copybara](https://github.com/google/copybara): one GitHub commit per DevTools Frontend commit, carrying a `GitOrigin-RevId` trailer. Chromium/DevTools-specific files (`README.chromium`, `README.chromium.in`, `OWNERS`, `DIR_METADATA`, `licenses/`, `copy.bara.sky`) are not exported.

The workflow is defined in [`for_agents/copy.bara.sky`](https://chromium.googlesource.com/devtools/devtools-frontend/+/main/for_agents/copy.bara.sky). The automated run is registered in Copybara-as-a-Service from an internal copy of that file (Googlers: the location is documented in its header). When changing `origin_files` or `transformations`, update both copies.

### Running Copybara manually (fallback)

Only needed if the automated sync is paused or broken.

1. **Prerequisites (Googlers):**
   - Set up the `copybara` CLI alias (see [go/copybara-setup](https://goto.google.com/copybara-setup)).
   - Create a GitHub token for `ChromeDevTools/chrome-devtools-mcp` (fine-grained: `Contents` and `Workflows` set to _Read and write_; classic: `repo` and `workflow` scopes authorized for `ChromeDevTools` SSO) and store it in `~/.googlekeys/copybara_git_credentials` (one line: `https://<github-user>:<token>@github.com`).
   - Ask a repository admin to add your GitHub account to the bypass list of the `main` branch ruleset; direct pushes to `main` are rejected otherwise.

2. **Launch directory:**
   Run Copybara from the **root of the `devtools-frontend` repository**:

   ```sh
   cd /path/to/devtools-frontend
   ```

3. **Sync:**
   ```sh
   copybara for_agents/copy.bara.sky default --dry-run  # verify first
   copybara for_agents/copy.bara.sky default            # push to GitHub
   ```
