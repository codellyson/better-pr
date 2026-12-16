/** First match wins, so `.d.ts` and test files come before plain `.ts`. */
const FILES: [RegExp, string][] = [
  [/(^|\/)package\.json$/, 'i-catppuccin-npm'],
  [/\.(?:test|spec)\.[cm]?[jt]sx?$/, 'i-catppuccin-typescript-test'],
  [/\.d\.[cm]?ts$/, 'i-catppuccin-typescript-def'],
  [/\.vue$/, 'i-catppuccin-vue'],
  [/\.tsx$/, 'i-catppuccin-typescript-react'],
  [/\.jsx$/, 'i-catppuccin-javascript-react'],
  [/\.[cm]?ts$/, 'i-catppuccin-typescript'],
  [/\.[cm]?js$/, 'i-catppuccin-javascript'],
  [/\.json5?$/, 'i-catppuccin-json'],
  [/\.ya?ml$/, 'i-catppuccin-yaml'],
  [/\.toml$/, 'i-catppuccin-toml'],
  [/\.md$/, 'i-catppuccin-markdown'],
  [/\.html?$/, 'i-catppuccin-html'],
  [/\.(?:css|postcss)$/, 'i-catppuccin-css'],
  [/\.s[ac]ss$/, 'i-catppuccin-sass'],
  [/\.svg$/, 'i-catppuccin-svg'],
  [/\.(?:png|jpe?g|gif|webp|avif|ico)$/, 'i-catppuccin-image'],
  [/\.(?:woff2?|ttf|otf|eot)$/, 'i-catppuccin-font'],
  [/\.wasm$/, 'i-catppuccin-web-assembly'],
]

const FOLDERS: Record<string, string> = {
  src: 'i-catppuccin-folder-src',
  dist: 'i-catppuccin-folder-dist',
  node_modules: 'i-catppuccin-folder-node',
  test: 'i-catppuccin-folder-tests',
  tests: 'i-catppuccin-folder-tests',
  public: 'i-catppuccin-folder-public',
  components: 'i-catppuccin-folder-components',
  utils: 'i-catppuccin-folder-utils',
  config: 'i-catppuccin-folder-config',
  assets: 'i-catppuccin-folder-images',
  scripts: 'i-catppuccin-folder-scripts',
  styles: 'i-catppuccin-folder-styles',
  lib: 'i-catppuccin-folder-lib',
}

export function fileIcon(path: string): string {
  return FILES.find(([match]) => match.test(path))?.[1] ?? 'i-catppuccin-file'
}

export function folderIcon(path: string): string {
  return FOLDERS[path.split('/').pop()!.toLowerCase()] ?? 'i-catppuccin-folder'
}
