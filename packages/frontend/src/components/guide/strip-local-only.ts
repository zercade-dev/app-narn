/**
 * Removes a guide's `<!-- name --> … <!-- /name -->` blocks, for readers who don't have what
 * they are about.
 *
 * - Fence markers and everything between them (inclusive) are removed, with the line break
 *   after them, so a list goes on when only some of its items are in a fence.
 * - Any 3+ run of newlines left behind by the removal is collapsed to a
 *   single blank line (`\n\n`) so no dangling gap remains.
 * - Markdown with no fences is returned unchanged (referentially, when no
 *   fence is present, the same string content is returned).
 * - Idempotent: running it again on its own output is a no-op.
 */
function strip(md: string, name: string): string {
  const stripped = md.replace(
    new RegExp(`<!--\\s*${name}\\s*-->[\\s\\S]*?<!--\\s*/${name}\\s*-->\\n?`, 'g'),
    '',
  );
  return stripped === md ? md : stripped.replace(/\n{3,}/g, '\n\n');
}

/** Hides self-hosted-only sections when rendering the Guide in cloud mode (`cloudManaged`). */
export const stripLocalOnly = (md: string): string => strip(md, 'local-only');

/** Hides what is about AI in a shared project, where people edit by hand. */
export const stripAi = (md: string): string => strip(md, 'with-ai');
