# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-13

### Added

- OpenCode V2 plugin `cjk-guard` (`Plugin.define` with a stable `id`).
- Prevention: a language rule injected into every model request through the
  `context` session hook.
- Live correction: the `http.response` hook rewrites streamed SSE and plain JSON
  provider responses, removing or replacing Han characters.
- Built-in Chinese → Russian dictionary (~150 common words).
- Translation of words outside the dictionary by the same model that serves the
  request, with an in-memory cache, a recursion guard and a timeout.
- Options: `enabled`, `instruction`, `sanitize`, `reasoning`, `temperature`,
  `map`, `translate`.
- Russian and English READMEs, MIT license.
