# Filby

A framework for temporal reference data on Postgres. The repository is an npm workspace. The framework, published as `@filby/framework`, is in `framework/`: the library in `framework/lib/`, Filby's own migrations in `framework/migrations/` and tests in `framework/test/`. The example application is in `examples/holiday-park` and its migrations in `examples/migrations`, which the framework tests also use.

The October 2026 review is tracked in https://github.com/acuminous/filby/issues/2. Read its implementer conventions before starting any issue; they are not repeated here. Its Concurrency section says which issues can be worked on at the same time and the rules for concurrent PRs.

## Environment

From the main checkout, `npm run docker` starts the two shared PostgreSQL containers used by the tests. The `npm run test:all` command starts those containers, waits for both databases and runs the tests for every workspace. The `npm run example:holiday-park` command starts a third container for the tutorial.

| Container | Port | Used by | Default database |
| --- | --- | --- | --- |
| fby_test | 5432 | Framework and PostgreSQL session store tests | fby_test |
| fby_example | 5433 | Holiday park tests | fby_example |
| filby-holiday-park-db | 5435 | Holiday park tutorial | fby_example |

Docker publishes all three ports on `127.0.0.1`, so only clients on the host can use these port mappings. Containers created with the previous configuration retain their old bindings until they are recreated.

Tests wipe their database before every test, so each worktree must use its own. The database name comes from `PGDATABASE`, which the npm scripts load from a gitignored `.env` file in the worktree root. With no `.env` the defaults above apply, which is what the main checkout and CI use.

Never run `docker compose down`, `npm run docker` or `npm run test:all` from a worktree. The containers are shared with every other worktree.

## Working on an issue in a worktree

1. Create a worktree on a branch named `m-<item>-<slug>`, for example `m-b5-csv-typing`. If the worktree tool chose a different branch name, rename it with `git branch -m`.
2. In the worktree root, write `.env` containing `PGDATABASE=fby_<slug>` using only lower case letters, digits and underscores, for example `PGDATABASE=fby_b5_csv_typing`.
3. Run `npm ci` in the worktree root. This installs every workspace.
4. Run `npm run db:create`. This creates the database on both servers.
5. Work as normal. `npm test`, `npm run coverage` and the example suite refuse to run in a worktree that has no `PGDATABASE`.
6. When the branch is merged, run `npm run db:drop` before removing the worktree.

## Before claiming done

Run all of these and paste the results in the PR:

```
npm test
npm run lint
(cd examples/holiday-park && npm test)
```

`framework/index.d.ts` is generated from the JSDoc in `framework/index.js` and `framework/lib/Filby.js`. After changing the public API, run `npm run types` and commit the result. `npm test` fails while the committed file differs from the generated one.

One PR per issue, branched from `main`. Reference the issue with `Fixes #N`. The maintainer merges.

## Browser tests

Filby UI's browser tests are in `ui/test/browser` and run with `npm run test:browser --workspace ui`. They are written with [yadda](https://github.com/acuminous/yadda). Before adding or changing a feature file or a step library, read `node_modules/yadda/AGENTS.md` and `node_modules/yadda/docs/best-practices.md`, with `feature-files.md`, `step-libraries.md`, `dictionaries.md` and `managing-state.md` beside it. The documents have been in the npm package since yadda 3.2.1. Follow every rule in both parts of the best practices, and tell any agent you start the same.

## Documentation is written from a prompt

Do not edit a README, REFERENCE, tutorial or CHANGELOG as part of a code change, and tell any agent you start the same. The maintainer writes documentation separately. Instead, write a prompt for writing it to a file in `.superpowers/documentation-prompts/` in the main checkout, named `<issue>-<slug>.md`, and add a row for it to the `README.md` in that folder. The folder is not committed, so an agent in a worktree writes there by absolute path. Do not post the prompt on GitHub. List in the PR which documents are out of date until the prompt is run.

The prompt must stand alone, because its reader cannot see the code. Give:

- What changed, as a user sees it.
- Every new setting, environment variable, default and failure condition, exactly as implemented.
- Each file and heading that is now untrue or needs a new passage.
- The rules from README and documentation style below.

The only exception is the least a test or the build needs, such as the signatures that `driver-interface` compares with `REFERENCE.md`. Add those without explanation and say so in the PR.

## Releasing

Each published package has its own version and CHANGELOG. Publishing a GitHub release or pre-release triggers `.github/workflows/node-js-publish.yml` to stage the package named by its tag on npm. Saving a draft leaves the package unstaged until you publish the release. A staged version is not installable until a maintainer approves it with two-factor authentication. The workflow cannot publish by itself, because the packages' trusted publishers on npm allow staging only.

| Tag | Package |
|-----|---------|
| `framework-v<version>` | `@filby/framework` from `framework/` |
| `ui-v<version>` | `@filby/ui` from `ui/`, built by its `prepack` script |
| `driver-interface-v<version>` | `@filby/driver-interface` from `driver-interface/`, built by its `prepack` script |
| `github-driver-v<version>` | `@filby/github-driver` from `github-driver/`, built by its `prepack` script |
| `pg-session-store-v<version>` | `@filby/pg-session-store` from `pg-session-store/`, built by its `prepack` script |

1. In a PR, bump `version` in the package's `package.json` and add the release to its CHANGELOG.
2. Merge the PR.
3. Publish a GitHub release with a new tag such as `framework-v1.0.0`. The workflow fails without staging if the prefix is unknown or the version after `-v` differs from the package's `package.json`.
4. When the workflow has finished, approve the staged version under Staged Packages on npmjs.com, or find its id with `npm stage list` and run `npm stage approve <stage-id>`. Both need a logged-in maintainer.

A staged version takes its version number even if it is rejected, so a rejected release needs a new version. The workflow runs as it was at the release's tag, so re-running a failed run does not pick up a later fix to the workflow. To use the fix, delete the failed release and its tag, tag the corrected commit and publish the release again.

GitHub generates release notes from the previous release, whichever package it was for. Set "Previous tag" to the last tag with the same prefix, or run `gh release create <tag> --generate-notes --notes-start-tag <previous tag>`.

## README and documentation style

npm shows about 65,000 characters of a README and drops the rest. `framework/README.md` holds the overview and guide and must stay under that. Reference material goes in `framework/REFERENCE.md`. A link from one to the other is an absolute GitHub URL, so that it works on npm.

Write clear, practical documentation in professional UK English. The reader should understand what the software does, why it is useful and how to use it without having to reconstruct the explanation from implementation details.

### Start with the reader's problem

Open with a brief explanation of what the project lets the reader do. Make the benefits apparent through concrete behaviour and examples. For Filby, that includes scheduling changes, reading the values in force at a given time, and keeping applications on the same snapshot as new data takes effect.

Introduce concepts before explaining their mechanics. Do not begin with configuration, architecture or internal terminology that the reader cannot yet place in context.

Assume the reader is competent but unfamiliar with this project. Explain project-specific concepts without teaching general programming unnecessarily. For tools used by non-engineers, explain their workflow in familiar language and put engineering reference material separately.

The top-level README introduces Filby and links to its components. A package README should stand on its own for someone arriving from npm. After the introduction and contents, make the prerequisites and the installation or launch command easy to find. Link to the tutorial for the full walkthrough. For tools with a launcher, show the command a user runs directly, even if the repository also has a convenience script.

### Build a connected explanation

Organise the README around the questions a reader will ask, in roughly the order they will ask them. A useful progression is: purpose, a small working example, essential concepts, normal usage, configuration and relevant limitations. Adapt this to the project rather than mechanically including every section.

Start a new paragraph when the reader needs to switch subjects. Keep a statement with its reason, example, consequence or exception. Use short sentences to develop the idea. A one-sentence paragraph is a cue to check whether it belongs with the paragraph before or after it. It can stand alone to introduce a table, list or code block when no related paragraph fits, or to state an independent rule.

Put an example's explanation together, usually before its code or table. When two blocks illustrate the same point, introduce them together. Keep short lead-ins that tell a first-time reader why a concept, table or example matters.

Use short, descriptive headings. Give related sections a shared parent, as with Projection API and Admin API under Serving over HTTP. Use lists for parallel items or ordered steps. Keep contents and jump links aligned with the headings.

Explain each rule fully in its natural location. Elsewhere, refer back to it where the reader needs a reminder. Remove repeated introductions, benefits and summaries. Keep detailed API and DSL material in the existing reference, with links from the guide where readers need it.

### Explain observable behaviour precisely

Describe what happens when the reader takes an action. Be explicit about relevant defaults, conditions, scope and consequences.

For example, explain that passing the same change set id lets two applications read the same snapshot even when a new change set takes effect between requests.

Where applicable, explain:

- What triggers an operation.
- Which files, rows, records or fields it affects.
- What happens to anything outside that scope.
- Whether the result is immediate, scheduled, draft or published.
- What happens when the operation is repeated or fails.

Include these details where they affect the reader's decisions. Do not turn every section into an exhaustive catalogue of edge cases.

Describe the behaviour users can rely on. Say that one instance applies pending migrations while the others wait, and one instance handles each notification delivery attempt. Skip the locking queries and bookkeeping tables. Leave out obvious validation rules and statements that commands report errors. Retain constraints that affect usage, such as duration syntax, what `0s` does where supported, or the limits of numeric JSON values. Describe failures by their condition and handling, without relying on exact error message text.

Distinguish requirements from recommendations, supported behaviour from future ideas, and examples from restrictions. A business-specific example must not accidentally imply that a general-purpose tool only supports that business case.

### Use examples to carry the explanation

Introduce the simplest realistic example that demonstrates the project's value. Keep names, data and terminology consistent as the explanation develops.

Before showing code or YAML, explain what the reader is about to set up. Define unfamiliar terms and shorthand when they first appear. For example, explain that `Park@1` and `Parks@1` refer to version 1 of an entity and projection respectively before using `Name@version` in a migration. Introduce the action and file before asking the reader to save it.

Show enough input and output for the reader to understand the result. Use annotations to explain why a setting matters. For example, explain that node-pg reads `NUMERIC` as a string to preserve precision, then show when `json: number` is safe and when `json: string` preserves the exact value or trailing zeros. Keep data in CSV when it makes a change set easier to follow.

Use compact Markdown tables for condition-to-result rules, comparisons, options and query examples. Prefer plain text in cells unless code formatting carries meaning. In the JavaScript API, group related methods, give each method a linkable heading with its name, and show its call in a fenced code block. Break long calls across lines. Use numbered steps for workflows and fenced blocks with language identifiers for commands, configuration and code.

Keep examples focused. Avoid large outputs, repeated commands and implementation scaffolding that obscure the point. Put advanced details after the reader has understood the normal case.

For a UI README, use a real screenshot that shows enough of the interface to be recognisable. Give it a caption that makes sense to a newcomer. Use the tutorial for screenshots of individual steps and link to it from the README.

### Keep the language direct

Use familiar words, concrete nouns and active verbs. Be succinct by removing repetition and unnecessary framing, while preserving the reasoning and technical detail the reader needs.

Avoid:

- Marketing claims such as “powerful”, “seamless”, “robust” and “flexible” without a specific, useful explanation.
- Agent-like phrases such as “Let's dive in”, “It's worth noting” and “This ensures”.
- “Simply”, “just”, “obviously” and “of course”.
- Rhetorical questions, philosophical commentary and unnecessary analogies.
- Contrastive slogans such as “This isn't X. It's Y.”
- Em dashes and bold emphasis within sentences.

State limitations plainly. Do not oversell the project or disparage alternatives.

### Verify before finishing

Read the relevant code, tests and existing documentation before asserting behaviour. Check commands, option names, defaults and examples against the implementation. Run `node --test framework/test/readme.test.js` to validate `yaml` migration examples in the framework README, reference and tutorials. Mark a deliberately partial block with a `# filby:skip-validation` comment. In `driver-interface`, `npm test` compares the Constants table and each operation signature in `REFERENCE.md` with `src/interface.ts`. It finds an operation by its `#### ƒ name` heading and the first `ts` block beneath it. Check that contents and cross-references target the right headings, and consider existing links when renaming a heading. When documenting a proposed design, identify it as proposed.

Do not invent behaviour to make the explanation smoother. Flag material ambiguities or contradictions rather than silently resolving them. During a prose rewrite, preserve the intended technical meaning and raise any proposed behavioural changes separately.

Finally, read the document from the perspective of someone encountering the project for the first time. Remove unexplained terms, abrupt jumps, duplication and sentences that add no useful information.

### Updating existing documentation

Treat the existing README as an established document. Apply the writing guidance to the material you change, without using it as a reason to rewrite unrelated sections.

Before editing, read enough of the document to understand its structure, terminology, audience and where the information belongs.

Integrate the change into the existing explanation:

- Update the relevant passages rather than appending a new section by default.
- Replace superseded information and remove any repetition your change would introduce.
- Check related examples, tables and cross-references for consistency.
- Adjust surrounding prose where necessary so the explanation still flows naturally.
- Preserve useful detail, established terminology and unaffected content.

Match the surrounding style where it is clear and effective. Improve awkward wording within the affected passage, but leave unrelated stylistic improvements for a separate task.

Keep the scope proportionate to the request. A local change usually needs a local edit. A change to a core concept may require updates across several sections. Follow its consequences through the document rather than merely adding a caveat.

If the requested change reveals a wider structural problem, explain it separately unless restructuring is necessary to make the update accurate and understandable.
