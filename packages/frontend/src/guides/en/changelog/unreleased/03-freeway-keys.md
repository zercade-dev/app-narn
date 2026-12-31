NARN Freeway now leaves out keys that you marked as billed, and shows you which key it uses for each provider.

- Keys you saved before have no mark yet, and Freeway keeps using them. If one of them is billed, you pay for it, so mark it in the vault. The Freeway panel asks you about them too.
- OpenRouter is the exception, because Freeway only uses its free models, which cost nothing with any key.
- DeepL keys that don't end in ":fx" are billed, so Freeway leaves them out now.
- For Gemini and Groq you can add a free-tier key that only Freeway uses. It then uses no other key of that provider, unless you chose an instance for it yourself. If you remove this key, Freeway can use your other keys again, but not the billed ones.
- When you choose an instance in the Freeway panel, Freeway uses that one and no other. Before, it could move on to the key of another instance, and you may have had to pay for that one.
- "Automatic" no longer uses an instance that you added with a key of its own. If that is your only key for a provider, choose this instance once in the Freeway panel.
- "Automatic" also leaves a provider out if you chose a key for its default instance and that key is missing, for example on another device.
- If Freeway leaves a provider out, the Freeway panel tells you why. In Simple mode, the card "Translation provider" does.
- If your vault is locked, NARN asks for its password before some changes to a Gemini or Groq instance, because it can't see the marks of your keys otherwise.
- NARN now tells you when Google refuses a Gemini key because it is mistyped, expired or deleted.
- The Freeway guide now explains in 3 short steps how to avoid charges.
