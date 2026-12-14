# Releasing a version

A version goes out from the owner's Mac: the Developer ID certificate and the EdDSA key of the updates (account
`stripbay` of Sparkle's `generate_keys`) never leave its keychain.

1. In a pull request, bump `version` in `package.json` (the app takes its version there) and write its notes under
   `## 0.2.0` in `CHANGELOG.md`: the main changes, in words for the people who use Stripbay.
2. Once it is merged, from a checkout at `origin/main`, see what would go out: `bun scripts/release.ts 0.2.0 --dry-run`.
3. Publish it: `bun scripts/release.ts 0.2.0 --notarize <profile>`. The keychain asks once to let `generate_appcast`
   use the key.

```
build from a worktree of the commit ─▶ sign (Developer ID) ─▶ disk image ─▶ notarize + staple
   ─▶ appcast.xml + a delta from each of the 5 previous versions, all signed (EdDSA)
   ─▶ draft release, each file checked on GitHub ─▶ published as the latest ─▶ releases/latest/download/appcast.xml
```

|            | `--dry-run`                                           | `--notarize <profile>`                                 |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------ |
| App        | ad hoc                                                | Developer ID, notarized and stapled                    |
| Disk image | not signed                                            | Developer ID, notarized and stapled                    |
| Updates    | signed with a key of its own                          | signed with the keychain's, checked against the app's  |
| GitHub     | reads the releases                                    | a draft, checked, then published                       |
| Refuses    | a version not in package.json, published or not newer | the same, a checkout behind origin/main, a stale draft |
|            | or without notes in CHANGELOG.md                      |                                                        |

- The deltas update from the disk images of the previous versions, downloaded from their releases: nothing to keep.
- The notes are the section of the version in `CHANGELOG.md`: the body of its release on GitHub, and the window
  Sparkle shows before it installs it (in HTML, each `#123` linked to its pull request). One line per paragraph and
  item, which Prettier keeps: GitHub breaks the line at each newline of a release.
- A patch version (`1.2.1`) repeats the notes of its minor (`1.2.0`) under its own items: the window of Sparkle shows
  only the notes of the version it installs, and whoever skipped the minor reads them there.
- Everything it makes stays in `build/release-<version>` (`--out` for another folder).
- A draft that fails on the way is deleted, and `releases/latest/download/appcast.xml` never names a missing file. A
  published version cannot be taken back cleanly: dry-run first.
