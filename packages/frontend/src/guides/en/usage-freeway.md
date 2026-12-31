# NARN Freeway

## Overview

**NARN Freeway** is a shared pool of free-tier AI models that the app routes work to automatically — no credit card required. You still bring your own provider keys; what Freeway adds is the bookkeeping. It tracks how much free quota each provider has left, picks a model for each batch, and moves on to another one when a model is rate-limited or spent for the day.

Point routing at Freeway and you never choose a model again: there is no model or reasoning-effort setting for Freeway work, because the choice is made per batch, per language, from whatever the pool can serve right now.

## Turning it on

A brand-new project with no routing rules yet offers a **Let NARN Freeway handle everything** button on the [Routing](guide:usage-routing) tab — one click creates a catch-all rule pointing at the pool. Even without that click, a project with no rules at all is translated through Freeway until you choose a provider.

Otherwise, pick **NARN Freeway** like any other provider: in the Routing tab's simple selector to send the whole project to it, or as the module on a single rule in **Advanced** to use it for some languages and a paid provider for others.

Two things have to be in place first: at least one free provider needs a key in the [credential vault](guide:usage-vault) that Freeway may use, and the vault has to be unlocked — while it is locked, every Freeway provider shows as having no key.

## Which providers it uses

Freeway draws on the free tiers of providers you have already configured as modules. Today it knows how to use:

* **Gemini** — the largest free allowance, and the source of most of the pool's strongest models.
* **Groq** — fast, with a generous daily request count.
* **OpenRouter** — the free models it hosts.
* **DeepL** — its free plan's monthly character allowance, for classical machine translation.

<!-- local-only -->

* **GitHub Copilot** — if you have a Copilot subscription.

<!-- /local-only -->

A provider you haven't given a key to is simply skipped. Adding one more key widens the pool and makes it less likely a run has to wait.

## Avoiding charges

Freeway uses the free tiers of the providers, but your key decides whether you pay. A Gemini key from a Google Cloud project with billing enabled is charged, and so is a Groq key from an account on a paid plan. At DeepL only keys that end in ":fx" are free.

The safest way is a free-tier key that only Freeway uses. You can add one for Gemini and for Groq:

1. Open the [credential vault](guide:usage-vault) and choose **Simple**.
2. Under **Key for NARN Freeway**, click **Add free-tier key**.
3. Paste the key and click **Add**. Then enter your **vault password** and click **Save**.

Freeway then uses only this key for the provider. Make sure that it really is free: NARN always marks it as **Free tier** and can't check it.

* If you chose an instance for the provider in the **NARN Freeway** panel, Freeway keeps using that one. Choose **Automatic** there before you add the key. Until the new key is saved, Freeway can use your key **Default**. If that key is billed, mark it as **Billed** first, or you pay for it.
* If NARN says that Freeway doesn't use the key yet, click **Try again**. If the message is gone, choose the instance **NARN Freeway** for the provider in the **NARN Freeway** panel. If it isn't there, add the key again. Until this works, Freeway may use another key of yours, and if that one is billed but has no mark, you pay for it.
* Mark your other keys as **Free tier** or **Billed** too. Freeway leaves billed keys alone, but it may use a key without a mark. OpenRouter is the exception, because Freeway only uses its free models, which cost nothing with any key.

In **Advanced** you can also choose an instance for Freeway. Click **Add instance** at the provider in **Global Config**, choose the free-tier key in the field **Key**, and select this instance in the provider's dropdown in the **NARN Freeway** panel. Freeway then uses only this instance. If its key is missing or rejected, Freeway leaves the provider out, and the panel tells you why.

If you remove the key of NARN Freeway, the provider goes back to **Automatic** on all your devices. Freeway can then use another key of yours that isn't marked as **Billed**, usually **Default**. If that key has no mark but is billed, you pay for it, so mark your keys first. If Freeway shouldn't use the provider at all, choose **Disabled** in the panel.

## Watching the pool

The **NARN Freeway** panel on the Config screen shows the whole pool at a glance: the key of each provider, and each model's **state**, **remaining** quota, **next reset**, and three 0–100 scores — **Translation** quality, **Speed** and **Overall** — followed by its recent **pass rate**. A model that is too slow for batch work shows **Too slow** instead of a speed score, and **Not measured** means NARN has no data for it yet.

Two settings sit above the provider list. **Prioritize** chooses how the pool trades quality against speed: **Quality** favors translation quality and uses speed only to break ties, **Balanced** (the default) avoids slow models when a good faster one is available, and **Speed** favors faster models while still protecting translation quality. **Always continue with lower-quality models** controls what happens when only weaker models are left — see below.

Each provider's row shows the name of the key that Freeway uses, and whether it is **Free tier** or **Billed**. **Default** is the key of all instances that have no other key. Freeway also uses a key without a mark, so the row asks you which kind it is. **Open vault** takes you to that key.

Each provider also has a dropdown next to it that controls how Freeway uses it. If you choose an instance, Freeway uses that one and no other. **Automatic** takes the provider's default instance first, then the instances that use the key **Default**, and never another one with its own key. If you chose a key for the default instance and it is missing, Freeway leaves the provider out until you add it. If you added a key just for Freeway, the instance **NARN Freeway** is selected here. **Disabled** takes the provider out of the pool entirely — without switching off the module itself anywhere else. The dropdown only steers the pool's automatic picks and is a setting of your own account: a routing rule that names the provider directly keeps using it, and anyone else who works on your projects with their own routing follows their own Freeway settings. A translation or AI review already in progress moves off a newly disabled provider at its next batch; other runs that have already started may finish on the model they began with. Switching a disabled provider back to Automatic (or a named instance) picks up right where it left off.

In **Simple mode** there is no panel. There, the **Translation provider** card on the **Config** tab shows which providers Freeway uses, and why it can't use a key.

A model's state is one of:

* **Ready** — usable now.
* **Cooling down** — briefly rate-limited; it comes back on its own.
* **Exhausted for today** — the daily allowance is spent, and the panel shows when it resets.
* **Module disabled** — the key is stored but the module is switched off. The panel offers to enable it.
* **Disabled for Freeway** — you turned this provider off for the pool from its dropdown; everything else about the module is untouched.
* **No key** — there is no key that Freeway could use here.
* **Bad credentials** — the key was rejected. Replace it, or press **Try again**.
* **Left out** — Freeway can't use this provider's key. The provider's row says why.

## When the free quota runs out

A run that exhausts the pool doesn't fail. It moves to **Waiting for free quota**, keeps the pairs it hasn't done yet, and resumes on its own once a provider's allowance resets — you can leave it and come back.

If you would rather not wait, open the run in the [Activity](guide:usage-activity) tab and use **Resume now with…** to finish the remaining pairs with a paid provider, or **Retry free pool** to try the pool again immediately.

## When only weaker models are left

Some text needs a stronger model than whatever is still free. When the remaining models are below the quality a run needs, the run **pauses** and its card in the [Activity](guide:usage-activity) tab says so, naming the best model left and, when it can tell, roughly when better ones free up. You can keep waiting, **Cancel run**, or choose **Continue…** to finish with the lower-quality models; the choice applies to the rest of that run, and the strings it produces are marked so you can find and review them later. Turn on **Always continue with lower-quality models** in the Freeway panel to skip the pause — runs then finish without asking, and those strings are still marked.

## Quality tiers, and upgrading only what needs it

Free models are not equally good, so each one carries a **quality tier** from 1 to 4 — tier 4 being the strongest. Every translation records the tier of the model that produced it, which turns "translate it all for free" into a workable first pass:

1. Start a Freeway translation with free-tier keys selected.
2. In the **Translations** tab, filter by **Served below tier** to see what a weaker model handled.
3. Select those entries and use **Re-translate below tier** to redo just them with a better provider.

Paid re-translation is then limited to the entries that need it.

## Where else Freeway works

Freeway is not only for translation. It is available as the module for **AI review**, **source review**, and **glossary** and **category generation** too — in each case it picks the best free model for the job and hides the model and reasoning-effort settings, since there is nothing to choose. If Freeway leaves out the key it would need, the dialog tells you why. See [AI Review](guide:usage-ai-review), [Glossary](guide:usage-glossary), and [Category](guide:usage-category).
