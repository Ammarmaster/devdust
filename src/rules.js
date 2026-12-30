/**
 * Each rule says: a folder named one of `dirs`, sitting next to one of `markers`
 * (or containing the `contains` file), is a regenerable artifact of `type`.
 *
 * Only folders your tools rebuild on the next install/build belong here.
 * Never add folders that can hold hand-written or committed work (dist, out, lib, ...).
 */
export const RULES = [
  {
    type: 'node',
    dirs: ['node_modules', '.next', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache', '.angular', '.expo', 'storybook-static'],
    markers: ['package.json'],
    rebuild: 'npm install / npm run build',
  },
  { type: 'flutter', dirs: ['build', '.dart_tool'], markers: ['pubspec.yaml'], rebuild: 'flutter pub get' },
  {
    type: 'gradle',
    dirs: ['build', '.gradle', '.cxx'],
    markers: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'],
    rebuild: './gradlew build',
  },
  { type: 'maven', dirs: ['target'], markers: ['pom.xml'], rebuild: 'mvn package' },
  { type: 'rust', dirs: ['target'], markers: ['Cargo.toml'], rebuild: 'cargo build' },
  { type: 'python', dirs: ['.venv', 'venv', 'env'], contains: 'pyvenv.cfg', rebuild: 'python -m venv .venv' },
  { type: 'python', dirs: ['.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox'], rebuild: 'regenerated on next run' },
  { type: 'dotnet', dirs: ['bin', 'obj'], markers: ['*.csproj', '*.fsproj', '*.vbproj'], rebuild: 'dotnet build' },
  { type: 'cocoapods', dirs: ['Pods'], markers: ['Podfile'], rebuild: 'pod install' },
  { type: 'swift', dirs: ['.build'], markers: ['Package.swift'], rebuild: 'swift build' },
  { type: 'elixir', dirs: ['_build', 'deps'], markers: ['mix.exs'], rebuild: 'mix deps.get' },
  { type: 'zig', dirs: ['zig-out', 'zig-cache', '.zig-cache'], markers: ['build.zig'], rebuild: 'zig build' },
  { type: 'terraform', dirs: ['.terraform'], markers: ['*.tf'], rebuild: 'terraform init' },
  { type: 'haskell', dirs: ['.stack-work'], markers: ['stack.yaml'], rebuild: 'stack build' },
];

export const TYPES = [...new Set(RULES.map((r) => r.type))];

function hasMarker(markers, siblingNames) {
  for (const marker of markers) {
    if (marker.startsWith('*')) {
      const ext = marker.slice(1);
      for (const name of siblingNames) if (name.endsWith(ext)) return true;
    } else if (siblingNames.has(marker)) {
      return true;
    }
  }
  return false;
}

/**
 * @param {string} dirName name of the candidate folder
 * @param {Set<string>} siblingNames names of everything next to it
 * @param {string[]} [only] restrict to these types
 */
export function matchRule(dirName, siblingNames, only) {
  for (const rule of RULES) {
    if (only && !only.includes(rule.type)) continue;
    if (!rule.dirs.includes(dirName)) continue;
    if (rule.markers && !hasMarker(rule.markers, siblingNames)) continue;
    return rule;
  }
  return null;
}
