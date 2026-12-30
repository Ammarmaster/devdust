<div align="center">

# devdust

**Find the gigabytes your old projects are hoarding, and get them back in seconds.**

`node_modules` · Gradle · Flutter · Rust · Python venvs · .NET · Maven · CocoaPods · and more

[![npm](https://img.shields.io/npm/v/devdust?color=cb3837)](https://www.npmjs.com/package/devdust)
[![CI](https://github.com/Ammarmaster/devdust/actions/workflows/ci.yml/badge.svg)](https://github.com/Ammarmaster/devdust/actions/workflows/ci.yml)
![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![license](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/demo.svg" alt="devdust scanning a code folder and listing node_modules, Flutter build and Gradle folders by size" width="760">

</div>

```bash
npx devdust ~/code
```

No install, no config, no dependencies. It scans, shows you what's big and stale, and deletes only what you pick.

## Why

Every project you ever cloned left something behind: a 500 MB `node_modules`, a 3 GB Flutter `build`, a Rust `target` that quietly hit 4 GB. Most of us work across stacks, so devdust knows a dozen of them, and it checks for the project file before it lists anything.

The first time I ran devdust on my own projects folder, it found **14 GB** across 85 folders: Flutter builds, Gradle caches, Next.js `.next` folders, and `node_modules` from apps I hadn't opened in months.

## What it finds

devdust only touches folders that your tools **rebuild on the next install or build**. A folder counts only when the file that proves it sits next to it.

| Type | Folders | Must sit next to | Get it back with |
|---|---|---|---|
| node | `node_modules` `.next` `.nuxt` `.svelte-kit` `.turbo` `.parcel-cache` `.angular` `.expo` `storybook-static` | `package.json` | `npm install` / `npm run build` |
| flutter | `build` `.dart_tool` | `pubspec.yaml` | `flutter pub get` |
| gradle | `build` `.gradle` `.cxx` | `build.gradle(.kts)` / `settings.gradle(.kts)` | `./gradlew build` |
| rust | `target` | `Cargo.toml` | `cargo build` |
| maven | `target` | `pom.xml` | `mvn package` |
| python | `.venv` `venv` `env` (containing `pyvenv.cfg`), `.pytest_cache` `.mypy_cache` `.ruff_cache` `.tox` | — | `python -m venv .venv` |
| dotnet | `bin` `obj` | `*.csproj` / `*.fsproj` / `*.vbproj` | `dotnet build` |
| cocoapods | `Pods` | `Podfile` | `pod install` |
| swift | `.build` | `Package.swift` | `swift build` |
| elixir | `_build` `deps` | `mix.exs` | `mix deps.get` |
| zig | `zig-out` `zig-cache` `.zig-cache` | `build.zig` | `zig build` |
| terraform | `.terraform` | `*.tf` | `terraform init` |
| haskell | `.stack-work` | `stack.yaml` | `stack build` |

A `build` folder next to `package.json` is **not** touched, because some projects commit it. A `target` folder with no `Cargo.toml` or `pom.xml` next to it is **not** touched either.

For Terraform, the default local resource state (`terraform.tfstate`,
`terraform.tfstate.backup`, `terraform.tfstate.d/`) and
`.terraform.lock.hcl` are separate from the `.terraform/` cache and are not
targets. See [Terraform's working directory documentation](https://developer.hashicorp.com/terraform/cli/init).
The cache also records backend configuration and the selected workspace: after
cleanup, rerun `terraform init` with the original backend settings and reselect
the intended workspace before running a plan or apply. Do not select this
cache if you have placed custom state or other non-regenerable files inside it,
or while a Terraform operation is running.

## Usage

```bash
npx devdust                 # scan the current folder
npx devdust ~/code          # scan somewhere else
```

In the picker:

| Key | Does |
|---|---|
| `↑` `↓` / `j` `k` | move |
| `space` | select / unselect |
| `a` | select all |
| `o` | select everything in projects untouched for 30+ days |
| `s` | sort by size → age → path |
| `enter` | delete the selection (asks `y/N` first) |
| `q` | quit |

### Scripts and CI

```bash
# what's big and old?
npx devdust ~/code --older-than 3m --min-size 200mb --list

# machine-readable
npx devdust ~/code --json > report.json

# clean every Rust and Node artifact older than 6 months, no questions
npx devdust ~/code --only node,rust --older-than 6m --delete --yes

# see what would go first
npx devdust ~/code --delete --dry-run
```

| Option | |
|---|---|
| `-o, --older-than <age>` | only projects untouched for this long: `30d`, `8w`, `6m`, `1y` |
| `-m, --min-size <size>` | only folders at least this big: `100mb`, `1gb` |
| `-t, --only <types>` | comma-separated types from the table above |
| `-l, --list` | print a table instead of opening the picker |
| `--json` | print JSON |
| `--delete` | delete everything that matches (asks first unless `--yes`) |
| `-y, --yes` | skip the confirmation |
| `--dry-run` | show what `--delete` would remove |

## Honest numbers

- **Sizes are what you actually get back.** Hard-linked files (pnpm stores, some Cargo setups) are shared with another copy on disk, so deleting one link frees nothing. devdust doesn't count them. That's why a pnpm `node_modules` can show a few KB.
- **Age is when the project was last touched.** It's the newest change among the project's own files, not the artifact folder's date, which changes on every install.
- **It never follows symlinks or junctions**, never enters `.git`, and skips OS folders (`Windows`, `Program Files`, `AppData`, `~/Library`) and global tool caches (`~/.npm`, `~/.gradle`, `~/.cargo`, …).

## Requirements

Node.js 20 or newer. Works on Windows, macOS and Linux.

## Contributing

New ecosystems are one entry in [`src/rules.js`](src/rules.js) plus a test. See [CONTRIBUTING.md](CONTRIBUTING.md). Good first issues are labeled [`good first issue`](https://github.com/Ammarmaster/devdust/labels/good%20first%20issue).

If devdust gave you some disk back, a ⭐ helps other people find it.

## License

[MIT](LICENSE)
