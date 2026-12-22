# Browser extension

The extension lists the prompts in your desktop library, inserts them into web pages and saves new ones. To add it to a browser, see [Install](install.md#browser-extension).

## Connect to the app

- Each time it starts, PromptPro registers the helper that its browser extension uses to reach your library, for Chrome, Chromium, Brave, Edge and Firefox. No setup script is needed (W-91; for Firefox, W-122).
- The Chrome extension lists the prompts in your PromptPro library and saves new ones into it, with no setup (W-90). On macOS this is also checked in Google Chrome itself: the picker and a side panel card insert your app's prompts into a page, and Save Selection saves into the app (W-117).
- Prompts the extension saves through that helper appear in the app when you switch back to its window (W-92).
- Deleting a prompt in the extension deletes it from your library (W-93); the app can [restore it](prompts.md#restore-a-deleted-prompt) for 30 days. The side panel asks first, and **Cancel** or **Esc** keeps the prompt (W-102). If the extension cannot reach your library, it says so and keeps the change; see [Without the desktop app](#without-the-desktop-app).
- Marking a prompt as a favourite in the extension puts it under **Favorites** in the app (W-94).
- Before the extension inserts a prompt, it fills the prompt's variables and any prompt it includes from your library (W-95).
- The extension's **Insert** types the prompt into the text box you last clicked on the page, even after you click elsewhere on the page (W-96).

## Side panel

- Click the PromptPro button in the browser's toolbar to open the side panel, or press **Cmd+Shift+P** (macOS) or **Alt+Shift+P** (Linux).
- In the extension's side panel, **New** adds a prompt to your library (in a narrow panel it shows only its **+**), and each card's star, pencil and bin mark it as a favourite, edit it and delete it (after asking). The search box and the category pills narrow the list (W-102).
- A card's **Insert** types the prompt into the page's text box and **Copy** puts it on the clipboard. A prompt with variables asks for them first; Enter in a field does what the form's main button does (W-103).
- The side panel's **Stream** view starts empty and keeps only clips you grab from the clipboard; text that looks like a secret, such as an access token, is not grabbed. Select clips to merge them with new lines or commas, into a JSON array, or to clean their whitespace; each clip can be copied, inserted or deleted, **Pop** inserts the newest one and removes it, and **Purge** empties the stream (W-104).
- The side panel's command bar finds a prompt as you type and runs it with Enter (W-105).

## In-page picker

- Click in a text box and press **Cmd+Shift+K** (macOS) or **Alt+Shift+K** (Linux) to open the picker, or right-click the text box and choose **PromptPro: Insert Prompt...**. It opens on these sites: chatgpt.com, chat.openai.com, claude.ai, gemini.google.com, aistudio.google.com, perplexity.ai, copilot.microsoft.com, poe.com, chat.deepseek.com, chat.mistral.ai, grok.com, x.com, github.com, huggingface.co, and pages on your own computer (localhost).
- In the in-page picker, type to search and press Enter to insert the highlighted prompt (W-106).
- The extension's in-page prompt picker opens in its own extension frame. The web page cannot read the prompts it lists, the variables you fill in or your clipboard text; the page receives only the text you insert (W-101).

## Save Selection and blocked sites

- Select text on a web page, right-click it and choose **PromptPro: Save Selection as Prompt** to save it into your library under the category Saved (W-97). An open side panel shows it straight away, and shows prompts you add in the desktop app when you come back to it (W-120).
- Save Selection saves nothing on password manager, bank and sign-in sites, and the page says so (W-109). The built-in list: 1Password, Bitwarden, Dashlane, LastPass, Keeper, NordPass, RoboForm, Chase, Bank of America, Wells Fargo, Citi, PayPal, login.gov, accounts.google.com, Microsoft sign-in (microsoftonline.com), Okta and Auth0, with their subdomains. To add your own, choose the shield button at the top of the side panel, type a site such as `mybank.example` or paste an address on it, and choose **Add**; its subdomains are blocked too. Choose **Remove** to take a site off (W-110). Clips you grab or copy from the side panel are not checked against these lists: the extension does not record which site copied text came from. Its page script loads by itself only on the sites listed under [In-page picker](#in-page-picker); on another page it loads when you use the extension there.

## Without the desktop app

- The extension also works without the desktop app. The side panel then shows **Browser Local** and keeps your prompts and clips in the browser's own storage: you can add, edit, favourite, delete and insert prompts, and grab clips, and they are still there after the browser restarts. Grab reads the clipboard itself, which is why Chrome lists "Read data you copy and paste" when you add the extension, and it still leaves out text that looks like a secret (W-108).
- Prompts you save, edit, favourite or delete while the extension cannot reach the app are kept, and the extension makes the same changes in your library, in order, the next time it lists your prompts and can reach it (W-124). If you edited the same prompt in the app in the meantime, the browser's edit replaces it.

## Firefox

- The extension also runs in Firefox 128 or later, where the side panel is Firefox's sidebar: the picker inserts your app's prompts into a page, and Save Selection saves into the app (W-122). It is not on addons.mozilla.org yet, so load it from `about:debugging` › **This Firefox** › **Load Temporary Add-on…** and pick `chrome-extension/manifest.json`. Firefox removes a temporary add-on when it quits.

---

[← Command Deck and command palette](command-deck.md) · [Manual home](README.md) · [Command line →](command-line.md)
