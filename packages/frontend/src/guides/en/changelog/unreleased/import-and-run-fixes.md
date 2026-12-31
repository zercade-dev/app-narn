Fixed several problems with imports, runs, reviews and backups.

- The import now also skips and reports rows whose columns were shifted by a quotation mark inside a text (previously some of their texts were imported in the wrong language).
- Retrying the failed translations of a run now does only those, also after a restart of NARN. Before, the run could start all over or never end.
- If a provider refuses a text because of its content, the run now usually goes on with the other texts. Before, NARN could take that for a rejected key and stop.
- Deleting a project now stops its unfinished runs first, so they don't go on using your AI quota.
- Approving many translations at once no longer stops at an entry that was deleted in the meantime.
- Approving a translation whose new text could not be saved no longer approves the old one.
- Holding down a key in Manual review or Compare no longer approves one translation after the other.
- Clearing a review mark in the menu of a row no longer brings back an older text.
- After you open another project, Manual review, Source AI review and Config no longer show anything of the previous one.
- Emptying the notes of a glossary term works now (previously the old notes came back).
- Adding a glossary term while your vault is locked no longer adds it twice.
- Routing now offers the source labels of your project also after you reload the page.
- The setting for the number of backups now names the right default, which is 20 (previously 10).
- When the connection drops for a moment, the web version no longer sends you to the sign-in page.
- Reloading the Sharing tab in the web version no longer opens Config.
