(() => {
  // Prevent duplicate script injection
  if (window.__PROMPTPRO_CONTENT_INITIALIZED__) return;
  window.__PROMPTPRO_CONTENT_INITIALIZED__ = true;

  let lastFocusedEditor = null;
  let toastRoot = null;
  let pickerFrame = null;
  let pageContext = null;

  // Track currently active / focused editor element
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (isEditable(el)) {
      lastFocusedEditor = el;
    }
  }, true);

  function isEditable(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email)$/i.test(el.type))) {
      return true;
    }
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.getAttribute('role') === 'textbox') {
      return true;
    }
    if (el.closest?.('[contenteditable="true"], .ProseMirror, [data-slate-editor="true"], .monaco-editor')) {
      return true;
    }
    return false;
  }

  function getTargetEditor() {
    if (lastFocusedEditor && document.contains(lastFocusedEditor)) {
      return lastFocusedEditor;
    }
    const active = document.activeElement;
    if (isEditable(active)) return active;

    // Search common web LLM selectors
    const candidates = [
      'div.ProseMirror[contenteditable="true"]',      // ChatGPT
      'div[data-slate-editor="true"]',               // Claude
      'div[data-lexical-editor="true"]',             // Gemini
      'textarea[placeholder*="Ask"]',                // Perplexity / Copilot
      'textarea',
      '[contenteditable="true"]'
    ];
    for (const sel of candidates) {
      const found = document.querySelector(sel);
      if (found && found.offsetParent !== null) return found;
    }
    return null;
  }

  // Reliable, non-destructive text injection for all editor types
  async function injectTextIntoElement(editor, text, autoSubmit = false, mimic = false, mimicDelay = 15) {
    if (!editor) {
      showToast('No active editor field found to insert prompt.');
      return false;
    }

    editor.focus();

    // Mimic typing cadence emulation
    if (mimic) {
      showToast('Simulating typing cadence (Mimic mode)...');
      for (const char of text) {
        if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
          const start = editor.selectionStart ?? editor.value.length;
          const end = editor.selectionEnd ?? editor.value.length;
          const before = editor.value.substring(0, start);
          const after = editor.value.substring(end);
          editor.value = before + char + after;
          editor.selectionStart = start + 1;
          editor.selectionEnd = start + 1;
          editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: char }));
        } else {
          document.execCommand('insertText', false, char);
        }
        if (mimicDelay > 0) {
          await new Promise(r => setTimeout(r, mimicDelay));
        }
      }
      showToast(autoSubmit ? 'Prompt injected (auto-submitting)...' : 'Prompt injected successfully!');
      if (autoSubmit) {
        setTimeout(() => triggerAutoSubmit(editor), 120);
      }
      return true;
    }

    // Standard fast injection
    // Case 1: Standard input / textarea
    if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
      const start = editor.selectionStart ?? editor.value.length;
      const end = editor.selectionEnd ?? editor.value.length;
      const before = editor.value.substring(0, start);
      const after = editor.value.substring(end);

      // Attempt execCommand first to preserve native undo stack
      const success = document.execCommand('insertText', false, text);
      if (!success || editor.value.substring(start, start + text.length) !== text) {
        // Fallback to value property descriptor setter
        const proto = editor.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setVal = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setVal) {
          setVal.call(editor, before + text + after);
        } else {
          editor.value = before + text + after;
        }

        const newPos = start + text.length;
        editor.selectionStart = newPos;
        editor.selectionEnd = newPos;

        editor.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: text }));
        editor.dispatchEvent(new Event('change', { bubbles: true }));
      }
      showToast(autoSubmit ? 'Prompt injected (auto-submitting)...' : 'Prompt injected successfully!');
      if (autoSubmit) {
        setTimeout(() => triggerAutoSubmit(editor), 120);
      }
      return true;
    }

    // Case 2: Rich text ContentEditable (ChatGPT ProseMirror, Claude Slate, Gemini Lexical)
    let sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }

    // Try document.execCommand('insertText') which ProseMirror and Slate listen to
    const inserted = document.execCommand('insertText', false, text);
    if (!inserted) {
      // Fallback: Dispatch InputEvents directly
      const beforeEvent = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text
      });
      const allowed = editor.dispatchEvent(beforeEvent);
      if (allowed && sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const textNode = document.createTextNode(text);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.setEndAfter(textNode);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      editor.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: false,
        inputType: 'insertText',
        data: text
      }));
    }

    showToast(autoSubmit ? 'Prompt injected (auto-submitting)...' : 'Prompt injected successfully!');
    if (autoSubmit) {
      setTimeout(() => triggerAutoSubmit(editor), 120);
    }
    return true;
  }

  // Auto-Submit trigger for Web LLMs (ChatGPT, Claude, Gemini, Perplexity)
  function triggerAutoSubmit(editor) {
    const submitSelectors = [
      // ChatGPT
      'button[data-testid="send-button"]',
      'button[data-testid="fruitjuice-send-button"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label="Send message"]',
      // Claude
      'button[aria-label="Send Message"]',
      'button[aria-label="Send prompt"]',
      // Gemini
      'button.send-button',
      'button[aria-label="Send message"]',
      'button[aria-label*="Send"]',
      // Perplexity
      'button[aria-label="Submit"]',
      // Generic forms
      'form button[type="submit"]',
      'button[type="submit"]'
    ];

    for (const sel of submitSelectors) {
      const btn = document.querySelector(sel);
      if (btn && !btn.disabled && btn.offsetParent !== null) {
        btn.click();
        showToast('Prompt auto-submitted!');
        return;
      }
    }

    // Keyboard Enter fallback
    if (editor) {
      const evOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      editor.dispatchEvent(new KeyboardEvent('keydown', evOpts));
      editor.dispatchEvent(new KeyboardEvent('keypress', evOpts));
      editor.dispatchEvent(new KeyboardEvent('keyup', evOpts));
      showToast('Prompt auto-submitted (Enter key)!');
    }
  }
  // Toasts: short status text in a closed shadow root, so page styles cannot reach it.
  const TOAST_CSS = `
      .promptpro-toast {
        position: fixed;
        bottom: 24px;
        right: 24px;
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

  function showToast(message) {
    if (!toastRoot) {
      const host = document.createElement('div');
      host.style.all = 'initial';
      document.documentElement.appendChild(host);
      toastRoot = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = TOAST_CSS;
      toastRoot.appendChild(style);
    }
    let toast = toastRoot.querySelector('.promptpro-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'promptpro-toast';
      toast.setAttribute('role', 'status');
      toastRoot.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    setTimeout(() => {
      toast.classList.remove('visible');
    }, 2800);
  }

  // The picker is an extension page in a frame over this page. The page cannot read inside it, so
  // prompts and clipboard text never enter this page's DOM; only the text the user inserts does.
  // `token` proves to the background script that the user opened this picker. It goes to the frame in a message only
  // the extension's own page can receive, so the web page, which can read the frame's address, never sees it.
  function showPicker(token) {
    if (pickerFrame || !token) return;
    pageContext = {
      selection: window.getSelection()?.toString().trim() || '',
      page_url: window.location.href,
      page_title: document.title,
      active_domain: window.location.hostname
    };
    const frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL('picker/picker.html');
    frame.title = 'PromptPro';
    frame.style.all = 'initial';
    Object.assign(frame.style, {
      position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh', border: '0',
      zIndex: '2147483647', background: 'transparent', colorScheme: 'normal'
    });
    frame.addEventListener('load', () => {
      frame.contentWindow?.postMessage({ token }, chrome.runtime.getURL(''));
    });
    // Beside the body, not in it: the page's own effects and top-most widgets there cannot fade or cover the picker.
    document.documentElement.appendChild(frame);
    pickerFrame = frame;
    frame.focus();
  }

  function hidePicker() {
    if (!pickerFrame) return;
    pickerFrame.remove();
    pickerFrame = null;
    pageContext = null;
    lastFocusedEditor?.focus?.();
  }

  function togglePicker(token) {
    if (pickerFrame) hidePicker();
    else showPicker(token);
  }

  // Whether the page still shows the picker. picker.js asks Chrome for more; this is all Firefox can tell.
  function pickerIsShown() {
    if (document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) !== pickerFrame) return false;
    return [pickerFrame, document.documentElement].every(el => {
      const { opacity, filter, visibility, clipPath } = getComputedStyle(el);
      return Number(opacity || 1) === 1 && (filter || 'none') === 'none' && (clipPath || 'none') === 'none' && visibility !== 'hidden';
    });
  }

  function finishPicker(result) {
    const shown = pickerIsShown();
    hidePicker();
    if (!shown) {
      showToast('Nothing inserted: this page hides or covers PromptPro. Use the side panel here.');
      return;
    }
    const resolved = String(result?.resolved || '');
    if (result?.clipboardOnly) {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(resolved).then(() => {
          showToast('Copied to clipboard (Clipboard Only mode)');
        }).catch(() => {
          showToast('Failed to copy to clipboard');
        });
      } else {
        showToast('Clipboard API unavailable in this context');
      }
      return;
    }
    const target = getTargetEditor();
    injectTextIntoElement(target, resolved, !!result?.autoSubmit, !!result?.mimic, result?.mimicDelay || 15);
  }

  // Listen to background messages
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'PING') {
      sendResponse({ pong: true });
    } else if (message.action === 'TOGGLE_PICKER') {
      togglePicker(message.token);
      sendResponse({ success: true });
    } else if (message.action === 'INJECT_TEXT') {
      // Answer once the text is in the box (the insert is asynchronous), and say so when it is not.
      const target = getTargetEditor();
      injectTextIntoElement(target, message.text, !!message.auto_submit)
        .then(ok => sendResponse(ok === true ? { success: true } : { success: false, error: 'No text box to insert into' }))
        .catch(e => sendResponse({ success: false, error: String(e && e.message || e) }));
    } else if (/^(GET_PAGE_CONTEXT|PICKER_)/.test(message.action) && !pickerFrame) {
      sendResponse({ success: false, error: 'No picker is open here' });
    } else if (message.action === 'GET_PAGE_CONTEXT') {
      sendResponse(pageContext);
    } else if (message.action === 'PICKER_CLOSE') {
      hidePicker();
      sendResponse({ success: true });
    } else if (message.action === 'PICKER_RESULT') {
      finishPicker(message);
      sendResponse({ success: true });
    } else if (message.action === 'SHOW_TOAST') {
      showToast(message.message);
      sendResponse({ success: true });
    }
    return true;
  });
})();
