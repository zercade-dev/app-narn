/**
 * Japanese, Chinese and Korean are typed through an input method. The Enter that confirms
 * a word there and the Escape that drops it are not meant for the app, which would save or
 * send the half finished text, or close its editor.
 */
export function leaveKeysToInputMethod(): void {
  globalThis.addEventListener(
    'keydown',
    (event) => {
      // Safari sends the Enter only after the word is confirmed, but still with this code.
      if (event.isComposing || event.keyCode === 229) event.stopImmediatePropagation();
    },
    { capture: true },
  );
}
