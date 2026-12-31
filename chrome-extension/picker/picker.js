// The prompt picker, shown in an extension frame over the page. The page cannot read this frame (it is
// cross-origin), so prompt texts, the variables form and clipboard text stay out of its reach. It talks to
// the page's content script only through the background script. The one window message it takes brings the token
// that shows the user opened it; until then, as in a frame the page added itself, it stays empty.
(() => {
  const shadowRoot = document; // the picker's own page; the name is kept from the in-page version
  let built = false;
  let promptsCache = [];
  let selectedIndex = 0;
  let activeCategory = 'All';
  let pageContext = { selection: '', page_url: '', page_title: '', active_domain: '' };
  let token = null;
  const page = crypto.randomUUID(); // tells this document from any other that shows the same token

  function ask(message, answer) {
    chrome.runtime.sendMessage({ ...message, token, page }, answer);
  }

  // The page around this frame can hide, fade, move or cover it to have the user choose blindly. Chrome reports all
  // of that (trackVisibility); Firefox reports only a picker out of view, and content.js looks at the frame's style.
  // Chrome's first report is always "not visible", until the outer page has been drawn too, so a choice made while the
  // picker opens waits for it to show. Once shown, or late to show, a picker that was hidden counts again only after
  // half a second in view, so the page cannot bring it back just before a click.
  const OPENING_MS = 1000;
  const STEADY_MS = 500;
  let shown = false;
  let usableFrom = 0;
  let endOpening;
  const opened = new Promise(resolve => { endOpening = resolve; });

  function watchShown(palette) {
    let opening = true;
    opened.then(() => { opening = false; });
    setTimeout(endOpening, OPENING_MS);
    new IntersectionObserver(reports => {
      for (const { isVisible = true, intersectionRatio } of reports) {
        const now = isVisible && intersectionRatio > 0.95;
        if (now && !shown && !opening) usableFrom = performance.now() + STEADY_MS;
        if (now) endOpening();
        shown = now;
      }
    }, { threshold: [0, 0.96], trackVisibility: true, delay: 100 }).observe(palette);
  }

  async function isShown() {
    await opened;
    return shown && performance.now() >= usableFrom;
  }

  let toastTimer;
  function showToast(message) {
    let toast = document.querySelector('.promptpro-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'promptpro-toast';
      toast.setAttribute('role', 'status');
      // Inside the palette: anything drawn over it from outside counts as covering it (watchShown).
      document.querySelector('.promptpro-palette').appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 6000);
  }

  function ensureShadowDOM() {
    if (built) return;
    built = true;

    const style = document.createElement('style');
    style.textContent = `
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      }

      .promptpro-modal-backdrop {
        position: fixed;
        inset: 0;
        display: none;
        align-items: center;
        justify-content: center;
        z-index: 2147483647;
      }
      /* A layer of its own: Chrome never reports what is inside a blurred element as visible (watchShown). */
      .promptpro-modal-backdrop::before {
        content: '';
        position: fixed;
        inset: 0;
        z-index: -1;
        background: rgba(10, 15, 30, 0.65);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
      }
      .promptpro-modal-backdrop.active {
        display: flex;
      }

      .promptpro-palette {
        position: relative;
        width: 620px;
        max-width: 92vw;
        max-height: 80vh;
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 16px;
        box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.05);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        animation: promptpro-fadein 0.15s ease-out;
      }

      .promptpro-main-view {
        display: flex;
        flex-direction: column;
        min-height: 0;
      }

      @keyframes promptpro-fadein {
        from { opacity: 0; transform: scale(0.97); }
        to { opacity: 1; transform: scale(1); }
      }

      .promptpro-header {
        padding: 16px 20px;
        border-bottom: 1px solid #1e293b;
        display: flex;
        align-items: center;
        gap: 12px;
        background: #1e293b80;
      }

      .promptpro-search-box {
        flex: 1;
        position: relative;
        display: flex;
        align-items: center;
      }

      .promptpro-search-input {
        width: 100%;
        background: #090d16;
        border: 1px solid #334155;
        border-radius: 10px;
        padding: 10px 14px 10px 38px;
        color: #f1f5f9;
        font-size: 15px;
        outline: none;
        transition: border-color 0.2s;
      }
      .promptpro-search-input:focus {
        border-color: #6366f1;
        box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.25);
      }

      .promptpro-search-icon {
        position: absolute;
        left: 12px;
        color: #94a3b8;
        font-size: 16px;
        pointer-events: none;
      }

      .promptpro-badge {
        font-size: 11px;
        padding: 4px 8px;
        background: #312e81;
        color: #c7d2fe;
        border-radius: 6px;
        font-weight: 600;
        letter-spacing: 0.5px;
      }

      .promptpro-categories {
        display: flex;
        gap: 6px;
        padding: 10px 20px;
        border-bottom: 1px solid #1e293b;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .promptpro-categories::-webkit-scrollbar { display: none; }

      .promptpro-cat-btn {
        background: transparent;
        border: 1px solid transparent;
        color: #94a3b8;
        font-size: 13px;
        font-weight: 500;
        padding: 5px 12px;
        border-radius: 20px;
        cursor: pointer;
        transition: all 0.15s;
        white-space: nowrap;
      }
      .promptpro-cat-btn:hover {
        background: #1e293b;
        color: #f1f5f9;
      }
      .promptpro-cat-btn.active {
        background: #4f46e5;
        color: #ffffff;
      }

      .promptpro-list {
        flex: 1;
        overflow-y: auto;
        padding: 8px 12px;
        max-height: 400px;
      }

      .promptpro-item {
        padding: 12px 14px;
        margin-bottom: 6px;
        border-radius: 10px;
        background: #131d31;
        border: 1px solid transparent;
        cursor: pointer;
        transition: all 0.12s;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .promptpro-item:hover, .promptpro-item.selected {
        background: #1e293b;
        border-color: #6366f1;
        transform: translateY(-1px);
      }

      .promptpro-item-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .promptpro-item-category {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #818cf8;
        font-weight: 700;
      }

      .promptpro-item-vars {
        display: flex;
        gap: 4px;
      }
      .promptpro-item-var {
        font-size: 10px;
        background: #0f172a;
        color: #cbd5e1;
        padding: 2px 6px;
        border-radius: 4px;
        border: 1px solid #334155;
      }

      .promptpro-item-preview {
        font-size: 13.5px;
        color: #e2e8f0;
        line-height: 1.45;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .promptpro-footer {
        padding: 10px 20px;
        background: #090d16;
        border-top: 1px solid #1e293b;
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
        color: #64748b;
      }
      .promptpro-footer kbd {
        background: #1e293b;
        color: #cbd5e1;
        padding: 2px 6px;
        border-radius: 4px;
        border: 1px solid #334155;
        font-size: 11px;
      }

      /* Variables Form Modal */
      .promptpro-vars-modal {
        display: none;
        flex-direction: column;
        padding: 20px;
        gap: 16px;
      }
      .promptpro-vars-modal.active {
        display: flex;
      }

      .promptpro-var-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .promptpro-var-field label {
        font-size: 13px;
        font-weight: 600;
        color: #93c5fd;
      }
      .promptpro-var-field input {
        background: #090d16;
        border: 1px solid #334155;
        border-radius: 8px;
        padding: 10px;
        color: #f8fafc;
        font-size: 14px;
        outline: none;
      }
      .promptpro-var-field input:focus {
        border-color: #6366f1;
      }
      .promptpro-var-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 6px;
      }
      .promptpro-pill-btn {
        background: #1e293b;
        border: 1px solid #334155;
        border-radius: 12px;
        color: #94a3b8;
        font-size: 11px;
        padding: 3px 10px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .promptpro-pill-btn:hover {
        background: rgba(99, 102, 241, 0.25);
        color: #f8fafc;
        border-color: #6366f1;
      }
      .promptpro-pill-btn.active {
        background: #4f46e5;
        color: #ffffff;
        border-color: #6366f1;
        font-weight: 600;
        box-shadow: 0 0 8px rgba(99, 102, 241, 0.4);
      }
      .promptpro-pill-clipboard {
        background: rgba(16, 185, 129, 0.12);
        border: 1px solid rgba(16, 185, 129, 0.35);
        color: #6ee7b7;
      }
      .promptpro-pill-clipboard:hover {
        background: rgba(16, 185, 129, 0.25);
        border-color: #10b981;
        color: #ecfdf5;
      }
      .promptpro-pill-selection {
        background: rgba(245, 158, 11, 0.12);
        border: 1px solid rgba(245, 158, 11, 0.35);
        color: #fcd34d;
      }
      .promptpro-pill-selection:hover {
        background: rgba(245, 158, 11, 0.25);
        border-color: #f59e0b;
        color: #fffbeb;
      }
      .promptpro-pill-recent {
        background: rgba(99, 102, 241, 0.12);
        border: 1px solid rgba(99, 102, 241, 0.3);
        color: #c7d2fe;
      }
      .promptpro-pill-recent:hover {
        background: rgba(99, 102, 241, 0.25);
        border-color: #818cf8;
        color: #eef2ff;
      }
      .promptpro-pills-label {
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #64748b;
        margin-top: 4px;
        margin-bottom: 2px;
      }
      .promptpro-domain-badge {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        color: #38bdf8;
        background: rgba(56, 189, 248, 0.12);
        border: 1px solid rgba(56, 189, 248, 0.35);
        border-radius: 10px;
        padding: 1px 6px;
        letter-spacing: 0.4px;
        margin-left: 6px;
      }

      .promptpro-actions {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 10px;
      }
      .promptpro-btn {
        padding: 9px 18px;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        border: none;
        transition: all 0.15s;
      }
      .promptpro-btn-secondary {
        background: #1e293b;
        color: #cbd5e1;
      }
      .promptpro-btn-secondary:hover {
        background: #334155;
      }
      .promptpro-btn-primary {
        background: #4f46e5;
        color: #ffffff;
      }
      .promptpro-btn-primary:hover {
        background: #4338ca;
      }

      /* Floating Toast Notification */
      .promptpro-toast {
        position: absolute;
        bottom: 16px;
        right: 16px;
        max-width: calc(100% - 32px);
        box-sizing: border-box;
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #4f46e5;
        border-radius: 10px;
        padding: 12px 20px;
        font-size: 14px;
        font-weight: 500;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.6);
        z-index: 2147483647;
        opacity: 0;
        transform: translateY(12px);
        transition: all 0.2s ease-out;
        pointer-events: none;
      }
      .promptpro-toast.visible {
        opacity: 1;
        transform: translateY(0);
      }
    `;
    document.head.appendChild(style);

    const backdrop = document.createElement('div');
    backdrop.className = 'promptpro-modal-backdrop';
    backdrop.innerHTML = `
      <div class="promptpro-palette" role="dialog" aria-modal="true" aria-label="PromptPro Prompt Palette">
        <div class="promptpro-main-view">
          <div class="promptpro-header">
            <div class="promptpro-search-box">
              <span class="promptpro-search-icon">🔍</span>
              <input type="text" class="promptpro-search-input" placeholder="Search prompts (or use ↑↓ to navigate)..." autocomplete="off" />
            </div>
            <span class="promptpro-badge">PROMPTPRO</span>
          </div>
          <div class="promptpro-categories"></div>
          <div class="promptpro-list" role="listbox"></div>
          <div class="promptpro-footer">
            <span><kbd>↑</kbd> <kbd>↓</kbd> Navigate &nbsp;•&nbsp; <kbd>↵</kbd> Insert &nbsp;•&nbsp; <kbd>Esc</kbd> Close</span>
            <span>PromptPro</span>
          </div>
        </div>
        <div class="promptpro-vars-modal">
          <h3 style="font-size: 16px; font-weight: 600; color: #f1f5f9;">Fill Template Variables</h3>
          <div class="promptpro-vars-form"></div>
          <div class="promptpro-actions">
            <button class="promptpro-btn promptpro-btn-secondary" id="promptpro-btn-cancel-vars">Back</button>
            <button class="promptpro-btn promptpro-btn-primary" id="promptpro-btn-inject-vars">Inject Prompt</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    // Event listeners
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) hidePicker();
    });

    const searchInput = shadowRoot.querySelector('.promptpro-search-input');
    searchInput.addEventListener('input', () => {
      selectedIndex = 0;
      renderPromptList();
    });

    searchInput.addEventListener('keydown', (e) => {
      const items = shadowRoot.querySelectorAll('.promptpro-item');
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length > 0) {
          selectedIndex = (selectedIndex + 1) % items.length;
          updateSelection(items);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length > 0) {
          selectedIndex = (selectedIndex - 1 + items.length) % items.length;
          updateSelection(items);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const selected = getFilteredPrompts()[selectedIndex];
        if (selected) selectPrompt(selected);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hidePicker();
      }
    });

    shadowRoot.querySelector('#promptpro-btn-cancel-vars').addEventListener('click', () => {
      showMainView();
    });

    shadowRoot.querySelector('#promptpro-btn-inject-vars').addEventListener('click', () => {
      submitVarsForm();
    });
  }

  function updateSelection(items) {
    items.forEach((item, idx) => {
      if (idx === selectedIndex) {
        item.classList.add('selected');
        item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else {
        item.classList.remove('selected');
      }
    });
  }

  function parseVariableSpec(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return null;

    let basePart = trimmed;
    let filterPart = null;
    const pipeIdx = trimmed.indexOf(' | ');
    if (pipeIdx !== -1) {
      basePart = trimmed.substring(0, pipeIdx).trim();
      filterPart = trimmed.substring(pipeIdx + 3).trim() || null;
    }

    // 0. ArsClip [PROMPT="name" ...] or [PROMPTOPTIONS="name" OPTIONS="a|b"] syntax
    const upper = basePart.toUpperCase();
    if (upper.startsWith('PROMPT=') || upper.startsWith('PROMPTOPTIONS=')) {
      const isOpts = upper.startsWith('PROMPTOPTIONS=');
      const afterPrefix = isOpts ? basePart.substring(14) : basePart.substring(7);
      let name = '';
      let rest = afterPrefix.trim();
      if (rest.startsWith('"')) {
        const endQuote = rest.indexOf('"', 1);
        if (endQuote !== -1) {
          name = rest.substring(1, endQuote);
          rest = rest.substring(endQuote + 1).trim();
        }
      }
      if (!name) {
        const spaceIdx = rest.indexOf(' ');
        if (spaceIdx !== -1) {
          name = rest.substring(0, spaceIdx).trim();
          rest = rest.substring(spaceIdx + 1).trim();
        } else {
          name = rest.trim();
          rest = '';
        }
      }

      let options = [];
      const restUpper = rest.toUpperCase();
      const optIdx = restUpper.indexOf('OPTIONS=');
      if (optIdx !== -1) {
        let afterOpt = rest.substring(optIdx + 8).trim();
        let optStr = afterOpt;
        if (afterOpt.startsWith('"')) {
          const endQ = afterOpt.indexOf('"', 1);
          if (endQ !== -1) {
            optStr = afterOpt.substring(1, endQ);
          } else {
            optStr = afterOpt.replace(/^"/, '').replace(/"$/, '');
          }
        }
        options = optStr.split('|').map(s => s.trim()).filter(Boolean);
      }

      const defVal = options.length > 0 ? options[0] : null;
      return {
        raw,
        name,
        defaultValue: defVal,
        options,
        isInclude: false,
        filter: filterPart
      };
    }

    if (basePart.startsWith('include:')) {
      return {
        raw,
        name: basePart.substring(8).trim(),
        defaultValue: null,
        options: [],
        isInclude: true,
        filter: filterPart
      };
    }

    const colonIdx = basePart.indexOf(':');
    if (colonIdx !== -1) {
      const name = basePart.substring(0, colonIdx).trim();
      const optsRaw = basePart.substring(colonIdx + 1).trim();
      let opts = optsRaw;
      let defVal = null;
      const eqIdx = optsRaw.indexOf('=');
      if (eqIdx !== -1) {
        opts = optsRaw.substring(0, eqIdx).trim();
        defVal = optsRaw.substring(eqIdx + 1).trim() || null;
      }
      const options = opts.split('|').map(s => s.trim()).filter(Boolean);
      return {
        raw,
        name,
        defaultValue: defVal,
        options,
        isInclude: false,
        filter: filterPart
      };
    }

    const eqIdx = basePart.indexOf('=');
    if (eqIdx !== -1) {
      const name = basePart.substring(0, eqIdx).trim();
      const defVal = basePart.substring(eqIdx + 1).trim() || null;
      return {
        raw,
        name,
        defaultValue: defVal,
        options: [],
        isInclude: false,
        filter: filterPart
      };
    }

    return {
      raw,
      name: basePart,
      defaultValue: null,
      options: [],
      isInclude: false,
      filter: filterPart
    };
  }

  function extractVariableSpecs(text) {
    if (!text) return [];
    const specs = [];
    const seen = new Set();
    const isSys = (n) => ['clipboard', 'selection', 'date', 'time', 'datetime', 'uuid'].includes((n || '').toLowerCase());

    const regex1 = /{{([^}]+)}}/g;
    let match;
    while ((match = regex1.exec(text)) !== null) {
      const spec = parseVariableSpec(match[1]);
      if (spec && !seen.has(spec.name) && !isSys(spec.name)) {
        seen.add(spec.name);
        specs.push(spec);
      }
    }
    const regex2 = /\[PROMPT:([^\]]+)\]/gi;
    while ((match = regex2.exec(text)) !== null) {
      const spec = parseVariableSpec(match[1]);
      if (spec && !seen.has(spec.name) && !isSys(spec.name)) {
        seen.add(spec.name);
        specs.push(spec);
      }
    }
    const regex3 = /\[(PROMPT(?:OPTIONS)?=[^\]]+)\]/gi;
    while ((match = regex3.exec(text)) !== null) {
      const spec = parseVariableSpec(match[1]);
      if (spec && !seen.has(spec.name) && !isSys(spec.name)) {
        seen.add(spec.name);
        specs.push(spec);
      }
    }
    return specs;
  }

  function matchesCurrentDomain(prompt) {
    const hostname = (pageContext.active_domain || '').toLowerCase();
    if (!hostname) return false;
    const cat = (prompt.category || '').toLowerCase();
    const txt = (prompt.text || '').toLowerCase();
    const cid = (prompt.context_id || '').toLowerCase();
    const parts = hostname.split('.').filter(p => p.length > 2 && !['com', 'org', 'net', 'io', 'ai', 'www', 'app', 'dev'].includes(p));

    for (const part of parts) {
      if (cat.includes(part) || cid.includes(part) || txt.includes(part)) {
        return true;
      }
    }
    return hostname.includes(cat) && cat.length > 2;
  }

  function getFilteredPrompts() {
    const searchInput = shadowRoot?.querySelector('.promptpro-search-input');
    const query = searchInput ? searchInput.value.toLowerCase().trim() : '';

    const filtered = promptsCache.filter(p => {
      const matchesCategory = activeCategory === 'All' || p.category === activeCategory;
      const matchesQuery = !query || p.text.toLowerCase().includes(query) || p.category.toLowerCase().includes(query);
      return matchesCategory && matchesQuery;
    });

    // Auto-float current site prompts to top (ArsClip EXEPasteList behavior)
    filtered.sort((a, b) => {
      const aMatch = matchesCurrentDomain(a) ? 1 : 0;
      const bMatch = matchesCurrentDomain(b) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
      return 0;
    });

    return filtered;
  }

  function renderCategories() {
    const catContainer = shadowRoot.querySelector('.promptpro-categories');
    catContainer.innerHTML = '';

    const categories = ['All', ...new Set(promptsCache.map(p => p.category || 'General'))];
    categories.forEach(cat => {
      const btn = document.createElement('button');
      btn.className = `promptpro-cat-btn ${cat === activeCategory ? 'active' : ''}`;
      btn.textContent = cat;
      btn.addEventListener('click', () => {
        activeCategory = cat;
        renderCategories();
        selectedIndex = 0;
        renderPromptList();
      });
      catContainer.appendChild(btn);
    });
  }

  function renderPromptList() {
    const listEl = shadowRoot.querySelector('.promptpro-list');
    listEl.innerHTML = '';

    const filtered = getFilteredPrompts();
    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="padding: 30px; text-align: center; color: #64748b; font-size: 14px;">No prompts found matching your query.</div>`;
      return;
    }

    filtered.forEach((p, idx) => {
      const item = document.createElement('div');
      item.className = `promptpro-item ${idx === selectedIndex ? 'selected' : ''}`;
      item.setAttribute('role', 'option');

      const vars = p.variables || [];
      const varsHtml = vars.map(v => `<span class="promptpro-item-var">{{${escapeHtml(v)}}}</span>`).join('');
      const isSiteMatch = matchesCurrentDomain(p);
      const siteBadgeHtml = isSiteMatch ? `<span class="promptpro-domain-badge">★ Active Site</span>` : '';

      item.innerHTML = `
        <div class="promptpro-item-top">
          <div style="display: flex; align-items: center;">
            <span class="promptpro-item-category">${escapeHtml(p.category || 'General')}</span>
            ${siteBadgeHtml}
          </div>
          <div class="promptpro-item-vars">${varsHtml}</div>
        </div>
        <div class="promptpro-item-preview">${escapeHtml(p.text)}</div>
      `;

      item.addEventListener('click', () => {
        selectPrompt(p);
      });

      listEl.appendChild(item);
    });
  }

  function truncateSnippet(str, max = 24) {
    if (!str) return '';
    const clean = str.replace(/[\s\r\n]+/g, ' ').trim();
    return clean.length > max ? clean.substring(0, max) + '…' : clean;
  }

  function selectPrompt(prompt) {
    const textSpecs = extractVariableSpecs(prompt.text);
    const combined = (prompt.variables || []).concat(textSpecs.map(s => s.name));
    const vars = Array.from(new Set(combined)).filter(v => !['date', 'time', 'datetime', 'clipboard', 'selection', 'uuid'].includes(v.toLowerCase()));

    if (vars.length > 0) {
      showVarsForm(prompt, vars);
    } else {
      resolveAndInject(prompt.text, {});
    }
  }

  let activePromptForVars = null;
  function showVarsForm(prompt, vars) {
    activePromptForVars = prompt;
    const mainView = shadowRoot.querySelector('.promptpro-main-view');
    const varsModal = shadowRoot.querySelector('.promptpro-vars-modal');
    const varsForm = shadowRoot.querySelector('.promptpro-vars-form');

    mainView.style.display = 'none';
    varsModal.classList.add('active');
    varsForm.innerHTML = '';

    const currentSelection = pageContext.selection || '';
    const specsMap = new Map();
    if (prompt.variable_specs && Array.isArray(prompt.variable_specs)) {
      prompt.variable_specs.forEach(s => specsMap.set(s.name, s));
    }
    extractVariableSpecs(prompt.text).forEach(s => {
      if (!specsMap.has(s.name)) specsMap.set(s.name, s);
    });

    const fieldEntries = [];

    vars.forEach(v => {
      const spec = specsMap.get(v);
      const field = document.createElement('div');
      field.className = 'promptpro-var-field';

      const label = document.createElement('label');
      label.textContent = `${v}:`;
      field.appendChild(label);

      const input = document.createElement('input');
      input.type = 'text';
      input.setAttribute('data-var', v);
      input.placeholder = `Value for ${v}...`;

      input.value = v.toLowerCase() === 'selection' && currentSelection ? currentSelection : PromptProBlanks.startValue(spec);
      PromptProBlanks.setUp(input, spec);

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitVarsForm();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          showMainView();
        }
      });

      field.appendChild(input);

      if (spec && spec.options && spec.options.length > 0) {
        const pills = document.createElement('div');
        pills.className = 'promptpro-var-pills';
        spec.options.forEach(opt => {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = 'promptpro-pill-btn' + (input.value === opt ? ' active' : '');
          pill.textContent = opt;
          pill.onclick = (e) => {
            e.preventDefault();
            input.value = opt;
            pills.querySelectorAll('.promptpro-pill-btn').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            input.focus();
          };
          pills.appendChild(pill);
        });
        input.addEventListener('input', () => {
          pills.querySelectorAll('.promptpro-pill-btn').forEach(p => {
            p.classList.toggle('active', p.textContent === input.value);
          });
        });
        field.appendChild(pills);
      }

      varsForm.appendChild(field);
      fieldEntries.push({ field, input, spec });
    });

    // ArsClip Clipboard & Selection Auto-Suggest
    ask({ action: 'GET_CLIPBOARD' }, (resp) => {
      const clipboardText = (resp && resp.clipboard) ? resp.clipboard.trim() : '';
      const recentClips = (resp && Array.isArray(resp.recentClips)) ? resp.recentClips : [];

      fieldEntries.forEach(({ field, input }) => {
        const hasClipboard = Boolean(clipboardText);
        const hasSelection = Boolean(currentSelection);
        const validRecents = recentClips.filter(c => c && c !== clipboardText && c !== currentSelection).slice(0, 4);

        if (!hasClipboard && !hasSelection && validRecents.length === 0) return;

        const suggestRow = document.createElement('div');
        suggestRow.className = 'promptpro-var-pills';

        if (hasClipboard) {
          const clipPill = document.createElement('button');
          clipPill.type = 'button';
          clipPill.className = 'promptpro-pill-btn promptpro-pill-clipboard';
          clipPill.title = `Paste clipboard text: "${clipboardText}"`;
          clipPill.textContent = `📋 ${truncateSnippet(clipboardText, 22)}`;
          clipPill.onclick = (e) => {
            e.preventDefault();
            input.value = clipboardText;
            input.focus();
          };
          suggestRow.appendChild(clipPill);
        }

        if (hasSelection) {
          const selPill = document.createElement('button');
          selPill.type = 'button';
          selPill.className = 'promptpro-pill-btn promptpro-pill-selection';
          selPill.title = `Paste current page selection: "${currentSelection}"`;
          selPill.textContent = `✂️ ${truncateSnippet(currentSelection, 22)}`;
          selPill.onclick = (e) => {
            e.preventDefault();
            input.value = currentSelection;
            input.focus();
          };
          suggestRow.appendChild(selPill);
        }

        validRecents.forEach(item => {
          const recPill = document.createElement('button');
          recPill.type = 'button';
          recPill.className = 'promptpro-pill-btn promptpro-pill-recent';
          recPill.title = `Paste recent clip: "${item}"`;
          recPill.textContent = `⏱️ ${truncateSnippet(item, 20)}`;
          recPill.onclick = (e) => {
            e.preventDefault();
            input.value = item;
            input.focus();
          };
          suggestRow.appendChild(recPill);
        });

        field.appendChild(suggestRow);
      });
    });

    const firstInput = varsForm.querySelector('input');
    if (firstInput) {
      firstInput.focus();
      firstInput.select();
    }
  }

  function showMainView() {
    const mainView = shadowRoot.querySelector('.promptpro-main-view');
    const varsModal = shadowRoot.querySelector('.promptpro-vars-modal');
    varsModal.classList.remove('active');
    mainView.style.display = ''; // its own rule: one part above the other
    shadowRoot.querySelector('.promptpro-search-input')?.focus();
  }

  function submitVarsForm() {
    if (!activePromptForVars) return;
    const inputs = shadowRoot.querySelectorAll('.promptpro-vars-form input');
    if (!PromptProBlanks.filled(inputs)) return;
    const values = {};
    inputs.forEach(input => {
      const varName = input.getAttribute('data-var');
      values[varName] = input.value;
    });

    resolveAndInject(activePromptForVars.text, values);
  }

  function hidePicker() {
    ask({ action: 'PICKER_CLOSE' });
  }

  async function resolveAndInject(templateText, variables) {
    if (!(await isShown())) {
      showToast('Not inserted: this page hid or covered PromptPro. Try again, or use the side panel.');
      return;
    }
    ask({
      action: 'RESOLVE_TEMPLATE',
      text: templateText,
      variables,
      selection: pageContext.selection || '',
      page_url: pageContext.page_url,
      page_title: pageContext.page_title,
      active_domain: pageContext.active_domain
    }, async (resp) => {
      if (resp?.problem) {
        showToast(`Not inserted: ${resp.problem}`);
        return;
      }
      const resolved = await PromptProHidden.confirmInsert(resp?.resolved || templateText, PromptProHidden.askInPage(document), pageContext.active_domain || '');
      if (resolved === null) return;
      ask({
        action: 'PICKER_RESULT',
        resolved,
        clipboardOnly: !!resp?.clipboardOnly,
        autoSubmit: !!resp?.autoSubmit,
        mimic: !!resp?.mimic,
        mimicDelay: resp?.mimicDelay || 15
      });
    });
  }

  function escapeHtml(str) {
    return (str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[m]);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) hidePicker();
  });

  function start() {
    ensureShadowDOM();
    document.querySelector('.promptpro-modal-backdrop').classList.add('active');
    watchShown(document.querySelector('.promptpro-palette'));
    showMainView();
    ask({ action: 'PICKER_CONTEXT' }, (ctx) => {
      if (ctx && typeof ctx === 'object') pageContext = { ...pageContext, ...ctx };
      ask({ action: 'LIST_PROMPTS' }, (resp) => {
        if (resp?.success && resp.prompts) {
          promptsCache = resp.prompts;
          renderCategories();
          renderPromptList();
        }
      });
    });
  }

  // content.js sends the token once this page has loaded. A made-up one shows an empty picker: background.js checks it.
  window.addEventListener('message', (e) => {
    if (token || typeof e.data?.token !== 'string') return;
    token = e.data.token;
    start();
  });
})();
