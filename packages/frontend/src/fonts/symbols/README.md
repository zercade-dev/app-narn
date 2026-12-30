# The symbol font

`symbols.css` defines the font family **NARN Symbols**: 2,543 symbols that Geist doesn't have,
such as hearts, stars, arrows and math signs. Every font list names it right after NARN's text
fonts (`src/index.css`, `src/themes/pixel.css`, `src/themes/techno.css`). So a symbol in a text
looks the same on every computer, and it is no empty box on a computer without a font for it.

Each file is a part of a free font. No character is in two of the files, and the browser only
downloads the ones a text needs.

| File                        | Taken from          | Version | Commit in `google/fonts` |
| --------------------------- | ------------------- | ------- | ------------------------ |
| `m-plus-1p.woff2`           | M PLUS 1p Regular   | 1.062   | `a24c920263`             |
| `noto-sans-symbols-2.woff2` | Noto Sans Symbols 2 | 2.008   | `7b6724ac7e`             |
| `noto-sans-symbols.woff2`   | Noto Sans Symbols   | 2.003   | `caa8c83707`             |
| `noto-sans-math.woff2`      | Noto Sans Math      | 3.000   | `dbd1ab6e65`             |

Where two of the fonts have a symbol, the one further up in this table draws it. There are two
exceptions: all circled letters come from Noto Sans Symbols, so they match, and the small
triangles such as U+25BE come from Noto Sans Math, which draws them bigger.

All four are under the SIL Open Font License 1.1, see `LICENSE.txt`.

## What is left out on purpose

- Letters, and Chinese, Japanese and Korean punctuation: they belong with the font of the
  language around them. The two wave dashes (U+301C and U+FF5E) are the exception.
- Characters that are colour emoji by default, such as U+2B50. They come from the computer.
- The arrows U+2191 and U+2193. Geist has these two, so they look a bit different from the others.
- Box drawing characters (U+2500 to U+259F). Geist Mono has them.

## Adding a symbol

1. Find the source font that has it, and add its code to that file's `unicode-range` in
   `symbols.css`.
2. Build the file again with every code of that `unicode-range` (fontTools 4.69 and brotli):

   ```sh
   pyftsubset MPLUS1p-Regular.ttf --unicodes="U+2021, U+2023, ..." \
     --flavor=woff2 --layout-features= --no-hinting --no-notdef-outline --no-bidi-closure \
     --drop-tables+=MATH --name-IDs=0,1,2,3,4,5,6,13,14 --output-file=m-plus-1p.woff2
   ```

   Noto Sans Symbols is a variable font, so make a regular one out of it first:

   ```sh
   fonttools varLib.instancer "NotoSansSymbols[wght].ttf" wght=400 -o NotoSansSymbols-Regular.ttf
   ```

3. Update what describes the files: the number of symbols at the top of this page, and the date in
   `VENDORED` in `packages/frontend/build/licenses.mjs`. For a newer source font, also the table
   above and the one in `THIRD-PARTY-NOTICES.md`. A fifth font needs its copyright line in
   `LICENSE.txt` and in the notices, too.
