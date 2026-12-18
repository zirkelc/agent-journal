# Changelog

## [0.13.1](https://github.com/zirkelc/agent-journal/compare/v0.13.0...v0.13.1) (2026-12-18)


### Documentation

* rewrite the READMEs to one structure, with recall and recaps through the agent ([4902529](https://github.com/zirkelc/agent-journal/commit/4902529fe57a013d42a13b66832004d65ca658b9))

## [0.13.0](https://github.com/zirkelc/agent-journal/compare/v0.12.0...v0.13.0) (2026-12-18)


### Features

* read every entry of a recap in full, with recaps split into sub-agent parts ([13a578d](https://github.com/zirkelc/agent-journal/commit/13a578d646f71b7f1acdbeb5f0dc630fb032b5cd))

## [0.12.0](https://github.com/zirkelc/agent-journal/compare/v0.11.2...v0.12.0) (2026-12-15)


### Features

* add recaps, saved summaries of a day, week, month or year ([63dbb62](https://github.com/zirkelc/agent-journal/commit/63dbb62f01af661bc0e3e82a247f055175176543))


### Tests

* take the Claude Code tool names from the shared prefixes in the plugin spec ([f686b87](https://github.com/zirkelc/agent-journal/commit/f686b87fe10486e9e400efdde574ec85ee8c3d84))

## [0.11.2](https://github.com/zirkelc/agent-journal/compare/v0.11.1...v0.11.2) (2026-12-11)


### Bug Fixes

* **codex:** name both hooks in the hooks list of Codex ([#21](https://github.com/zirkelc/agent-journal/issues/21)) ([e286e1d](https://github.com/zirkelc/agent-journal/commit/e286e1d6704477e5e396db73bd4f7817e49073e8))

## [0.11.1](https://github.com/zirkelc/agent-journal/compare/v0.11.0...v0.11.1) (2026-12-11)


### Bug Fixes

* show the README's slogan and questions on the plugin pages ([#19](https://github.com/zirkelc/agent-journal/issues/19)) ([9175d4d](https://github.com/zirkelc/agent-journal/commit/9175d4dec4d3de3fbab2bf02d4a1caa602e143ad))

## [0.11.0](https://github.com/zirkelc/agent-journal/compare/v0.10.1...v0.11.0) (2026-12-11)


### Features

* **codex:** give Codex the journal tools through an MCP server ([#17](https://github.com/zirkelc/agent-journal/issues/17)) ([6824191](https://github.com/zirkelc/agent-journal/commit/6824191a38a3ced2cda42addef2231d8acfc564b))

## [0.10.1](https://github.com/zirkelc/agent-journal/compare/v0.10.0...v0.10.1) (2026-12-11)


### Bug Fixes

* **claude-code:** update the mod to the mod API of current Claude Code ([#15](https://github.com/zirkelc/agent-journal/issues/15)) ([7a1844f](https://github.com/zirkelc/agent-journal/commit/7a1844f667d9a3665d8ba4e37402fa3acd2493a8))

## [0.10.0](https://github.com/zirkelc/agent-journal/compare/v0.9.0...v0.10.0) (2026-11-13)


### Features

* filter entries by branch and by commit ([#13](https://github.com/zirkelc/agent-journal/issues/13)) ([23c3646](https://github.com/zirkelc/agent-journal/commit/23c3646b6b77ce4377952850f21a730dde59bcac))

## [0.9.0](https://github.com/zirkelc/agent-journal/compare/v0.8.0...v0.9.0) (2026-11-13)


### Features

* record the branch and the commit in each entry ([#11](https://github.com/zirkelc/agent-journal/issues/11)) ([bc535fb](https://github.com/zirkelc/agent-journal/commit/bc535fbe5ed4f373533df1a8b034663defc105bc))


### Documentation

* shorten the Pi README and leave the details to the main README ([9315e36](https://github.com/zirkelc/agent-journal/commit/9315e36e0eb065050d1de4ae79cf272e691710ce))

## [0.8.0](https://github.com/zirkelc/agent-journal/compare/v0.7.0...v0.8.0) (2026-10-29)


### Features

* **claude-code:** show the journal tool calls short in the transcript ([924156a](https://github.com/zirkelc/agent-journal/commit/924156a521ac2e3f68963c692ac8c87e3902a938))


### Documentation

* record the Claude Code and Pi images again with the journal tools ([1bef901](https://github.com/zirkelc/agent-journal/commit/1bef9013730d9d443b0b1dfe3be7d7fa4149dbae))

## [0.7.0](https://github.com/zirkelc/agent-journal/compare/v0.6.0...v0.7.0) (2026-10-28)


### Features

* **claude-code:** filter the journal tools by directory, host, user and agent ([30166d8](https://github.com/zirkelc/agent-journal/commit/30166d8c8b82c1934c3c7150be9d0a55f2e5975b))
* **claude-code:** write and recall the journal with the plugin's own tools ([#8](https://github.com/zirkelc/agent-journal/issues/8)) ([30166d8](https://github.com/zirkelc/agent-journal/commit/30166d8c8b82c1934c3c7150be9d0a55f2e5975b))


### Bug Fixes

* give the model the candidates of an id prefix, check the summary before the CLI, and keep the page of a long period ([30166d8](https://github.com/zirkelc/agent-journal/commit/30166d8c8b82c1934c3c7150be9d0a55f2e5975b))
* keep read inside the journal folder, count a summary in characters in every shell, and note what a long period left out ([30166d8](https://github.com/zirkelc/agent-journal/commit/30166d8c8b82c1934c3c7150be9d0a55f2e5975b))
* **pi:** name the tools agent_journal_list, agent_journal_read and agent_journal_write ([30166d8](https://github.com/zirkelc/agent-journal/commit/30166d8c8b82c1934c3c7150be9d0a55f2e5975b))


### Code Refactoring

* move the CLI, the templates and the shared TypeScript into shared/, and the install command into the CLI ([30166d8](https://github.com/zirkelc/agent-journal/commit/30166d8c8b82c1934c3c7150be9d0a55f2e5975b))

## [0.6.0](https://github.com/zirkelc/agent-journal/compare/v0.5.0...v0.6.0) (2026-10-28)


### Features

* add the Pi extension, an eval of the journal rules, and Release Please ([#5](https://github.com/zirkelc/agent-journal/issues/5)) ([56b53c3](https://github.com/zirkelc/agent-journal/commit/56b53c39d937df79b57bf1a6d6cf0964cd7d1597))
* count the matches of list for each value of a field with --by ([63e12ee](https://github.com/zirkelc/agent-journal/commit/63e12eed527fb88281996dce27f16e2f3c9aee00))
* give both rule variants the values of the session in one section, and show an example for each filter ([3728b64](https://github.com/zirkelc/agent-journal/commit/3728b648a1f10eaced0450a593929c283ed1de4a))
* **pi:** filter the journal tools by directory, host, user and agent, and say how many older matches a cut list left out ([5a8383d](https://github.com/zirkelc/agent-journal/commit/5a8383db0f6eced46959b6d2aa23647f3931249d))
* pull the journal on each sync and sync when a session starts ([0514dd5](https://github.com/zirkelc/agent-journal/commit/0514dd5eb8ec3435fc7ac37db22a4f53f6e2fb1e))


### Bug Fixes

* **claude-code:** load the pane's list again after /clear, and add a Pi recording to the README ([6f5e9be](https://github.com/zirkelc/agent-journal/commit/6f5e9be91ce3ddb1792b897eedccf9fb029f4d02))
* quote every frontmatter value but the date, and escape backslashes ([ae9b722](https://github.com/zirkelc/agent-journal/commit/ae9b72220f9689ffadb0b8996bb0f63f05d525c1))
* record the model of an entry by its API id, the same in every harness ([#7](https://github.com/zirkelc/agent-journal/issues/7)) ([ea9cdd3](https://github.com/zirkelc/agent-journal/commit/ea9cdd3037d73f11184c79f102c56a77ad33e4bf))
* say that the journal is empty or missing in every answer of the CLI and the Pi tools ([23e751f](https://github.com/zirkelc/agent-journal/commit/23e751f16be647b4cac946cba9a08a36a27c28be))


### Documentation

* link the Pi and Claude Code READMEs to the main README, and show the Pi recording on npm ([835dd7d](https://github.com/zirkelc/agent-journal/commit/835dd7d6dca1159a567d960280d5b84ee66f7ffc))
* remove the tools toggle from the Pi README ([de5c644](https://github.com/zirkelc/agent-journal/commit/de5c644d169d4fad0ca9eeccff5c8ec287acd3b1))
* write the README example entry with double quotes, as the CLI does ([ec28a89](https://github.com/zirkelc/agent-journal/commit/ec28a89be1438685df8030ae395422d76c2e0a55))


### Miscellaneous Chores

* add the logo ([0fb103e](https://github.com/zirkelc/agent-journal/commit/0fb103e6fa8ba843df7ba643e2a3244763ee25e2))
