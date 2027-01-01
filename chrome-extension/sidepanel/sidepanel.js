/**
 * PromptPro Side Panel Logic
 * Coordinates between Chrome Native Messaging Host and active tabs
 */

(() => {
  // Polyfill/Shim for standalone browser preview mode
  if (typeof window.chrome === 'undefined' || !window.chrome.runtime) {
    const DEFAULT_SHIM_PROMPTS = [
      {
        id: 'p1',
        text: 'Review this code for security vulnerabilities and performance bottlenecks:\n\n```{{language|typescript}}\n{{selection}}\n```\n\n[AUTOSUBMIT]',
        category: 'Coding',
        is_favorite: true,
        last_used: new Date(Date.now() - 3600000).toISOString(),
        variables: ['language', 'selection']
      },
      {
        id: 'p2',
        text: 'You are an expert database administrator. Optimize this SQL query for execution time and memory footprint:\n\n```sql\n{{selection}}\n```',
        category: 'Engineering',
        is_favorite: true,
        last_used: new Date(Date.now() - 7200000).toISOString(),
        variables: ['selection']
      },
      {
        id: 'p3',
        text: 'Summarize the following meeting notes into action items, blockers, and deliverables:\n\n{{clipboard}}\n\nFocus on: {{focus_area|engineering}}',
        category: 'Writing',
        is_favorite: false,
        last_used: new Date(Date.now() - 86400000).toISOString(),
        variables: ['clipboard', 'focus_area']
      }
    ];

    if (!localStorage.getItem('promptpro_local_prompts')) {
      localStorage.setItem('promptpro_local_prompts', JSON.stringify(DEFAULT_SHIM_PROMPTS));
    }

    window.chrome = {
      runtime: {
        lastError: null,
        sendMessage: (msg, callback) => {
          setTimeout(() => {
            const raw = localStorage.getItem('promptpro_local_prompts');
            let list = raw ? JSON.parse(raw) : [];
            if (msg.action === 'CHECK_STATUS') {
              callback({ nativeConnected: false, success: true });
            } else if (msg.action === 'LIST_PROMPTS') {
              if (msg.category && msg.category !== 'All') {
                list = list.filter(p => p.category === msg.category);
              }
              if (msg.query) {
                const q = msg.query.toLowerCase();
                list = list.filter(p => p.text.toLowerCase().includes(q) || (p.category && p.category.toLowerCase().includes(q)));
              }
              callback({ success: true, prompts: list, isNative: false });
            } else if (msg.action === 'SAVE_PROMPT') {
              const idx = list.findIndex(p => p.id === msg.prompt.id);
              if (idx >= 0) list[idx] = msg.prompt;
              else list.unshift(msg.prompt);
              localStorage.setItem('promptpro_local_prompts', JSON.stringify(list));
              callback({ success: true });
            } else if (msg.action === 'DELETE_PROMPT') {
              list = list.filter(p => p.id !== msg.id);
              localStorage.setItem('promptpro_local_prompts', JSON.stringify(list));
              callback({ success: true });
            } else if (msg.action === 'TOGGLE_FAVORITE') {
              const p = list.find(x => x.id === msg.id);
              if (p) p.is_favorite = !p.is_favorite;
              localStorage.setItem('promptpro_local_prompts', JSON.stringify(list));
              callback({ success: true });
            } else if (msg.action === 'GET_CLIPBOARD') {
              callback({ success: true, clipboard: 'curl -s https://api.github.com/repos/google/promptpro' });
            } else if (msg.action === 'COPY_TO_CLIPBOARD') {
              callback({ success: true });
            } else if (msg.action === 'INJECT_INTO_ACTIVE_TAB') {
              callback({ success: true });
            } else {
              callback({ success: true });
            }
          }, 10);
        }
      },
      tabs: {
        query: () => Promise.resolve([{ id: 1, url: 'https://github.com/google/promptpro' }]),
        onActivated: { addListener: () => {} },
        onUpdated: { addListener: () => {} }
      },
      storage: {
        local: {
          get: (keys) => {
            const result = {};
            const keyList = Array.isArray(keys) ? keys : [keys];
            keyList.forEach(k => {
              const v = localStorage.getItem(k);
              if (v) {
                try { result[k] = JSON.parse(v); } catch { result[k] = v; }
              }
            });
            return Promise.resolve(result);
          },
          set: (obj) => {
            Object.entries(obj).forEach(([k, v]) => {
              localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
            });
            return Promise.resolve();
          }
        }
      }
    };
  }

  // State
  let prompts = [];
  let currentCategory = 'All';
  let searchQuery = '';
  let isNativeConnected = false;
  let activeDomain = '';

  // Cybernetic Deck Modes: 'prompts' | 'stream'
  let currentDeckMode = 'prompts';
  const modeTabPrompts = document.getElementById('mode-tab-prompts');
  const modeTabStream = document.getElementById('mode-tab-stream');
  const promptsBadge = document.getElementById('prompts-badge');
  const streamBadge = document.getElementById('stream-badge');
  const promptsContainer = document.getElementById('prompts-container');
  const streamContainer = document.getElementById('stream-container');

  // Synthetic Audio Feedback
  const btnSoundToggle = document.getElementById('btn-sound-toggle');
  const soundIcon = document.getElementById('sound-icon');

  // Command Deck Omnibar Elements
  const btnOmnibar = document.getElementById('btn-omnibar');
  const omnibarModal = document.getElementById('omnibar-modal');
  const omnibarInput = document.getElementById('omnibar-input');
  const omnibarList = document.getElementById('omnibar-list');
  const omnibarEscBtn = document.getElementById('omnibar-esc-btn');
  let omnibarSelectedIndex = 0;
  let omnibarItems = [];

  // Ambient Stream Elements & State
  const btnGrabClipboard = document.getElementById('btn-grab-clipboard');
  const btnPopStream = document.getElementById('btn-pop-stream');
  const btnPurgeStream = document.getElementById('btn-purge-stream');
  const btnToggleSelectAll = document.getElementById('btn-toggle-select-all');
  const streamList = document.getElementById('stream-list');
  const streamEmptyState = document.getElementById('stream-empty-state');
  let streamClips = [];
  let selectedStreamIndices = new Set();

  // Floating Batch Surgery HUD Elements
  const streamBatchHud = document.getElementById('stream-batch-hud');
  const batchSelectedCount = document.getElementById('batch-selected-count');
  const btnBatchNewline = document.getElementById('btn-batch-newline');
  const btnBatchComma = document.getElementById('btn-batch-comma');
  const btnBatchJson = document.getElementById('btn-batch-json');
  const btnBatchCleanse = document.getElementById('btn-batch-cleanse');
  const btnBatchDelete = document.getElementById('btn-batch-delete');
  const btnBatchCancel = document.getElementById('btn-batch-cancel');

  // DOM Elements
  const daemonStatus = document.getElementById('daemon-status');
  const btnSync = document.getElementById('btn-sync');
  const btnNewPrompt = document.getElementById('btn-new-prompt');
  const searchInput = document.getElementById('search-input');
  const searchClearBtn = document.getElementById('search-clear-btn');
  const categoryBar = document.getElementById('category-bar');
  const promptsList = document.getElementById('prompts-list');
  const emptyState = document.getElementById('empty-state');
  const emptyCreateBtn = document.getElementById('empty-create-btn');
  const footerCount = document.getElementById('footer-count');

  // Modals
  const variableModal = document.getElementById('variable-modal');
  const varModalClose = document.getElementById('var-modal-close');
  const varModalCancel = document.getElementById('var-modal-cancel');
  const varModalCopy = document.getElementById('var-modal-copy');
  const varModalInject = document.getElementById('var-modal-inject');
  const variableInputsContainer = document.getElementById('variable-inputs-container');
  const variableLivePreview = document.getElementById('variable-live-preview');

  const sitesModal = document.getElementById('sites-modal');
  const deleteModal = document.getElementById('delete-modal');
  let deletingId = null;
  const sitesInput = document.getElementById('sites-input');
  const sitesError = document.getElementById('sites-error');
  const sitesMine = document.getElementById('sites-mine');
  const editModal = document.getElementById('edit-modal');
  const editModalTitle = document.getElementById('edit-modal-title');
  const editModalClose = document.getElementById('edit-modal-close');
  const editModalCancel = document.getElementById('edit-modal-cancel');
  const editModalSave = document.getElementById('edit-modal-save');
  const editPromptId = document.getElementById('edit-prompt-id');
  const editPromptText = document.getElementById('edit-prompt-text');
  const editPromptCategory = document.getElementById('edit-prompt-category');
  const editPromptFavorite = document.getElementById('edit-prompt-favorite');
  const editHologramsBar = document.getElementById('edit-holograms-bar');
  const editHologramsChips = document.getElementById('edit-holograms-chips');
  const toastContainer = document.getElementById('toast-container');

  // Synthetic Audio Engine (Web Audio API)
  class AudioManager {
    constructor() {
      this.ctx = null;
      this.muted = localStorage.getItem('promptpro_sound_muted') === 'true';
      this.updateUI();
    }

    init() {
      if (!this.ctx && typeof AudioContext !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    toggle() {
      this.muted = !this.muted;
      localStorage.setItem('promptpro_sound_muted', this.muted);
      this.updateUI();
      if (!this.muted) {
        this.play('click');
      }
    }

    updateUI() {
      if (soundIcon) soundIcon.textContent = this.muted ? '🔇' : '🔊';
      if (btnSoundToggle) btnSoundToggle.title = this.muted ? 'Sound muted (click to unmute)' : 'Sound active (click to mute)';
    }

    play(type) {
      if (this.muted) return;
      try {
        this.init();
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain);
        gain.connect(this.ctx.destination);

        switch (type) {
          case 'click':
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(800, now);
            osc.frequency.exponentialRampToValueAtTime(400, now + 0.035);
            gain.gain.setValueAtTime(0.06, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
            osc.start(now);
            osc.stop(now + 0.04);
            break;
          case 'copy':
            osc.type = 'sine';
            osc.frequency.setValueAtTime(520, now);
            osc.frequency.setValueAtTime(1040, now + 0.05);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.start(now);
            osc.stop(now + 0.13);
            break;
          case 'pop':
            osc.type = 'sine';
            osc.frequency.setValueAtTime(300, now);
            osc.frequency.exponentialRampToValueAtTime(650, now + 0.08);
            gain.gain.setValueAtTime(0.07, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
            osc.start(now);
            osc.stop(now + 0.09);
            break;
          case 'macro':
            osc.type = 'sine';
            osc.frequency.setValueAtTime(440, now);
            osc.frequency.setValueAtTime(660, now + 0.04);
            osc.frequency.setValueAtTime(880, now + 0.08);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
            osc.start(now);
            osc.stop(now + 0.15);
            break;
          case 'purge':
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(220, now);
            osc.frequency.exponentialRampToValueAtTime(110, now + 0.09);
            gain.gain.setValueAtTime(0.06, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
            osc.start(now);
            osc.stop(now + 0.10);
            break;
        }
      } catch (e) {}
    }
  }
  const sound = new AudioManager();

  // Initialization
  async function init() {
    setupEventListeners();
    await checkDaemonStatus();
    await updateActiveDomain();
    await loadPrompts();
    await loadStreamClips();
    renderStream();
    sound.updateUI();

    try {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('mode') === 'stream') {
        switchDeckMode('stream');
      }
      if (urlParams.get('select')) {
        const indices = urlParams.get('select').split(',').map(Number);
        indices.forEach(i => selectedStreamIndices.add(i));
        renderStream();
      }
      if (urlParams.get('omnibar') === '1') {
        openOmnibar();
        if (urlParams.get('q')) {
          if (omnibarInput) omnibarInput.value = urlParams.get('q');
          updateOmnibarList();
        }
      }
      if (urlParams.get('edit') === '1') {
        openEditModal();
        if (urlParams.get('template') && editPromptText) {
          editPromptText.value = urlParams.get('template');
          updateEditHolograms();
        }
      }
    } catch {}

    if (chrome.tabs && chrome.tabs.onActivated) {
      chrome.tabs.onActivated.addListener(async () => {
        await updateActiveDomain();
        renderPrompts();
      });
    }
    if (chrome.tabs && chrome.tabs.onUpdated) {
      chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
        if (changeInfo.status === 'complete') {
          await updateActiveDomain();
          renderPrompts();
        }
      });
    }
  }

  // Update active domain from focused browser tab (ArsClip EXEPasteList equivalent)
  async function updateActiveDomain() {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0] && tabs[0].url) {
        const u = new URL(tabs[0].url);
        activeDomain = u.hostname.toLowerCase();
      }
    } catch {
      activeDomain = '';
    }
  }

  // Checks if a prompt context or category corresponds to the current domain
  function matchesActiveDomain(prompt) {
    if (!activeDomain) return false;
    const cat = (prompt.category || '').toLowerCase();
    const txt = (prompt.text || '').toLowerCase();
    const cid = (prompt.context_id || '').toLowerCase();
    const parts = activeDomain.split('.').filter(p => p.length > 2 && !['com', 'org', 'net', 'io', 'ai', 'www', 'app', 'dev'].includes(p));
    
    for (const part of parts) {
      if (cat.includes(part) || cid.includes(part) || txt.includes(part)) {
        return true;
      }
    }
    return activeDomain.includes(cat) && cat.length > 2;
  }

  // Check daemon status via background worker
  async function checkDaemonStatus() {
    try {
      const resp = await sendMessageAsync({ action: 'CHECK_STATUS' });
      isNativeConnected = !!(resp && resp.nativeConnected);
      updateStatusBadge(isNativeConnected);
    } catch {
      isNativeConnected = false;
      updateStatusBadge(false);
    }
  }

  function updateStatusBadge(connected) {
    // With the app, its own export is the complete one: it also holds the contexts.
    document.getElementById('btn-export').hidden = connected;
    if (!daemonStatus) return;
    daemonStatus.className = 'status-badge ' + (connected ? 'connected' : 'fallback');
    const label = daemonStatus.querySelector('.status-label');
    if (label) {
      label.textContent = connected ? 'Host Active' : 'Browser Local';
    }
    daemonStatus.title = connected
      ? 'Connected to local Rust daemon SQLite database via native host IPC.'
      : 'Native host offline. Using browser chrome.storage.local cache.';
  }

  // A redraw between the press and the release of a mouse button would lose the click.
  let pressed = null;
  let release = () => {};
  document.addEventListener('pointerdown', () => { release(); pressed = new Promise(done => { release = done; }); }, true);
  for (const end of ['pointerup', 'pointercancel']) {
    window.addEventListener(end, () => setTimeout(() => { release(); pressed = null; }), true); // the click comes first
  }

  // Always the whole library: the category and the search only narrow what renderPrompts shows.
  const askForPrompts = () => sendMessageAsync({ action: 'LIST_PROMPTS' }).catch(e => { console.warn('Failed to load prompts from background:', e); });

  function showPrompts(resp) {
    if (resp?.success) {
      prompts = resp.prompts || [];
      if (resp.isNative !== undefined) {
        isNativeConnected = resp.isNative;
        updateStatusBadge(isNativeConnected);
      }
    }
    renderCategories();
    renderPrompts();
  }

  // Load prompts
  async function loadPrompts() {
    showPrompts(await askForPrompts());
  }

  /** Looks for prompts saved elsewhere, while the person may already be using the panel. */
  async function lookForChanges() {
    const state = () => JSON.stringify([prompts, currentCategory, searchQuery]);
    const before = state();
    const resp = await askForPrompts();
    if (pressed) await pressed;
    if (state() !== before) return lookForChanges(); // changed here meanwhile: this answer is older
    if (resp?.success && JSON.stringify(resp.prompts || []) !== JSON.stringify(prompts)) showPrompts(resp);
  }

  // Parses a variable token into a structured specification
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

    if (basePart.toLowerCase().startsWith('clip:')) {
      return {
        raw,
        name: basePart.toLowerCase(),
        defaultValue: null,
        options: [],
        isInclude: false,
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

  // System variables that are auto-resolved
  function isSysVar(n) {
    const lower = (n || '').toLowerCase();
    return lower === 'popclip'
      || lower.startsWith('clip:')
      || (lower.startsWith('clipboard(') && lower.endsWith(')'))
      || ['clipboard', 'selection', 'date', 'time', 'datetime', 'uuid', 'date_utc'].includes(lower);
  }

  // Extract variable specifications from template text
  function extractVariableSpecs(text) {
    if (!text) return [];
    const specs = [];
    const seen = new Set();

    const regex1 = /{{([^}]+)}}/g;
    let match;
    while ((match = regex1.exec(text)) !== null) {
      const spec = parseVariableSpec(match[1]);
      if (spec && !seen.has(spec.name) && !isSysVar(spec.name)) {
        seen.add(spec.name);
        specs.push(spec);
      }
    }
    const regex2 = /\[PROMPT:([^\]]+)\]/gi;
    while ((match = regex2.exec(text)) !== null) {
      const spec = parseVariableSpec(match[1]);
      if (spec && !seen.has(spec.name) && !isSysVar(spec.name)) {
        seen.add(spec.name);
        specs.push(spec);
      }
    }
    const regex3 = /\[(PROMPT(?:OPTIONS)?=[^\]]+)\]/gi;
    while ((match = regex3.exec(text)) !== null) {
      const spec = parseVariableSpec(match[1]);
      if (spec && !seen.has(spec.name) && !isSysVar(spec.name)) {
        seen.add(spec.name);
        specs.push(spec);
      }
    }
    return specs;
  }

  // Extract variable names from template text
  function extractVariables(text) {
    return extractVariableSpecs(text).map(s => s.name);
  }

  // Filter out system auto-resolved variables
  function getUserFillableVariables(vars) {
    return (vars || []).filter(v => !isSysVar(v));
  }

  // Render Category Bar
  function renderCategories() {
    const categories = new Set(['All', 'Favorites']);
    let favCount = 0;

    prompts.forEach(p => {
      if (p.category) categories.add(p.category);
      if (p.is_favorite) favCount++;
    });

    const countAll = document.getElementById('count-all');
    if (countAll) countAll.textContent = prompts.length;
    const countFavs = document.getElementById('count-favs');
    if (countFavs) countFavs.textContent = favCount;

    // Retain default pills, add any new dynamic categories
    const existingPills = Array.from(categoryBar.querySelectorAll('.cat-pill'));
    const existingNames = new Set(existingPills.map(p => p.dataset.category));

    categories.forEach(cat => {
      if (!existingNames.has(cat)) {
        const btn = document.createElement('button');
        btn.className = 'cat-pill';
        btn.dataset.category = cat;
        btn.textContent = cat;
        categoryBar.appendChild(btn);
      }
    });

    // Update active class
    categoryBar.querySelectorAll('.cat-pill').forEach(pill => {
      pill.classList.toggle('active', pill.dataset.category === currentCategory);
    });
  }

  // Render Prompts List
  function renderPrompts() {
    promptsList.innerHTML = '';

    let filtered = [...prompts]; // sorted below: `prompts` keeps the library's order, or every look for changes finds one
    if (currentCategory === 'Favorites') {
      filtered = filtered.filter(p => p.is_favorite);
    } else if (currentCategory !== 'All') {
      filtered = filtered.filter(p => p.category === currentCategory);
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(p =>
        p.text.toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q))
      );
    }

    // Sort: domain-matched prompts float to the top, then favorites
    filtered.sort((a, b) => {
      const aMatch = matchesActiveDomain(a) ? 1 : 0;
      const bMatch = matchesActiveDomain(b) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
      return 0;
    });

    if (promptsBadge) promptsBadge.textContent = prompts.length;
    footerCount.textContent = `${filtered.length} ${filtered.length === 1 ? 'prompt' : 'prompts'}`;

    if (filtered.length === 0) {
      emptyState.style.display = 'flex';
      promptsList.style.display = 'none';
      return;
    }

    emptyState.style.display = 'none';
    promptsList.style.display = 'flex';

    filtered.forEach(p => {
      const card = createPromptCard(p);
      promptsList.appendChild(card);
    });
  }

  // Create prompt card element
  function createPromptCard(prompt) {
    const card = document.createElement('div');
    card.className = `prompt-card ${prompt.is_favorite ? 'is-favorite' : ''}`;
    card.dataset.id = prompt.id;

    const vars = extractVariables(prompt.text);

    // Header
    const header = document.createElement('div');
    header.className = 'prompt-card-header';

    const catBadge = document.createElement('span');
    catBadge.className = 'card-category-badge';
    catBadge.textContent = prompt.category || 'General';
    header.appendChild(catBadge);

    if (matchesActiveDomain(prompt)) {
      const domainBadge = document.createElement('span');
      domainBadge.className = 'card-domain-badge';
      domainBadge.textContent = '★ Active Site';
      header.appendChild(domainBadge);
    }

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const starBtn = document.createElement('button');
    starBtn.className = `star-btn ${prompt.is_favorite ? 'active' : ''}`;
    starBtn.title = prompt.is_favorite ? 'Remove from favorites' : 'Add to favorites';
    starBtn.innerHTML = prompt.is_favorite
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="#f59e0b" stroke="#f59e0b" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`
      : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`;
    starBtn.onclick = (e) => {
      e.stopPropagation();
      toggleFavorite(prompt.id);
    };

    const editBtn = document.createElement('button');
    editBtn.className = 'icon-btn';
    editBtn.title = 'Edit Prompt';
    editBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`;
    editBtn.onclick = (e) => {
      e.stopPropagation();
      openEditModal(prompt);
    };

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'icon-btn';
    deleteBtn.title = 'Delete Prompt';
    deleteBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;
    deleteBtn.onclick = (e) => {
      e.stopPropagation();
      openDeleteModal(prompt);
    };

    actions.appendChild(starBtn);
    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);

    header.appendChild(catBadge);
    header.appendChild(actions);

    // Body
    const body = document.createElement('div');
    body.className = 'prompt-card-body';

    const textPreview = document.createElement('div');
    textPreview.className = 'prompt-text-preview';
    textPreview.textContent = prompt.text;
    body.appendChild(textPreview);

    if (vars.length > 0) {
      const varsContainer = document.createElement('div');
      varsContainer.className = 'prompt-card-vars';
      vars.forEach(v => {
        const badge = document.createElement('span');
        badge.className = 'var-badge';
        badge.textContent = `{{${v}}}`;
        varsContainer.appendChild(badge);
      });
      body.appendChild(varsContainer);
    }

    // Footer
    const footer = document.createElement('div');
    footer.className = 'prompt-card-footer';

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.textContent = formatRelativeTime(prompt.last_used);

    const buttons = document.createElement('div');
    buttons.className = 'card-buttons';

    const copyBtn = document.createElement('button');
    copyBtn.className = 'btn-card-action btn-copy-card';
    copyBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> Copy`;
    copyBtn.onclick = (e) => {
      e.stopPropagation();
      handleCopyPrompt(prompt);
    };

    const injectBtn = document.createElement('button');
    injectBtn.className = 'btn-card-action btn-inject';
    injectBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 10 4 15 9 20"></polyline><path d="M20 4v7a4 4 0 0 1-4 4H4"></path></svg> Insert`;
    injectBtn.onclick = (e) => {
      e.stopPropagation();
      handleInjectPrompt(prompt);
    };

    buttons.appendChild(copyBtn);
    buttons.appendChild(injectBtn);

    footer.appendChild(meta);
    footer.appendChild(buttons);

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(footer);

    return card;
  }

  // Handle Injecting prompt
  async function handleInjectPrompt(prompt) {
    const vars = extractVariables(prompt.text);
    const fillable = getUserFillableVariables(vars);

    if (fillable.length > 0) {
      await openVariableModal(prompt, fillable);
    } else {
      // Direct resolution and insertion
      const { resolved, autoSubmit, needsPermission, problem } = await resolveTemplateDirect(prompt.text);
      if (problem) { showToast(`Not inserted: ${problem}`, 'error'); return; }
      if (needsPermission) { showToast(NEEDS_PERMISSION, 'error'); return; }
      await injectIntoActiveTab(resolved, autoSubmit);
    }
  }

  // Handle Copy prompt
  async function handleCopyPrompt(prompt) {
    const vars = extractVariables(prompt.text);
    const fillable = getUserFillableVariables(vars);

    if (fillable.length > 0) {
      await openVariableModal(prompt, fillable, true);
    } else {
      const { resolved, problem } = await resolveTemplateDirect(prompt.text);
      if (problem) { showToast(`Not copied: ${problem}`, 'error'); return; }
      await copyToClipboard(resolved);
    }
  }

  // Shown instead of inserting a prompt whose file or send directives have not been allowed in the app.
  const NEEDS_PERMISSION = 'This prompt reads or writes files or sends by itself. Use it once from the PromptPro Command Deck to allow it.';

  // Text from outside the prompt (clips, the selection, the page, answers to blanks) is quoted, as in the app: the characters codes
  // are made of are swapped for code points that are never characters, so a code inside it is not one.
  const QUOTES = { '[': '\uFDD0', ']': '\uFDD1', '{': '\uFDD2', '}': '\uFDD3' };
  const quote = (outside) => String(outside).replace(/[[\]{}]/g, c => QUOTES[c]);
  const unquote = (filled) => filled.replace(/[\uFDD0-\uFDD3]/g, c => '[]{}'[c.charCodeAt(0) - 0xFDD0]);

  // Resolve template with auto-variables
  async function resolveTemplateDirect(text, variables = {}) {
    try {
      const resp = await sendMessageAsync({
        action: 'RESOLVE_TEMPLATE',
        text,
        variables
      });
      if (resp && resp.success) {
        return {
          resolved: resp.resolved,
          autoSubmit: !!resp.autoSubmit,
          needsPermission: !!resp.needsPermission,
          problem: resp.problem || null
        };
      }
    } catch {
      // Fall back to local browser resolution
    }

    // Fallback local resolution
    // Finds `text` as written, quoted or not.
    const findQuoted = (text, flags) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, c => (QUOTES[c] ? `[\\${c}${QUOTES[c]}]` : `\\${c}`)), flags);

    let out = text;
    // Without the app nothing can be allowed, so a prompt never sends by itself here.
    const autoSubmit = false;
    if (out.includes('[AUTOSUBMIT]')) {
      out = out.replace(/\[AUTOSUBMIT\]/gi, '');
    }
    out = out.replace(/\[ENTER\]/gi, '\n');
    out = out.replace(/\[WAIT(?:=\d+)?\]/gi, '');

    const now = new Date();
    const dStr = now.toISOString().split('T')[0];
    const tStr = now.toTimeString().split(' ')[0];
    out = out.replace(/{{date}}/gi, dStr).replace(/\[DATE\]/gi, dStr);
    out = out.replace(/{{time}}/gi, tStr).replace(/\[TIME\]/gi, tStr);
    out = out.replace(/{{datetime}}/gi, `${dStr} ${tStr}`);
    out = out.replace(/{{uuid}}/gi, crypto.randomUUID());

    let clipQueue = [];
    try {
      const stored = await chrome.storage.local.get(['clip_queue', 'recent_clips']);
      clipQueue = stored.clip_queue || stored.recent_clips || [];
    } catch {}

    clipQueue = clipQueue.map(quote);
    let rawClipboard = clipQueue[0] || '';

    // ArsClip [CLIPBOARDFIND="..." REPLACE="..."]
    const cbFindRegex = /\[CLIPBOARDFIND="([^"]*)"\s+REPLACE="([^"]*)"\]/gi;
    let findMatch;
    while ((findMatch = cbFindRegex.exec(out)) !== null) {
      const repl = findMatch[2];
      rawClipboard = rawClipboard.replace(findQuoted(findMatch[1], 'g'), () => repl);
      if (clipQueue.length > 0) clipQueue[0] = rawClipboard;
    }
    out = out.replace(cbFindRegex, '');

    // Split loop
    out = out.replace(/(?:\[CLIPBOARDSPLIT(?:\s+SEPARATOR="([^"]*)")?\]\s*)?\[SPLITLOOP\]([\s\S]*?)\[\/SPLITLOOP\]/gi, (_, sepStr, body) => {
      const sep = sepStr ? sepStr.replaceAll('\\n', '\n').replaceAll('\\t', '\t') : '\n';
      const items = rawClipboard.split(quote(sep)).map(s => s.trim()).filter(Boolean);
      return items.map((item, idx) => {
        return body
          .replaceAll('[ITEM]', () => item)
          .replaceAll('{{item}}', () => item)
          .replaceAll('[INDEX]', idx + 1)
          .replaceAll('{{index}}', idx + 1)
          .replaceAll('[INDEX0]', idx)
          .replaceAll('{{index0}}', idx);
      }).join('');
    });

    out = out.replace(/\{\{#split\s*(?:clipboard|clip:(\d+))?(?:\s+separator="([^"]*)")?\}\}([\s\S]*?)\{\{\/split\}\}/gi, (_, clipIdx, sepStr, body) => {
      const cIdx = clipIdx ? parseInt(clipIdx, 10) : 0;
      const textToSplit = clipQueue[cIdx] || rawClipboard;
      const sep = sepStr ? sepStr.replaceAll('\\n', '\n').replaceAll('\\t', '\t') : '\n';
      const items = textToSplit.split(quote(sep)).map(s => s.trim()).filter(Boolean);
      return items.map((item, idx) => {
        return body
          .replaceAll('{{item}}', () => item)
          .replaceAll('[ITEM]', () => item)
          .replaceAll('{{index}}', idx + 1)
          .replaceAll('[INDEX]', idx + 1)
          .replaceAll('{{index0}}', idx)
          .replaceAll('[INDEX0]', idx);
      }).join('');
    });

    // Multi-clip and PopClip sequential resolution
    let popCursor = 0;
    out = out.replace(/{{popclip(?:\s*\|\s*([^}]+))?}}/gi, () => {
      const val = clipQueue[popCursor] || '';
      popCursor++;
      return val;
    });
    out = out.replace(/\[POPCLIP\]/gi, () => {
      const val = clipQueue[popCursor] || '';
      popCursor++;
      return val;
    });

    out = out.replace(/{{clip:(\d+)(?:\s*\|\s*([^}]+))?}}/gi, (_, idxStr) => {
      const idx = parseInt(idxStr, 10) || 0;
      return clipQueue[idx] || '';
    });
    out = out.replace(/\[CLIPBOARD\((\d+)\)\]/gi, (_, idxStr) => {
      const idx = parseInt(idxStr, 10) || 0;
      return clipQueue[idx] || '';
    });

    out = out.replace(/\[CLIPBOARD\]|{{clipboard}}/gi, () => rawClipboard);

    for (const [k, v] of Object.entries(variables)) {
      out = out.replace(new RegExp(`{{${k}}}|\\[PROMPT:${k}\\]`, 'gi'), () => quote(v));
    }
    for (const spec of extractVariableSpecs(text)) {
      const answer = variables[spec.name];
      const val = answer != null ? quote(answer) : spec.defaultValue;
      if (val !== undefined && val !== null) {
        out = out.replace(`[${spec.raw}]`, () => val);
      }
    }
    return { resolved: unquote(out), autoSubmit };
  }

  function truncateSnippet(str, max = 22) {
    if (!str) return '';
    const clean = str.replace(/[\s\r\n]+/g, ' ').trim();
    return clean.length > max ? clean.substring(0, max) + '…' : clean;
  }

  // Inject text into the active browser tab
  async function injectIntoActiveTab(text, autoSubmit = false) {
    text = await PromptProHidden.confirmInsert(text, PromptProHidden.askInPage(document), activeDomain);
    if (text === null) return;
    try {
      const resp = await sendMessageAsync({
        action: 'INJECT_INTO_ACTIVE_TAB',
        text,
        auto_submit: autoSubmit
      });
      if (resp && resp.success) {
        showToast(autoSubmit ? 'Prompt injected & auto-submitting...' : 'Prompt injected into active editor!', 'success');
      } else {
        // Fallback: copy to clipboard and notify
        await copyToClipboard(text);
        showToast('No active editor tab found. Copied to clipboard instead!', 'success');
      }
    } catch {
      await copyToClipboard(text);
      showToast('Copied prompt to clipboard!', 'success');
    }
  }

  // Copy to clipboard
  async function copyToClipboard(text) {
    try {
      await sendMessageAsync({ action: 'COPY_TO_CLIPBOARD', text });
      await navigator.clipboard.writeText(text);
      showToast('Copied to clipboard!', 'success');
    } catch {
      showToast('Failed to copy to clipboard', 'error');
    }
  }

  // Open Variable Filling Modal
  async function openVariableModal(prompt, fillableVars, copyOnly = false) {
    variableInputsContainer.innerHTML = '';
    varModalInject.style.display = copyOnly ? 'none' : 'inline-flex';

    let clipboardText = '';
    let recentClips = [];
    try {
      const cbResp = await sendMessageAsync({ action: 'GET_CLIPBOARD' });
      if (cbResp && cbResp.success) {
        clipboardText = (cbResp.clipboard || '').trim();
        recentClips = cbResp.recentClips || [];
      }
    } catch {}

    let currentSelection = '';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && chrome.scripting?.executeScript) {
        const res = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => window.getSelection()?.toString().trim() || ''
        });
        currentSelection = res?.[0]?.result || '';
      }
    } catch {}

    const varValues = {};
    const specsMap = new Map();
    if (prompt.variable_specs && Array.isArray(prompt.variable_specs)) {
      prompt.variable_specs.forEach(s => specsMap.set(s.name, s));
    }
    extractVariableSpecs(prompt.text).forEach(s => {
      if (!specsMap.has(s.name)) specsMap.set(s.name, s);
    });

    fillableVars.forEach((v, idx) => {
      const spec = specsMap.get(v);
      const group = document.createElement('div');
      group.className = 'var-input-group';

      const label = document.createElement('label');
      label.className = 'var-label';
      label.textContent = spec?.name ? spec.name : `{{${v}}}`;

      const input = document.createElement('input');
      input.className = 'var-field';
      input.type = 'text';
      input.placeholder = `Value for ${v}...`;
      input.dataset.var = v;

      PromptProBlanks.setUp(input, spec);
      let initialVal = PromptProBlanks.startValue(spec);
      if (v.toLowerCase() === 'selection' && currentSelection) {
        initialVal = currentSelection;
      }
      if (initialVal) {
        input.value = initialVal;
        varValues[v] = initialVal;
      }

      input.oninput = () => {
        varValues[v] = input.value;
        if (spec && spec.options) {
          group.querySelectorAll('.var-pill').forEach(pill => {
            pill.classList.toggle('active', pill.textContent === input.value);
          });
        }
        updateLivePreview(prompt.text, varValues);
      };

      input.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (copyOnly) {
            varModalCopy.click();
          } else {
            varModalInject.click();
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeVariableModal();
        }
      };

      group.appendChild(label);
      group.appendChild(input);

      if (spec && spec.options && spec.options.length > 0) {
        const pillsRow = document.createElement('div');
        pillsRow.className = 'var-pills-row';
        spec.options.forEach(opt => {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = 'var-pill' + (input.value === opt ? ' active' : '');
          pill.textContent = opt;
          pill.onclick = (e) => {
            e.preventDefault();
            input.value = opt;
            varValues[v] = opt;
            pillsRow.querySelectorAll('.var-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            input.focus();
            updateLivePreview(prompt.text, varValues);
          };
          pillsRow.appendChild(pill);
        });
        group.appendChild(pillsRow);
      }

      // ArsClip Clipboard & Selection Auto-Suggest
      const hasClipboard = Boolean(clipboardText);
      const hasSelection = Boolean(currentSelection);
      const validRecents = recentClips.filter(c => c && c !== clipboardText && c !== currentSelection).slice(0, 4);

      if (hasClipboard || hasSelection || validRecents.length > 0) {
        const suggestRow = document.createElement('div');
        suggestRow.className = 'var-pills-row';

        if (hasClipboard) {
          const clipPill = document.createElement('button');
          clipPill.type = 'button';
          clipPill.className = 'var-pill var-pill-clipboard';
          clipPill.title = `Paste clipboard text: "${clipboardText}"`;
          clipPill.textContent = `📋 ${truncateSnippet(clipboardText, 20)}`;
          clipPill.onclick = (e) => {
            e.preventDefault();
            input.value = clipboardText;
            varValues[v] = clipboardText;
            input.focus();
            updateLivePreview(prompt.text, varValues);
          };
          suggestRow.appendChild(clipPill);
        }

        if (hasSelection) {
          const selPill = document.createElement('button');
          selPill.type = 'button';
          selPill.className = 'var-pill var-pill-selection';
          selPill.title = `Paste selection text: "${currentSelection}"`;
          selPill.textContent = `✂️ ${truncateSnippet(currentSelection, 20)}`;
          selPill.onclick = (e) => {
            e.preventDefault();
            input.value = currentSelection;
            varValues[v] = currentSelection;
            input.focus();
            updateLivePreview(prompt.text, varValues);
          };
          suggestRow.appendChild(selPill);
        }

        validRecents.forEach(item => {
          const recPill = document.createElement('button');
          recPill.type = 'button';
          recPill.className = 'var-pill var-pill-recent';
          recPill.title = `Paste recent clip: "${item}"`;
          recPill.textContent = `⏱️ ${truncateSnippet(item, 18)}`;
          recPill.onclick = (e) => {
            e.preventDefault();
            input.value = item;
            varValues[v] = item;
            input.focus();
            updateLivePreview(prompt.text, varValues);
          };
          suggestRow.appendChild(recPill);
        });

        group.appendChild(suggestRow);
      }

      variableInputsContainer.appendChild(group);

      if (idx === 0) {
        setTimeout(() => {
          input.focus();
          input.select();
        }, 50);
      }
    });

    updateLivePreview(prompt.text, varValues);

    const allFilled = () => PromptProBlanks.filled(variableInputsContainer.querySelectorAll('.var-field'));

    varModalInject.onclick = async () => {
      if (!allFilled()) return;
      const { resolved, autoSubmit, needsPermission, problem } = await resolveTemplateDirect(prompt.text, varValues);
      closeVariableModal();
      if (problem) { showToast(`Not inserted: ${problem}`, 'error'); return; }
      if (needsPermission) { showToast(NEEDS_PERMISSION, 'error'); return; }
      await injectIntoActiveTab(resolved, autoSubmit);
    };

    varModalCopy.onclick = async () => {
      if (!allFilled()) return;
      const { resolved, problem } = await resolveTemplateDirect(prompt.text, varValues);
      closeVariableModal();
      if (problem) { showToast(`Not copied: ${problem}`, 'error'); return; }
      await copyToClipboard(resolved);
    };

    variableModal.style.display = 'flex';
  }

  function updateLivePreview(text, varValues) {
    let preview = text;
    for (const [k, v] of Object.entries(varValues)) {
      if (v) {
        preview = preview.replace(new RegExp(`{{${k}}}|\\[PROMPT:${k}\\]`, 'gi'), () => quote(v));
      }
    }
    for (const spec of extractVariableSpecs(text)) {
      const val = varValues[spec.name] != null ? quote(varValues[spec.name]) : spec.defaultValue;
      if (val) {
        preview = preview.replace(`[${spec.raw}]`, () => val);
      }
    }
    preview = preview.replace(/\[AUTOSUBMIT\]/gi, '⚡[Auto-Submit]');
    preview = preview.replace(/\[ENTER\]/gi, '\n');
    variableLivePreview.textContent = unquote(preview);
  }

  function closeVariableModal() {
    variableModal.style.display = 'none';
  }

  // Open Edit / Create Prompt Modal
  // Blocked sites: the built-in list and the person's own, where Save Selection saves nothing
  function renderSites(mine, builtIn) {
    sitesMine.replaceChildren(...mine.map(site => {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = site;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-sm btn-ghost';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${site}`);
      remove.addEventListener('click', async () => {
        const resp = await sendMessageAsync({ action: 'REMOVE_IGNORED_DOMAIN', domain: site });
        renderSites(resp.customIgnoredDomains, builtIn);
      });
      item.append(name, remove);
      return item;
    }));
    document.getElementById('sites-mine-empty').hidden = mine.length > 0;
    document.getElementById('sites-builtin').textContent = builtIn.join(', ');
  }

  // Sites where hidden characters are stripped without asking; Remove brings the question back.
  async function renderStripSites() {
    const sites = await PromptProHidden.stripSites();
    document.getElementById('strip-sites').replaceChildren(...sites.map(site => {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = site;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-sm btn-ghost';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Ask again on ${site}`);
      remove.addEventListener('click', async () => {
        await PromptProHidden.setStripSite(site, false);
        renderStripSites();
      });
      item.append(name, remove);
      return item;
    }));
    document.getElementById('strip-sites-empty').hidden = sites.length > 0;
  }

  async function openSitesModal() {
    const status = await sendMessageAsync({ action: 'GET_SECURITY_STATUS' });
    renderSites(status.customIgnoredDomains, status.builtInIgnoredDomains);
    renderStripSites();
    sitesError.hidden = true;
    sitesInput.value = '';
    sitesModal.style.display = 'flex';
    setTimeout(() => sitesInput.focus(), 50);
  }

  function closeSitesModal() {
    sitesModal.style.display = 'none';
  }

  async function addSite() {
    const resp = await sendMessageAsync({ action: 'ADD_IGNORED_DOMAIN', domain: sitesInput.value });
    sitesError.hidden = resp.success;
    if (!resp.success) {
      sitesError.textContent = resp.error;
      sitesInput.focus();
      return;
    }
    sitesInput.value = '';
    const status = await sendMessageAsync({ action: 'GET_SECURITY_STATUS' });
    renderSites(status.customIgnoredDomains, status.builtInIgnoredDomains);
  }

  function openEditModal(prompt = null) {
    if (prompt) {
      editModalTitle.textContent = 'Edit Prompt';
      editPromptId.value = prompt.id;
      editPromptText.value = prompt.text;
      editPromptCategory.value = prompt.category || 'General';
      editPromptFavorite.checked = !!prompt.is_favorite;
    } else {
      editModalTitle.textContent = 'New Prompt';
      editPromptId.value = '';
      editPromptText.value = '';
      editPromptCategory.value = currentCategory === 'All' || currentCategory === 'Favorites' ? 'Coding' : currentCategory;
      editPromptFavorite.checked = false;
    }

    editModal.style.display = 'flex';
    updateEditHolograms();
    setTimeout(() => editPromptText.focus(), 50);
  }

  function closeEditModal() {
    editModal.style.display = 'none';
    if (editHologramsBar) editHologramsBar.style.display = 'none';
  }

  // Save prompt
  async function savePrompt() {
    const text = editPromptText.value.trim();
    if (!text) {
      showToast('Prompt text cannot be empty', 'error');
      editPromptText.focus();
      return;
    }

    const id = editPromptId.value || crypto.randomUUID();
    const category = editPromptCategory.value.trim() || 'General';
    const is_favorite = editPromptFavorite.checked;

    const payload = {
      id,
      text,
      category,
      is_favorite,
      variables: extractVariables(text)
    };

    try {
      const resp = await sendMessageAsync({ action: 'SAVE_PROMPT', prompt: payload });
      if (resp && resp.success) {
        if (resp.isNative) showToast('Prompt saved successfully!', 'success');
        else showToast('Saved in this browser. It joins your library once the PromptPro app is reached.', 'info');
        closeEditModal();
        await loadPrompts();
      } else {
        showToast('Failed to save prompt', 'error');
      }
    } catch (e) {
      showToast('Error saving prompt: ' + e.message, 'error');
    }
  }

  // Toggle Favorite
  async function toggleFavorite(id) {
    const wanted = !prompts.find(x => x.id === id)?.is_favorite;
    try {
      const resp = await sendMessageAsync({ action: 'TOGGLE_FAVORITE', id });
      if (!resp?.success) throw new Error(resp?.error);
      // Set, not flipped: the list may have been loaded again meanwhile, with the star already changed.
      const p = prompts.find(x => x.id === id);
      if (p) p.is_favorite = wanted;
      renderCategories();
      renderPrompts();
    } catch {
      showToast('Failed to change the favourite', 'error');
    }
  }

  // Delete Prompt. The question is asked in the panel: confirm() stops the panel, and its dialog can open on another monitor.
  function openDeleteModal(prompt) {
    deletingId = prompt.id;
    document.getElementById('delete-modal-text').textContent =
      prompt.text.length > 200 ? `${prompt.text.slice(0, 200)}…` : prompt.text;
    deleteModal.style.display = 'flex';
    document.getElementById('delete-modal-cancel').focus();
  }

  function closeDeleteModal() {
    deleteModal.style.display = 'none';
    deletingId = null;
  }

  async function deletePrompt(id) {
    try {
      const resp = await sendMessageAsync({ action: 'DELETE_PROMPT', id });
      if (!resp?.success) throw new Error(resp?.error);
      prompts = prompts.filter(p => p.id !== id);
      renderCategories();
      renderPrompts();
      if (resp.isNative) showToast('Prompt deleted', 'success');
      else showToast('Deleted in this browser. Your library follows once the PromptPro app is reached.', 'info');
    } catch {
      showToast('Failed to delete prompt', 'error');
    }
  }

  // Export every prompt, not only the ones the search or the category shows.
  async function exportPrompts() {
    const resp = await askForPrompts();
    if (!resp?.success) { showToast('Failed to export the prompts', 'error'); return; }
    const at = new Date();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([PromptProExport.text(resp.prompts, at)], { type: 'application/json' }));
    link.download = PromptProExport.name(at);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000); // the browser may still be asking where to save it
    const n = resp.prompts.length;
    showToast(`Exporting ${n} ${n === 1 ? 'prompt' : 'prompts'}`, 'success');
  }

  // Default Seed Clips for Instant Ambient Stream Delight
  // The stream holds only clips the user grabbed: a new install starts empty.

  async function loadStreamClips() {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const stored = await chrome.storage.local.get(['promptpro_stream_clips', 'clip_queue', 'recent_clips']);
        if (stored.promptpro_stream_clips && Array.isArray(stored.promptpro_stream_clips) && stored.promptpro_stream_clips.length > 0) {
          streamClips = stored.promptpro_stream_clips;
        } else if (stored.clip_queue && Array.isArray(stored.clip_queue) && stored.clip_queue.length > 0) {
          streamClips = stored.clip_queue.map((t, idx) => ({ id: 'clip_' + idx, text: t, timestamp: Date.now() - idx * 60000 }));
        } else if (stored.recent_clips && Array.isArray(stored.recent_clips) && stored.recent_clips.length > 0) {
          streamClips = stored.recent_clips.map((t, idx) => ({ id: 'clip_' + idx, text: t, timestamp: Date.now() - idx * 60000 }));
        } else {
          const localJson = localStorage.getItem('promptpro_stream_clips');
          streamClips = localJson ? JSON.parse(localJson) : [];
        }
      } else {
        const localJson = localStorage.getItem('promptpro_stream_clips');
        streamClips = localJson ? JSON.parse(localJson) : [];
      }
    } catch {
      streamClips = [];
    }
  }

  async function saveStreamClips() {
    try {
      localStorage.setItem('promptpro_stream_clips', JSON.stringify(streamClips));
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const texts = streamClips.map(c => c.text);
        await chrome.storage.local.set({
          promptpro_stream_clips: streamClips,
          clip_queue: texts,
          recent_clips: texts
        });
      }
    } catch {}
  }

  // Switch Deck Mode ('prompts' | 'stream')
  function switchDeckMode(mode) {
    currentDeckMode = mode;
    if (mode === 'prompts') {
      if (modeTabPrompts) modeTabPrompts.classList.add('active');
      if (modeTabStream) modeTabStream.classList.remove('active');
      if (promptsContainer) promptsContainer.style.display = 'block';
      if (streamContainer) streamContainer.style.display = 'none';
    } else {
      if (modeTabStream) modeTabStream.classList.add('active');
      if (modeTabPrompts) modeTabPrompts.classList.remove('active');
      if (promptsContainer) promptsContainer.style.display = 'none';
      if (streamContainer) streamContainer.style.display = 'block';
      renderStream();
    }
    sound.play('click');
  }

  // Render Ambient Stream Queue
  function renderStream() {
    if (!streamList) return;
    streamList.innerHTML = '';

    if (streamBadge) streamBadge.textContent = streamClips.length;
    if (promptsBadge) promptsBadge.textContent = prompts.length;

    if (streamClips.length === 0) {
      if (streamEmptyState) streamEmptyState.style.display = 'flex';
      streamList.style.display = 'none';
      updateBatchHud();
      return;
    }

    if (streamEmptyState) streamEmptyState.style.display = 'none';
    streamList.style.display = 'flex';

    streamClips.forEach((clip, index) => {
      const card = createStreamCard(clip, index);
      streamList.appendChild(card);
    });

    updateBatchHud();
  }

  function createStreamCard(clip, index) {
    const card = document.createElement('div');
    const isSelected = selectedStreamIndices.has(index);
    card.className = `stream-card ${isSelected ? 'selected' : ''}`;
    card.dataset.index = index;

    // Header
    const header = document.createElement('div');
    header.className = 'stream-card-header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'stream-card-header-left';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'stream-checkbox';
    checkbox.checked = isSelected;
    checkbox.onclick = (e) => {
      e.stopPropagation();
      toggleClipSelection(index);
    };

    if (index < 9) {
      const chordPill = document.createElement('span');
      chordPill.className = 'chord-num-pill';
      chordPill.textContent = `[${index + 1}]`;
      chordPill.title = `Instant chord: press [${index + 1}] in Omnibar to inject`;
      headerLeft.appendChild(checkbox);
      headerLeft.appendChild(chordPill);
    } else {
      headerLeft.appendChild(checkbox);
    }

    const timeMeta = document.createElement('span');
    timeMeta.className = 'stream-card-time';
    timeMeta.textContent = formatRelativeTime(clip.timestamp || Date.now());
    headerLeft.appendChild(timeMeta);

    const charBadge = document.createElement('span');
    charBadge.className = 'stream-card-chars';
    charBadge.textContent = `${clip.text.length} chars`;

    header.appendChild(headerLeft);
    header.appendChild(charBadge);

    // Body Preview
    const body = document.createElement('div');
    body.className = 'stream-card-body';
    const textPreview = document.createElement('div');
    textPreview.className = 'stream-text-preview';
    textPreview.textContent = clip.text;
    body.appendChild(textPreview);

    // Footer Actions
    const footer = document.createElement('div');
    footer.className = 'stream-card-footer';

    const insertBtn = document.createElement('button');
    insertBtn.className = 'btn-card-action btn-inject';
    insertBtn.innerHTML = `↳ Insert`;
    insertBtn.title = 'Inject into active editor tab';
    insertBtn.onclick = async (e) => {
      e.stopPropagation();
      await injectIntoActiveTab(clip.text);
      sound.play('pop');
    };

    const copyBtn = document.createElement('button');
    copyBtn.className = 'btn-card-action btn-copy-card';
    copyBtn.innerHTML = `📋 Copy`;
    copyBtn.title = 'Copy clip to system clipboard';
    copyBtn.onclick = async (e) => {
      e.stopPropagation();
      await copyToClipboard(clip.text);
      sound.play('copy');
    };

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn btn-card-del';
    delBtn.innerHTML = `🗑️`;
    delBtn.title = 'Delete clip';
    delBtn.onclick = (e) => {
      e.stopPropagation();
      deleteSingleClip(index);
    };

    const actionsGroup = document.createElement('div');
    actionsGroup.className = 'stream-actions-group';
    actionsGroup.appendChild(copyBtn);
    actionsGroup.appendChild(insertBtn);
    actionsGroup.appendChild(delBtn);

    footer.appendChild(actionsGroup);

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(footer);

    // Click anywhere on card (except buttons) to toggle selection
    card.onclick = (e) => {
      if (e.target.closest('button')) return;
      toggleClipSelection(index);
    };

    return card;
  }

  function toggleClipSelection(index) {
    if (selectedStreamIndices.has(index)) {
      selectedStreamIndices.delete(index);
    } else {
      selectedStreamIndices.add(index);
    }
    sound.play('click');
    renderStream();
  }

  function updateBatchHud() {
    if (!streamBatchHud) return;
    const count = selectedStreamIndices.size;
    if (count > 0) {
      streamBatchHud.style.display = 'flex';
      if (batchSelectedCount) {
        batchSelectedCount.textContent = `${count} ${count === 1 ? 'clip' : 'clips'} selected`;
      }
    } else {
      streamBatchHud.style.display = 'none';
    }
  }

  function deleteSingleClip(index) {
    streamClips.splice(index, 1);
    selectedStreamIndices.delete(index);
    const newSelected = new Set();
    selectedStreamIndices.forEach(idx => {
      if (idx < index) newSelected.add(idx);
      else if (idx > index) newSelected.add(idx - 1);
    });
    selectedStreamIndices = newSelected;
    saveStreamClips();
    renderStream();
    sound.play('purge');
    showToast('Clip deleted', 'info');
  }

  // Multi-Select Batch Surgery Operations
  async function mergeSelectedClips(delimiter = '\n') {
    if (selectedStreamIndices.size === 0) return;
    const sortedIndices = Array.from(selectedStreamIndices).sort((a, b) => a - b);
    const texts = sortedIndices.map(i => streamClips[i].text);
    const mergedText = texts.join(delimiter);

    const targetIdx = sortedIndices[0];
    const newClips = streamClips.filter((_, idx) => !selectedStreamIndices.has(idx));
    newClips.splice(targetIdx, 0, {
      id: crypto.randomUUID(),
      text: mergedText,
      timestamp: Date.now()
    });

    streamClips = newClips;
    selectedStreamIndices.clear();
    await saveStreamClips();
    renderStream();
    sound.play('macro');
    showToast(`Merged ${texts.length} clips!`, 'success');
  }

  async function jsonSelectedClips() {
    if (selectedStreamIndices.size === 0) return;
    const sortedIndices = Array.from(selectedStreamIndices).sort((a, b) => a - b);
    const texts = sortedIndices.map(i => streamClips[i].text);
    const jsonText = JSON.stringify(texts, null, 2);

    const targetIdx = sortedIndices[0];
    const newClips = streamClips.filter((_, idx) => !selectedStreamIndices.has(idx));
    newClips.splice(targetIdx, 0, {
      id: crypto.randomUUID(),
      text: jsonText,
      timestamp: Date.now()
    });

    streamClips = newClips;
    selectedStreamIndices.clear();
    await saveStreamClips();
    renderStream();
    sound.play('macro');
    showToast(`Merged ${texts.length} clips into JSON array!`, 'success');
  }

  async function cleanseSelectedClips() {
    if (selectedStreamIndices.size === 0) return;
    selectedStreamIndices.forEach(idx => {
      if (streamClips[idx]) {
        streamClips[idx].text = streamClips[idx].text.trim().replace(/\n{3,}/g, '\n\n');
      }
    });
    selectedStreamIndices.clear();
    await saveStreamClips();
    renderStream();
    sound.play('macro');
    showToast('Cleaned whitespace across selected clips', 'success');
  }

  async function cleanseAllStreamClips() {
    streamClips.forEach(c => {
      c.text = c.text.trim().replace(/\n{3,}/g, '\n\n');
    });
    await saveStreamClips();
    renderStream();
    sound.play('macro');
    showToast('Cleaned whitespace across entire queue', 'success');
  }

  async function batchDeleteSelectedClips() {
    if (selectedStreamIndices.size === 0) return;
    const count = selectedStreamIndices.size;
    streamClips = streamClips.filter((_, idx) => !selectedStreamIndices.has(idx));
    selectedStreamIndices.clear();
    await saveStreamClips();
    renderStream();
    sound.play('purge');
    showToast(`Deleted ${count} clips`, 'info');
  }

  function cancelBatchSelection() {
    selectedStreamIndices.clear();
    renderStream();
    sound.play('click');
  }

  // Stream Toolbar Actions
  async function grabClipboardToStream() {
    // Ask the app's helper first: it leaves out text that looks like a secret. Read the browser's
    // clipboard only when the helper is not running.
    let text = '';
    let fromHelper = false;
    let withheld = false;
    try {
      const resp = await sendMessageAsync({ action: 'GET_CLIPBOARD' });
      fromHelper = !!resp?.fromHelper;
      withheld = !!resp?.withheld;
      text = resp?.clipboard || '';
    } catch {}
    if (!fromHelper) {
      try {
        text = await navigator.clipboard.readText();
        // Without a clear no, the text is left out too, but only a clear yes is called a secret.
        const secret = (await sendMessageAsync({ action: 'LOOKS_SECRET', text }))?.secret;
        withheld = secret === true;
        if (secret !== false) text = '';
      } catch {
        text = '';
      }
    }

    if (!text || !text.trim()) {
      showToast(withheld ? 'Not added: the clipboard looks like it holds a secret' : 'Clipboard is empty', 'info');
      return;
    }

    streamClips.unshift({
      id: crypto.randomUUID(),
      text: text.trim(),
      timestamp: Date.now()
    });

    await saveStreamClips();
    renderStream();
    sound.play('pop');
    showToast('Grabbed clip to stream!', 'success');
  }

  async function popStreamHead() {
    if (streamClips.length === 0) {
      showToast('Queue is empty', 'info');
      return;
    }

    const popped = streamClips.shift();
    selectedStreamIndices.clear();
    await saveStreamClips();
    renderStream();
    await injectIntoActiveTab(popped.text);
    sound.play('pop');
  }

  async function purgeStream() {
    if (streamClips.length === 0) return;
    streamClips = [];
    selectedStreamIndices.clear();
    await saveStreamClips();
    renderStream();
    sound.play('purge');
    showToast('Volatile stream purged', 'info');
  }

  function toggleSelectAllStream() {
    if (selectedStreamIndices.size === streamClips.length) {
      selectedStreamIndices.clear();
    } else {
      selectedStreamIndices = new Set(streamClips.map((_, i) => i));
    }
    sound.play('click');
    renderStream();
  }

  // Command Deck Omnibar Logic
  function openOmnibar() {
    if (!omnibarModal) return;
    omnibarModal.style.display = 'flex';
    if (omnibarInput) omnibarInput.value = '';
    omnibarSelectedIndex = 0;
    updateOmnibarList();
    setTimeout(() => {
      if (omnibarInput) omnibarInput.focus();
    }, 50);
    sound.play('click');
  }

  function closeOmnibar() {
    if (!omnibarModal) return;
    omnibarModal.style.display = 'none';
    if (omnibarInput) omnibarInput.value = '';
    sound.play('click');
  }

  function updateOmnibarList() {
    if (!omnibarList) return;
    const q = (omnibarInput ? omnibarInput.value : '').trim().toLowerCase();
    omnibarList.innerHTML = '';
    omnibarItems = [];

    // 1. Clips (First 9 with chords)
    streamClips.slice(0, 9).forEach((clip, idx) => {
      const chord = idx + 1;
      if (!q || clip.text.toLowerCase().includes(q)) {
        omnibarItems.push({
          type: 'clip',
          chord: `${chord}`,
          title: clip.text,
          subtitle: `Ambient Clip #${chord} • ${clip.text.length} chars`,
          action: async () => {
            closeOmnibar();
            await injectIntoActiveTab(clip.text);
            sound.play('pop');
          }
        });
      }
    });

    // 2. Prompts
    prompts.forEach(p => {
      if (!q || p.text.toLowerCase().includes(q) || (p.category && p.category.toLowerCase().includes(q))) {
        omnibarItems.push({
          type: 'prompt',
          chord: p.category || 'Prompt',
          title: p.text,
          subtitle: `${p.category || 'General'} • ${extractVariables(p.text).length} variables`,
          action: async () => {
            closeOmnibar();
            handleInjectPrompt(p);
          }
        });
      }
    });

    // 3. Quick Actions
    const quickActions = [
      {
        chord: 'ACTION',
        title: '📥 Grab Clipboard to Ambient Stream',
        subtitle: 'Read active system clipboard and prepend to volatile queue',
        action: async () => {
          closeOmnibar();
          await grabClipboardToStream();
        }
      },
      {
        chord: 'ACTION',
        title: '⚡ Pop Head Clip [0]',
        subtitle: 'Pop oldest head clip and inject directly into active tab',
        action: async () => {
          closeOmnibar();
          await popStreamHead();
        }
      },
      {
        chord: 'ACTION',
        title: '🧽 Cleanse Stream Queue',
        subtitle: 'Trim whitespace and collapse consecutive empty lines across queue',
        action: () => {
          closeOmnibar();
          cleanseAllStreamClips();
        }
      },
      {
        chord: 'MACRO',
        title: '[AUTOSUBMIT] Add auto-submit token',
        subtitle: 'Appends [AUTOSUBMIT] to prompt template',
        action: () => {
          closeOmnibar();
          openEditModal();
          insertAtCursor(editPromptText, ' [AUTOSUBMIT]');
        }
      },
      {
        chord: 'MACRO',
        title: '[POPCLIP] Sequential pop token',
        subtitle: 'Appends [POPCLIP] to consume next clip in FIFO stream',
        action: () => {
          closeOmnibar();
          openEditModal();
          insertAtCursor(editPromptText, ' [POPCLIP]');
        }
      }
    ];

    quickActions.forEach(qa => {
      if (!q || qa.title.toLowerCase().includes(q) || qa.subtitle.toLowerCase().includes(q)) {
        omnibarItems.push({
          type: 'macro',
          chord: qa.chord,
          title: qa.title,
          subtitle: qa.subtitle,
          action: qa.action
        });
      }
    });

    if (omnibarItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'omnibar-empty';
      empty.textContent = 'No matching prompts, clips, or macros found.';
      omnibarList.appendChild(empty);
      return;
    }

    if (omnibarSelectedIndex >= omnibarItems.length) {
      omnibarSelectedIndex = 0;
    }

    omnibarItems.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = `omnibar-item ${index === omnibarSelectedIndex ? 'active' : ''}`;
      
      const chordEl = document.createElement('span');
      chordEl.className = `omnibar-chord-pill ${item.type === 'clip' ? 'chord-num' : ''}`;
      chordEl.textContent = item.chord;

      const infoEl = document.createElement('div');
      infoEl.className = 'omnibar-item-info';

      const titleEl = document.createElement('div');
      titleEl.className = 'omnibar-item-title';
      titleEl.textContent = item.title;

      const subEl = document.createElement('div');
      subEl.className = 'omnibar-item-sub';
      subEl.textContent = item.subtitle;

      infoEl.appendChild(titleEl);
      infoEl.appendChild(subEl);

      row.appendChild(chordEl);
      row.appendChild(infoEl);

      row.onclick = () => {
        sound.play('click');
        item.action();
      };

      omnibarList.appendChild(row);
    });

    const activeEl = omnibarList.children[omnibarSelectedIndex];
    if (activeEl && activeEl.scrollIntoView) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }

  // In-Situ Dynamic Variables in Prompt Editor
  function updateEditHolograms() {
    if (!editHologramsBar || !editHologramsChips) return;
    const text = editPromptText ? editPromptText.value : '';
    const specs = extractVariableSpecs(text);
    if (specs.length === 0) {
      editHologramsBar.style.display = 'none';
      editHologramsChips.innerHTML = '';
      return;
    }
    editHologramsBar.style.display = 'flex';
    editHologramsChips.innerHTML = '';
    specs.forEach(spec => {
      const chip = document.createElement('span');
      chip.className = 'holo-chip';
      const label = spec.name || spec.raw;
      chip.innerHTML = `<span class="holo-chip-name">${escapeHtml(label)}</span>${spec.filter ? `<span class="holo-chip-filter">${escapeHtml(spec.filter)}</span>` : ''}`;
      chip.title = `Variable: ${spec.raw} (click to jump in editor)`;
      chip.onclick = () => {
        const targetStr = `{{${spec.raw}}}`;
        const altStr = `[${spec.raw}]`;
        const idx = text.indexOf(targetStr) !== -1 ? text.indexOf(targetStr) : text.indexOf(altStr);
        if (idx !== -1) {
          editPromptText.focus();
          const matchLen = text.indexOf(targetStr) !== -1 ? targetStr.length : altStr.length;
          editPromptText.setSelectionRange(idx, idx + matchLen);
          sound.play('click');
        }
      };
      editHologramsChips.appendChild(chip);
    });
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  }

  // Setup Event Listeners
  /** Reloads the prompts and the clip stream, for changes the panel did not make itself. */
  async function reloadLibrary() {
    await loadPrompts();
    await loadStreamClips();
    renderStream();
  }

  function setupEventListeners() {
    // Save Selection runs in the background worker; the desktop app saves through its own window.
    chrome.runtime.onMessage.addListener(msg => {
      if (msg?.action === 'PROMPTS_CHANGED') reloadLibrary();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reloadLibrary();
    });
    // The panel stays visible beside a terminal or another app that saves a prompt: look when the person comes to it.
    document.documentElement.addEventListener('pointerenter', lookForChanges);
    window.addEventListener('focus', lookForChanges);
    // Deck Mode Switcher Tabs
    if (modeTabPrompts) modeTabPrompts.onclick = () => switchDeckMode('prompts');
    if (modeTabStream) modeTabStream.onclick = () => switchDeckMode('stream');

    // Sound Engine Toggle
    if (btnSoundToggle) btnSoundToggle.onclick = () => sound.toggle();

    // Command Deck Omnibar Trigger
    if (btnOmnibar) {
      btnOmnibar.onclick = () => {
        if (omnibarModal && omnibarModal.style.display !== 'none') closeOmnibar();
        else openOmnibar();
      };
    }
    if (omnibarEscBtn) omnibarEscBtn.onclick = closeOmnibar;

    if (omnibarInput) {
      omnibarInput.oninput = () => {
        omnibarSelectedIndex = 0;
        updateOmnibarList();
      };
      omnibarInput.onkeydown = (e) => {
        // Numeric Chord [1-9] for instant injection
        if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key >= '1' && e.key <= '9' && !omnibarInput.value) {
          const chordNum = parseInt(e.key, 10);
          const targetClip = streamClips[chordNum - 1];
          if (targetClip) {
            e.preventDefault();
            closeOmnibar();
            injectIntoActiveTab(targetClip.text);
            sound.play('pop');
            return;
          }
        }

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (omnibarItems.length > 0) {
            omnibarSelectedIndex = (omnibarSelectedIndex + 1) % omnibarItems.length;
            updateOmnibarList();
            sound.play('click');
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (omnibarItems.length > 0) {
            omnibarSelectedIndex = (omnibarSelectedIndex - 1 + omnibarItems.length) % omnibarItems.length;
            updateOmnibarList();
            sound.play('click');
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (omnibarItems[omnibarSelectedIndex]) {
            sound.play('click');
            omnibarItems[omnibarSelectedIndex].action();
          }
        }
      };
    }

    // Stream Toolbar Buttons
    if (btnGrabClipboard) btnGrabClipboard.onclick = grabClipboardToStream;
    if (btnPopStream) btnPopStream.onclick = popStreamHead;
    if (btnPurgeStream) btnPurgeStream.onclick = purgeStream;
    if (btnToggleSelectAll) btnToggleSelectAll.onclick = toggleSelectAllStream;

    // Batch Surgery HUD Buttons
    if (btnBatchNewline) btnBatchNewline.onclick = () => mergeSelectedClips('\n');
    if (btnBatchComma) btnBatchComma.onclick = () => mergeSelectedClips(', ');
    if (btnBatchJson) btnBatchJson.onclick = jsonSelectedClips;
    if (btnBatchCleanse) btnBatchCleanse.onclick = cleanseSelectedClips;
    if (btnBatchDelete) btnBatchDelete.onclick = batchDeleteSelectedClips;
    if (btnBatchCancel) btnBatchCancel.onclick = cancelBatchSelection;

    // In-situ Dynamic Variables in Edit Modal
    if (editPromptText) {
      editPromptText.oninput = updateEditHolograms;
    }

    // Sync Button
    btnSync.onclick = async () => {
      btnSync.style.transform = 'rotate(180deg)';
      await checkDaemonStatus();
      await loadPrompts();
      await loadStreamClips();
      renderStream();
      setTimeout(() => btnSync.style.transform = 'none', 300);
      showToast('Synchronized prompts & clips', 'success');
      sound.play('click');
    };

    // New Prompt Button
    btnNewPrompt.onclick = () => openEditModal();
    emptyCreateBtn.onclick = () => openEditModal();

    // Search Input
    searchInput.oninput = () => {
      searchQuery = searchInput.value;
      searchClearBtn.style.display = searchQuery ? 'flex' : 'none';
      renderPrompts();
    };

    searchClearBtn.onclick = () => {
      searchInput.value = '';
      searchQuery = '';
      searchClearBtn.style.display = 'none';
      searchInput.focus();
      renderPrompts();
    };

    // Category Tabs
    categoryBar.onclick = (e) => {
      const pill = e.target.closest('.cat-pill');
      if (!pill) return;
      currentCategory = pill.dataset.category;
      categoryBar.querySelectorAll('.cat-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      renderPrompts();
      sound.play('click');
    };

    // Variable Modal Buttons
    varModalClose.onclick = closeVariableModal;
    varModalCancel.onclick = closeVariableModal;

    // Edit Modal Buttons
    editModalClose.onclick = closeEditModal;
    editModalCancel.onclick = closeEditModal;
    editModalSave.onclick = savePrompt;

    // Variable Chips in Edit Modal
    document.querySelectorAll('.var-chip').forEach(chip => {
      chip.onclick = () => {
        const varText = chip.dataset.var;
        insertAtCursor(editPromptText, varText);
        updateEditHolograms();
        sound.play('click');
      };
    });

    // The page's tooltips name the Mac's key; elsewhere it is Ctrl.
    if (!/Mac/.test(navigator.platform)) {
      document.querySelectorAll('[title*="(Cmd+"]').forEach(el => { el.title = el.title.replace('(Cmd+', '(Ctrl+'); });
    }

    // Global Keyboards
    window.addEventListener('keydown', (e) => {
      // Cmd/Ctrl + K for Command Deck Omnibar
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (omnibarModal && omnibarModal.style.display !== 'none') {
          closeOmnibar();
        } else {
          openOmnibar();
        }
        return;
      }

      // Focus search with '/'
      if (e.key === '/' && document.activeElement !== searchInput && document.activeElement !== editPromptText && document.activeElement !== omnibarInput) {
        e.preventDefault();
        if (currentDeckMode === 'prompts') {
          searchInput.focus();
        } else {
          openOmnibar();
        }
      }

      // Close modal on Escape
      if (e.key === 'Escape') {
        if (omnibarModal && omnibarModal.style.display !== 'none') {
          closeOmnibar();
        } else if (variableModal.style.display !== 'none') {
          closeVariableModal();
        } else if (editModal.style.display !== 'none') {
          closeEditModal();
        } else if (sitesModal.style.display !== 'none') {
          closeSitesModal();
        } else if (deleteModal.style.display !== 'none') {
          closeDeleteModal();
        } else if (document.activeElement === searchInput) {
          searchInput.blur();
        }
      }

      // Cmd/Ctrl + N for new prompt
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n' && editModal.style.display === 'none') {
        e.preventDefault();
        openEditModal();
      }

      // Cmd/Ctrl + R for sync
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        btnSync.click();
      }
    });
  }

  // Insert text at cursor in textarea
  function insertAtCursor(textarea, text) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    textarea.value = val.substring(0, start) + text + val.substring(end);
    textarea.selectionStart = textarea.selectionEnd = start + text.length;
    textarea.focus();
  }

  // Format relative timestamp
  function formatRelativeTime(isoString) {
    if (!isoString) return 'never used';
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHr = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHr / 24);

    if (diffSec < 60) return 'used just now';
    if (diffMin < 60) return `used ${diffMin}m ago`;
    if (diffHr < 24) return `used ${diffHr}h ago`;
    if (diffDay === 1) return 'used yesterday';
    return `used ${diffDay}d ago`;
  }

  // Show Toast
  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 200);
    }, 2500);
  }

  // Promise wrapper for chrome.runtime.sendMessage
  function sendMessageAsync(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(res);
        }
      });
    });
  }

  document.getElementById('btn-export').addEventListener('click', exportPrompts);
  document.getElementById('btn-blocked-sites').addEventListener('click', openSitesModal);
  document.getElementById('sites-modal-close').addEventListener('click', closeSitesModal);
  document.getElementById('sites-form').addEventListener('submit', e => { e.preventDefault(); addSite(); });
  sitesModal.addEventListener('click', e => { if (e.target === sitesModal) closeSitesModal(); });
  document.getElementById('delete-modal-cancel').addEventListener('click', closeDeleteModal);
  document.getElementById('delete-modal-confirm').addEventListener('click', () => {
    const id = deletingId;
    closeDeleteModal();
    if (id !== null) deletePrompt(id);
  });
  deleteModal.addEventListener('click', e => { if (e.target === deleteModal) closeDeleteModal(); });

  // Launch
  init();
})();
