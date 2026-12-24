import { useUi } from './store/ui'

/** Right-click in the chat side: copy the selection, or paste into a text box. The terminal has its own. */
export async function onRightClick(e: MouseEvent): Promise<void> {
  const api = window.photon?.clipboard
  if (!api || e.defaultPrevented || !useUi.getState().rightClickPaste) return
  const el = e.target as HTMLElement
  const field =
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.selectionStart !== null)
      ? el
      : null
  const selected = field
    ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)
    : (window.getSelection()?.toString() ?? '')
  if (selected) {
    e.preventDefault()
    await api.write(selected)
    if (field) field.setSelectionRange(field.selectionEnd, field.selectionEnd)
    else window.getSelection()?.removeAllRanges()
  } else if (field && !field.readOnly && !field.disabled) {
    e.preventDefault()
    const text = await api.read()
    field.focus()
    // goes through the browser's own editing, so React sees it and Ctrl+Z works
    if (text) document.execCommand('insertText', false, text)
  }
}
