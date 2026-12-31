/**
 * Whether somebody is putting a word together with an input method, as for Japanese or
 * Chinese. The browser drops the word if its field changes meanwhile.
 */
let composingIn: EventTarget | null = null;
const LOOK_AGAIN_MS = 50;

const onStart = ({ target }: Event) => {
  composingIn = target;
};
const onEnd = () => {
  composingIn = null;
};

/** Keeps track of it until the returned function is called. */
export function watchComposition(): () => void {
  document.addEventListener('compositionstart', onStart);
  document.addEventListener('compositionend', onEnd);
  return () => {
    document.removeEventListener('compositionstart', onStart);
    document.removeEventListener('compositionend', onEnd);
    composingIn = null;
  };
}

/** Waits for the word. Not every browser says so if the field is left in the middle of it. */
export async function wordFinished(): Promise<void> {
  while (composingIn !== null && composingIn === document.activeElement) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
  }
}
