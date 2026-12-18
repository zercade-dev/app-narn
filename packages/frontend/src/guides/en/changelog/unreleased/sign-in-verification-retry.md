The sign-in page now copes with slow or unreliable connections to Cloudflare Turnstile, its anti-bot check, instead of asking you to reload.

- If the Turnstile checkbox fails to load, which happens on some networks (for example in mainland China), the page tries again by itself after 2, 5, 10 and 20 seconds.
- A connection that stalls is dropped after 20 seconds and fetched afresh, instead of the page waiting on it forever.
- When those attempts run out, a Retry verification button loads the check again without reloading the page, so a sign-in you already started (an email link you just opened, say) is kept.
- You can type your email while the check is still loading; the page asks you to tick the checkbox only once it is actually on screen.
