# Credential Vault

## Overview

Provider API keys are never kept in plain config files or environment variables. They live in the **credential vault** — an encrypted store that must be unlocked before any translation or AI review can use a credential. You unlock once per browser session; credentials are decrypted in memory only.

<!-- local-only -->
## Password vault (self-hosted)

On a self-hosted install the vault is an encrypted local file. The first unlock creates it: the password you choose becomes the vault password, and every credential you save re-encrypts the file. The password must be at least 12 characters and include an uppercase letter, a lowercase letter, a number and a special character. The password itself is never stored — without it, the file cannot be decrypted. Unlock from **Global Config**, or from any *Vault is locked* card.
<!-- /local-only -->

## Device-bound vault (cloud)

On the cloud version the vault is stored **encrypted on the server**, and decrypting it requires two factors:

- Your **password** — never stored anywhere, on the server or the device.
- A **second key** — generated in your browser when you set up the vault there, and kept only in that browser.

When you unlock, both factors travel over the encrypted connection and are combined server-side to derive the decryption key **in memory, for your session only**. Neither factor nor the derived key is ever written to server storage — what's stored is only the encrypted vault itself. So stored server data alone can't reveal your credentials, and a leaked password alone isn't enough either: unlocking also requires the browser that has the second key.

If NARN shows a **Go to the vault page** button instead of a password prompt, you're on the device-bound vault. On the vault page you set up and unlock the vault, add, change and remove keys, and change the vault password.

## Simple and Advanced

There are two views of your keys. The vault opens in the mode that you use in NARN. You can switch between **Simple** and **Advanced** in the vault at any time.

- **Simple** shows one key per provider. For Gemini and Groq you can also add a free-tier key that only [NARN Freeway](guide:usage-freeway) uses. This is enough for most people.
- **Advanced** shows all keys of every provider, with their names and marks, and which instances use them. You need it if you want several keys for one provider, for example one per account.

<!-- local-only -->

GitHub Copilot and Generic AI are only shown in **Advanced**.

<!-- /local-only -->

Add, change or remove as many keys as you want. Then enter your **vault password** and click **Save**. Nothing is saved before that.

## Which key an instance uses

**Default** is the key that all instances of a provider use, unless you choose another key for them. It is called **Default** until you give it another name. If you have only one key for a provider, you don't have to choose anything.

You choose the key of an instance in **Global Config**, in the field **Key**. You find it in the form that opens when you click **Add instance**, and later in the settings of the instance. If the key isn't in your vault yet, choose **Add a new key**. The vault has to be unlocked for this.

If you remove a key that an instance uses, this instance has no key until you add its key again or choose another one. It never changes to **Default** by itself.

Instances from earlier versions keep the key they had. If an instance had a key of its own, choose this key once in the field **Key**, even if it is already selected. From then on the instance uses only this key. Without this, it can use **Default** where its own key isn't saved, for example on another device. If **Default** is billed, you pay for that.

## Names and marks

You can give every key a name, for example to tell two keys of the same provider apart. Its mark says whether it is **Free tier** or **Billed**. You choose it when you add a key. If a provider has no free tier, **Billed** is already selected. You can change the name and the mark later without entering the key again. DeepL keys need no mark: the free ones end in ":fx", and NARN goes by that.

[NARN Freeway](guide:usage-freeway) leaves keys marked as **Billed** alone. OpenRouter is the exception, because Freeway only uses its free models, which cost nothing with any key. The mark only stops Freeway: if you choose the provider itself, its key is used, and if it's billed, you pay for it.

Keys from earlier versions can have no mark. Freeway may use them too, and if such a key is billed, you pay for it. So give every key a mark.

## Several devices (cloud)

On the cloud version, every browser and every device has a vault of its own, with its own password. A key is only saved on the device where you added it. On a new device you start with an empty vault and add your keys there again. Your instances and your choices for NARN Freeway are the same on all devices.

So the key of an instance can be on one device, but not on another. In the field **Key** you then see **Missing on this device** or **Not added yet**. In **Advanced**, the vault page names an instance whose own key is missing. Click **Add key** and enter the key there.

If you remove an instance's own key on one device, the instance has no key on your other devices either, unless the key is saved there. It doesn't use **Default** there any more, even if it did before.

If the key of NARN Freeway is missing, Freeway leaves the provider out on this device. The vault page tells you and shows **Add free-tier key**. On **Automatic**, Freeway also leaves the provider out if you chose a key for the default instance and it is missing on this device.

If you forgot the password of a device, or its browser lost the second key, you can start over on this device:

- All keys saved for this device are deleted, and you choose a new vault password.
- Your other devices keep their keys and their passwords.
- Your projects and your instances stay.
- Instances from earlier versions that had a key of their own may use **Default** from then on. Check their field **Key** before you translate. If **Default** is billed, you pay for that.

The **Delete all keys** button on the vault page is different: it deletes your keys for all your devices.

## Good to know

- Nobody can recover a lost vault password. You have to set up the vault again and add your keys again. On the cloud version, this is only about the device whose password you lost.
- Anything the app logs passes through redaction, so credential values never appear in logs.
