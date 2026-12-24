# Changelog

## 0.1.0

The first version of the driver interface, for the parts of a driver that the Releases page of Filby UI uses.

- The TypeScript definitions of a driver: its name and capabilities, signing in and out, reading drafts, changes, releases and the origin of a migration, and proposing, approving and withdrawing a draft or a release.
- `contractVersion`, which a driver and Filby UI each state so that Filby UI can refuse a driver written for another version.
- The compliance cases, exported as plain objects that import no test runner, and `casesFor`, which returns the cases that apply to a driver's capabilities.
- The definition of the fixture a driver supplies to run the cases.
- `registerCases` in `@filby/driver-interface/node-test`, which registers the cases with `node:test`.
