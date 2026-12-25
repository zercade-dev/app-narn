# AI Review

## Overview

Beyond the automatic LQA checks, the app can use an AI model to review your content. There are two AI review tabs plus a manual review queue. All AI review needs the credential vault unlocked and an AI provider that can review (DeepL can't). In **Simple mode** it is switched on when you set up the provider, in **Advanced mode** in **Global Config**.

## Translation AI review

The **Translation AI review** tab has an AI judge score completed translations for **accuracy, fluency, terminology, and tone**.

* Click **Review last run** to judge the latest completed translation run (or start a review from a specific run in the **Activity** tab).
* Step through the flagged results; each verdict shows the source, the translation, a **score**, and often a **suggestion**.
* **Apply** a suggestion to replace the translation, or **Apply all suggestions** to apply them in one pass. A warning appears if a suggestion would drop tags, placeholders, or line breaks.

## Check warnings with AI

A correct translation can still get a warning, for example when it writes a number as a word. With **Check with AI** below the warnings of a translation, an AI tells you whether they are right.

* **Only this text** checks one text. **Whole translation** reviews every translation and also checks all their warnings.
* Select the module, and the model if you use your own AI provider. Then click **Check**. Nothing is sent before that. It uses your own AI provider or NARN Freeway and counts against its limits, like any AI review.
* The answer is in the **Translation AI review** tab: **False alarm** or **Correct warning**, with the reason. If the AI finds a mistake, it suggests a correction. Even without a mistake it can offer a version that has no warning.
* The AI only gives its opinion. It never ignores a warning and never changes a text by itself. That is up to you, with **Ignore** or **Apply suggestion**.
* An answer only counts for the text the AI saw. If you change the text, you can still read the old answer.

Only the project's owner sees the button, and not on phones. It isn't there for errors that block a translation or for Pseudo Test. If the text has unsaved changes, save it first.

## Source AI review

The **Source AI review** tab checks the **source text itself** — it is report-only and never changes translations.

1. Choose the checks to run: **typo**, **grammar**, **terminology**, **clarity**, and **unsafe** content.
2. Pick the **module** and **model**, and optionally the **reply language** for the findings.
3. Click **Start review**. It runs in the background — watch progress in the **Activity** tab.
4. Review each finding and **Approve** or **Ignore** it; a suggested source rewrite can be copied.

## Manual review

The **Manual review** tab is a human review queue. Translations marked **Needs review** (or **Flagged**) appear here, where you can **Approve**, **Edit**, **Flag**, **Re-translate**, or request a **back-translation** to the source as a reference. Keyboard shortcuts speed it up: `↑`/`↓` to move, `a` to approve, `e` to edit. Three views switch the queue: **Needs review**, **From orphans** (translations that came from the Orphans tab; they are listed under **Needs review** too) and **Flagged**.
