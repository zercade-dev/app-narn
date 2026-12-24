/**
 * Why the web version didn't take a text: somebody has `changed` the one it was based on,
 * the string is `gone`, the old text belongs to a person and the key may not replace it
 * (`protected`), the person or the key may not write it at all (`not-allowed`), or it can't
 * be stored (`invalid`).
 */
export type RefusalReason = 'changed' | 'gone' | 'protected' | 'not-allowed' | 'invalid';

/** Who changed a translation last. Without `by`, NARN has no name to show. */
export interface TextAuthor {
  by?: string;
  /** It was the owner of the key, here or with another agent. */
  you?: true;
  /** The words came from a copy of the owner of the key. Somebody else can have marked them since. */
  yourWords?: true;
  at: number;
}
