// Finds characters a reader cannot see but a model still reads: zero-width and bidi controls,
// Unicode tag characters and the variation-selector supplement. Emoji that need some of them
// (a ZWJ between emoji, a subdivision flag's tag run) are left alone.
// Loaded by the picker frame and the side panel; also runs under Node for tests.
(function (root) {
  const HIDDEN = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu;
  const PICTO = /\p{Extended_Pictographic}/u;
  const BLACK_FLAG = 0x1F3F4;

  function find(text) {
    const s = String(text || '');
    const found = [];
    let flagTags = false; // inside the tag run that spells a subdivision flag
    for (const m of s.matchAll(HIDDEN)) {
      const cp = m[0].codePointAt(0);
      const before = [...s.slice(0, m.index)].pop() || '';
      const after = [...s.slice(m.index + m[0].length)][0] || '';
      if (cp === 0x200D && PICTO.test(before) && PICTO.test(after)) continue;
      if (cp >= 0xE0020 && cp <= 0xE007F) {
        if (before.codePointAt(0) === BLACK_FLAG) flagTags = true;
        if (flagTags) {
          if (cp === 0xE007F) flagTags = false;
          continue;
        }
      } else {
        flagTags = false;
      }
      found.push({ index: m.index, length: m[0].length, code: 'U+' + cp.toString(16).toUpperCase().padStart(4, '0') });
    }
    return found;
  }

  function rewrite(text, each) {
    const s = String(text || '');
    let out = '';
    let at = 0;
    for (const f of find(s)) {
      out += s.slice(at, f.index) + each(f);
      at = f.index + f.length;
    }
    return out + s.slice(at);
  }

  const strip = text => rewrite(text, () => '');
  const mark = text => rewrite(text, f => `⟦${f.code}⟧`);

  // Sites where the person chose to strip hidden characters without being asked.
  const STRIP_KEY = 'alwaysStripHidden';
  const defaultStore = () => (typeof chrome === 'object' && chrome.storage && chrome.storage.local) || null;

  async function stripSites(store = defaultStore()) {
    if (!store) return [];
    try {
      const list = (await store.get(STRIP_KEY))[STRIP_KEY];
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  async function setStripSite(site, on, store = defaultStore()) {
    if (!store || !site) return [];
    const list = (await stripSites(store)).filter(s => s !== site);
    if (on) list.push(site);
    list.sort();
    await store.set({ [STRIP_KEY]: list });
    return list;
  }

  // Decides what to insert. `ask(count, marked, site)` shows the person the marked text and resolves to
  // 'strip', 'strip-always' (strip, and never ask again on `site`), 'asis' or 'cancel'.
  // On a site set to always strip, nothing is asked. Returns the text to insert, or null when they cancel.
  async function confirmInsert(text, ask, site = '', store = defaultStore()) {
    const count = find(text).length;
    if (!count) return text;
    if (site && (await stripSites(store)).includes(site)) return strip(text);
    const choice = await ask(count, mark(text), site);
    if (choice === 'strip-always') {
      await setStripSite(site, true, store);
      return strip(text);
    }
    if (choice === 'strip') return strip(text);
    if (choice === 'asis') return text;
    return null;
  }

  // The dialog the picker and side panel show: the marked text and three choices.
  function askInPage(doc) {
    return (count, marked, site) => new Promise(resolve => {
      const box = doc.createElement('div');
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-label', 'Hidden characters found');
      box.className = 'promptpro-hidden-dialog';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;'
        + 'background:rgba(15,23,42,.55);font:13px/1.45 system-ui,sans-serif';
      const card = doc.createElement('div');
      card.style.cssText = 'background:#fff;color:#0f172a;border-radius:10px;padding:16px;max-width:520px;width:calc(100% - 32px);'
        + 'box-shadow:0 10px 30px rgba(0,0,0,.3)';
      const title = doc.createElement('strong');
      title.textContent = `${count} hidden character${count === 1 ? '' : 's'} in this text`;
      const note = doc.createElement('p');
      note.textContent = 'You cannot see them, but a model reads them. They are shown as ⟦U+…⟧ below.';
      note.style.margin = '6px 0 10px';
      const pre = doc.createElement('pre');
      pre.textContent = marked;
      pre.style.cssText = 'max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-word;background:#f1f5f9;'
        + 'padding:8px;border-radius:6px;margin:0 0 12px';
      const row = doc.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap';
      // Offered only when there is a site to remember.
      const always = doc.createElement('label');
      always.style.cssText = 'display:flex;align-items:center;gap:6px;margin:0 0 12px';
      const alwaysBox = doc.createElement('input');
      alwaysBox.type = 'checkbox';
      alwaysBox.setAttribute('aria-label', `Always strip them on ${site}`);
      always.append(alwaysBox, doc.createTextNode(`Always strip them on ${site} without asking`));
      const done = choice => {
        doc.removeEventListener('keydown', onKey, true);
        box.remove();
        resolve(choice === 'strip' && site && alwaysBox.checked ? 'strip-always' : choice);
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('cancel'); } };
      for (const [label, choice] of [['Cancel', 'cancel'], ['Insert as is', 'asis'], ['Strip and insert', 'strip']]) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.dataset.choice = choice;
        b.style.cssText = 'padding:6px 12px;border-radius:6px;border:1px solid #cbd5e1;cursor:pointer;'
          + (choice === 'strip' ? 'background:#4f46e5;color:#fff;border-color:#4f46e5' : 'background:#fff;color:#0f172a');
        b.addEventListener('click', () => done(choice));
        row.appendChild(b);
      }
      card.append(title, note, pre, ...(site ? [always] : []), row);
      box.appendChild(card);
      doc.addEventListener('keydown', onKey, true);
      doc.body.appendChild(box);
      row.lastChild.focus();
    });
  }

  const api = { find, strip, mark, confirmInsert, askInPage, stripSites, setStripSite };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PromptProHidden = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
