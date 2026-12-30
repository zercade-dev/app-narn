A few fixes for imports, reviews, runs and backups.

- The import also skips and reports rows whose columns were shifted by a quotation mark inside a text. Some of them used to be imported with a text in the wrong language.
- A file with too many rows now gets a clear message.
- Approving many translations at once no longer stops at a string that was deleted meanwhile.
- Retrying the failed translations of a run now does only those, also after a restart of NARN. Before, the run could start all over or never end.
- Deleting a project now stops its unfinished runs first, so they don't go on using your AI quota.
- The setting for the number of backups now names the right default, which is 20.
- Emptying the notes of a glossary term now works. Before, the old notes came back.
- Adding a glossary term while your vault is locked no longer adds it twice.
- Approving a translation whose new text could not be saved no longer approves the old one.
- Clearing a review mark in the menu of a row no longer brings back an older text.
- After you open another project, Manual review, Source AI review and Config no longer show anything of the previous one.
- Holding down a key in Manual review or Compare no longer approves one translation after the other.
- Routing now offers the source labels of your project also when you open or reload that page directly.
- When the connection drops for a moment, the web version no longer sends you to the sign-in page.
