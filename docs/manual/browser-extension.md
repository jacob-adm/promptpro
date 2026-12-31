# Browser extension

![The extension in the side panel, next to the desktop app](../images/extension.png)

The extension lists the prompts in your desktop library, inserts them into web pages and saves new ones. To add it to a browser, see [Install](install.md#browser-extension).

## Connect to the app

- Each time it starts, PromptPro registers the helper that its browser extension uses to reach your library, for Chrome, Chromium, Brave, Edge and Firefox. No setup script is needed (W-91; for Firefox, W-122).
- The Chrome extension lists the prompts in your PromptPro library and saves new ones into it, with no setup (W-90). On macOS this is also checked in Google Chrome itself: the picker and a side panel card insert your app's prompts into a page, and Save Selection saves into the app (W-117).
- Prompts the extension saves through that helper appear in the open app within a second or two (W-92).
- Deleting a prompt in the extension deletes it from your library (W-93); the app can [restore it](prompts.md#restore-a-deleted-prompt) for 30 days. The side panel asks first, and **Cancel** or **Esc** keeps the prompt (W-102). If the extension cannot reach your library, it says so and keeps the change; see [Without the desktop app](#without-the-desktop-app).
- Marking a prompt as a favourite in the extension puts it under **Favorites** in the app (W-94).
- Before the extension inserts a prompt, it fills the prompt's variables and any prompt it includes from your library (W-95).
- The extension's **Insert** types the prompt into the text box you last clicked on the page, even after you click elsewhere on the page (W-96).

## Side panel

- Click the PromptPro button in the browser's toolbar to open the side panel, or press **Cmd+Shift+P** (macOS) or **Alt+Shift+P** (Linux).
- In the extension's side panel, **New** adds a prompt to your library (in a narrow panel it shows only its **+**), and each card's star, pencil and bin mark it as a favourite, edit it and delete it (after asking). The search box and the category pills narrow the list (W-102).
- A card's **Insert** types the prompt into the page's text box and **Copy** puts it on the clipboard. A prompt with variables asks for them first: a choice starts on its first option, and nothing is inserted or copied while a blank with no default is empty. Enter in a field does what the form's main button does (W-103).
- The side panel's **Stream** view starts empty and keeps only clips you grab from the clipboard; text that looks like a secret, such as an access token, is not grabbed. Select clips to merge them with new lines or commas, into a JSON array, or to clean their whitespace; each clip can be copied, inserted or deleted, **Pop** inserts the newest one and removes it, and **Purge** empties the stream (W-104).
- The side panel's command bar finds a prompt as you type and runs it with Enter (W-105).
- The sun or moon button switches between light and dark. It is one setting for the app, the side panel and the developer tools tab: choose it in one of them and the others follow (W-151). Until you choose, the app follows your system, the side panel the browser and the developer tools tab the developer tools.

## In-page picker

- Click in a text box and press **Cmd+Shift+K** (macOS) or **Alt+Shift+K** (Linux) to open the picker, or right-click the text box and choose **PromptPro: Insert Prompt...**. It opens on these sites: chatgpt.com, chat.openai.com, claude.ai, gemini.google.com, aistudio.google.com, perplexity.ai, copilot.microsoft.com, poe.com, chat.deepseek.com, chat.mistral.ai, grok.com, x.com, github.com, huggingface.co, and pages on your own computer (localhost).
- In the in-page picker, type to search and press Enter to insert the highlighted prompt. It asks for blanks by the same rule as a card (W-106).
- The extension's in-page prompt picker opens in its own extension frame. The web page cannot read the prompts it lists, the variables you fill in or your clipboard text; the page receives only the text you insert (W-101). The picker works only when you open it, and inserts nothing while the page hides or covers it: then PromptPro says so, and the side panel still works. That can also happen on a page that a dark-mode tool recolors with a filter. Firefox notices a hidden picker, but not every kind of cover.

## Developer tools tab

For your own sites: the **PromptPro** tab in the browser's developer tools lists what is probably wrong on the page and writes a prompt about it (W-140; in Firefox and Google Chrome, W-141). It adds to the browser's own tools and does not replace them.

1. Open the developer tools (**Cmd+Option+I** on macOS, **Ctrl+Shift+I** on Linux) and choose **PromptPro**. In a narrow window it is behind the **»** button.
2. Choose **What's wrong here?** It reads the page as it is: requests that failed or took 2 seconds or more, buttons and fields that something covers, images that did not load or are far larger than their place, a slow first answer from the server, layout jumps (Chrome only), stored items that hold broken data, storage that is nearly full, cookies the browser refuses, and files a secure page may not load. Select an element in the browser's own tools first to have it checked and described too.
3. To include errors and scripts that keep the page from responding, choose **Reload and watch**. It asks first, because the page then sends whatever it sends when it loads. It records errors for 4 seconds after the page has loaded, and each repeated error is listed once with its count. Until it has finished, the browser's Console names PromptPro's code as the place of logged errors and warnings.
4. To show how a fault is reached, choose **Record steps**, do the steps on the page and choose **Stop recording**. The prompt then starts with the steps to reproduce: what you clicked, which fields you typed in or chose from, the pages that opened, and under each step what failed after it. It goes on across pages, for up to 10 minutes and 200 steps a page, and does not load the page again.
5. Tick what belongs in the prompt and read the text on the right. **Copy** it, **Save to PromptPro** under the category Debugging, or put it into one of your own prompts: it goes where the prompt has `{{selection}}`, or after its text. Changing a tick or the chosen prompt writes the text again, over your edits.
6. After you change the page, choose **Check again**. After a recording, it asks you to repeat your steps and compares when you choose **Stop and compare**. Otherwise it repeats the first check, asking first if that means loading the page again, and compares: **Fixed** (a good answer or measurement was read, such as 500 → 200), **Gone** (an error did not come back during the 4 seconds), **Still there**, **Not seen** (the page did not send that request, or the element is not in view, so it cannot tell) or **New**. The prompt then names what is still there.

- A listed cause is a lead, not a verdict: a site can behave differently for you than for others, for example when it takes you for a robot. Check it before you act on it.
- The tab uses fixed rules. It calls no AI and sends no request; only **Reload and watch** makes the page load again.
- A recording never holds what you typed or chose in a form field. What you click is named by its visible text, so a name or an order number on a button is in the report. A failure stands under the step it came after, which need not be its cause.
- While a recording runs, the page's last steps go through its session storage from one page to the next and are removed there. If the next page belongs to another site, they can stay in that tab's session storage until you close the tab. Steps inside embedded frames, hovering and scrolling are not recorded, and errors in the first moment after a page opens may be missing.
- Stored items and cookies are listed by name only. Header values (except the site named in Access-Control-Allow-Origin, and the file type), cookie and stored values, form values, posted values and the values in addresses are left out. Keys, passwords, mail addresses and long numbers it recognizes in messages are removed. It cannot recognize every secret, so read the text before you share it.
- Text from the page stands in a marked block that tells the model to treat it as data. That lowers the risk that a page's text steers the model; it does not remove it.
- Rows under **Less likely** are often meant that way: text that seems hard to read or cut off, links that something covers, controls that take no clicks, warnings, and "not signed in" answers. How something looks cannot be judged reliably from outside, so look at the page before you report one. An element you selected yourself is always judged in full.
- Something can lie on a control for a moment while the page settles. Where the tab finds a covered control, it looks a second time one second later and lists it only if it is still covered.
- What a page does on purpose is left out as far as the tab can tell: elements under a dialog or a cookie window, closed menus, slides that take turns, and bars that scrolling moves out of the way. A real fault that looks the same is left out too.
- Rows under **Probably not this site** come from browser extensions, blockers, ads and measurement scripts, other services that a blocker seems to stop, and requests made by another site's frame or by the page before this one.
- **Reload and watch** ends 4 seconds after the page has loaded. A request that is still waiting then is not listed; choose **What's wrong here?** later to include it.
- Frames from other sites cannot be read. Chrome also does not record errors inside embedded frames of the same site. Firefox does not say why a request got no answer, and does not report layout jumps.
- In Firefox, the tab can lose its connection after several page changes. It then asks you to close the developer tools and open them again.
- Load times are compared only after the page has been loaded again. A row ends with the browser's own tool that shows more, such as Network or Performance.
- Because of this tab, Chrome says the extension can "Read and change all your data on all websites". Chrome uses that sentence for every extension with a developer tools tab. The tab reads a page only when you use its buttons; while the developer tools are open it also notes the page's requests. Nothing leaves your computer.

## Save Selection and blocked sites

- Select text on a web page, right-click it and choose **PromptPro: Save Selection as Prompt** to save it into your library under the category Saved (W-97). An open side panel shows it straight away, and shows prompts you add in the desktop app or from a terminal when you move the pointer to the panel or click in it (W-120).
- Save Selection saves nothing on password manager, bank and sign-in sites, and the page says so (W-109). The built-in list: 1Password, Bitwarden, Dashlane, LastPass, Keeper, NordPass, RoboForm, Chase, Bank of America, Wells Fargo, Citi, PayPal, login.gov, accounts.google.com, Microsoft sign-in (microsoftonline.com), Okta and Auth0, with their subdomains. To add your own, choose the shield button at the top of the side panel, type a site such as `mybank.example` or paste an address on it, and choose **Add**; its subdomains are blocked too, and the page then says the site is on your list. Choose **Remove** to take a site off (W-110). Clips you grab or copy from the side panel are not checked against these lists: the extension does not record which site copied text came from. Its page script loads by itself only on the sites listed under [In-page picker](#in-page-picker); on another page it loads when you use the extension there.

## Without the desktop app

- The extension also works without the desktop app. The side panel then shows **Browser Local** and keeps your prompts and clips in the browser's own storage: you can add, edit, favourite, delete and insert prompts, and grab clips, and they are still there after the browser restarts. Grab reads the clipboard itself, which is why Chrome lists "Read data you copy and paste" when you add the extension, and it still leaves out text that looks like a secret (W-108).
- **Export prompts**, at the bottom of the side panel, saves every prompt kept in the browser to a JSON file, whatever the search or category shows (W-154). It is the same [export file](export-and-import.md#the-export-file) the app and the command line write, so you can import it there later. The link is there only while the panel shows **Browser Local**; with the app, use the export in its **Settings**. A starter prompt you never edited, or a prompt saved by version 1.1.19 or older, has no known edit date and is dated 1 January 2000, so an import adds it but never replaces one you already have. Clips and the names of contexts are not in the file.
- Prompts you save, edit, favourite or delete while the extension cannot reach the app are kept, and the extension makes the same changes in your library, in order, the next time it lists your prompts and can reach it (W-124). If you edited the same prompt in the app in the meantime, the browser's edit replaces it.

## Firefox

- The extension also runs in Firefox 128 or later, where the side panel is Firefox's sidebar: the picker inserts your app's prompts into a page, and Save Selection saves into the app (W-122). It is not on addons.mozilla.org yet, so load it from `about:debugging` › **This Firefox** › **Load Temporary Add-on…** and pick `chrome-extension/manifest.json`. Firefox removes a temporary add-on when it quits.
- Chrome's extensions page warns about an unrecognized manifest key, `sidebar_action`. That key is for Firefox's sidebar; Chrome ignores it.

---

[← Codes and filters](codes.md) · [Manual home](README.md) · [iPhone →](iphone.md)
