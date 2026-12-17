/** True while someone types in a field or a dialog is open, when single-key shortcuts must stay out of the way. */
export function busyKeyboard(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  return event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
    || !!target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
    || !!document.querySelector('[role="dialog"], [role="alertdialog"]')
}
