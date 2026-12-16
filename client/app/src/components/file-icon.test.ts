import { expect, it } from 'vitest'
import { fileIcon, folderIcon } from './file-icon'

it('prefers the most specific match and falls back to a plain icon', () => {
  expect(fileIcon('src/a.test.ts')).toBe('i-catppuccin-typescript-test')
  expect(fileIcon('src/a.d.ts')).toBe('i-catppuccin-typescript-def')
  expect(fileIcon('src/a.ts')).toBe('i-catppuccin-typescript')
  expect(fileIcon('main.go')).toBe('i-catppuccin-file')
  expect(folderIcon('packages/app/Src')).toBe('i-catppuccin-folder-src')
  expect(folderIcon('internal')).toBe('i-catppuccin-folder')
})
