import { describe, it, expect, vi, beforeEach } from 'vitest';
import { invoke } from '@tauri-apps/api/tauri';
import { inPasteOrder, pastePosition, useSecurityStore } from '../securityStore';

/** In-memory stand-in for the pin commands: pins live in the database, newest first. */
let dbPins: string[] = [];
/** What the read_text command finds on the clipboard. */
let clipboardText = '';
beforeEach(() => {
  dbPins = [];
  clipboardText = '';
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    const text = String(args?.text);
    if (cmd === 'pin_text') { if (!dbPins.includes(text)) dbPins.unshift(text); return true; }
    if (cmd === 'unpin_text') { const n = dbPins.length; dbPins = dbPins.filter(t => t !== text); return n - dbPins.length; }
    if (cmd === 'get_pins') return [...dbPins];
    if (cmd === 'read_text') return clipboardText;
    return undefined;
  });
  useSecurityStore.setState({ pinnedClips: [] });
});

describe('Security Store', () => {
  it('starts with an empty clip queue', async () => {
    vi.resetModules();
    const { useSecurityStore: fresh } = await import('../securityStore');
    expect(fresh.getState().clipQueue).toEqual([]);
  });

  it('scans text payloads for unencrypted secrets and credentials', () => {
    const store = useSecurityStore.getState();

    // 1. AWS Key
    const awsResult = store.scanForSecrets('Deploying with AKIAIOSFODNN7EXAMPLE key');
    expect(awsResult.length).toBeGreaterThan(0);
    expect(awsResult[0].type).toBe('AWS Access Key');

    // 2. Private Key block
    const pkResult = store.scanForSecrets('-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgk...\n-----END PRIVATE KEY-----');
    expect(pkResult.length).toBeGreaterThan(0);
    expect(pkResult[0].type).toBe('Private Key');

    // 3. Clean prompt
    const cleanResult = store.scanForSecrets('Please refactor this TypeScript interface for readability.');
    expect(cleanResult.length).toBe(0);
  });

  it('manages volatile multi-clip queue operations (add, pop, clear)', () => {
    const store = useSecurityStore.getState();

    store.clearClipQueue();
    expect(useSecurityStore.getState().clipQueue.length).toBe(0);

    store.addClipToQueue('Clip Alpha');
    store.addClipToQueue('Clip Beta');
    expect(useSecurityStore.getState().clipQueue.length).toBe(2);

    const popped = store.popClipFromQueue(); // oldest first by default
    expect(popped).toBe('Clip Alpha');
    expect(useSecurityStore.getState().clipQueue.length).toBe(1);

    store.clearClipQueue();
    expect(useSecurityStore.getState().clipQueue.length).toBe(0);
  });

  it('supports FIFO and LIFO queue modes', () => {
    const store = useSecurityStore.getState();
    store.clearClipQueue();

    store.setQueueMode('FIFO');
    expect(useSecurityStore.getState().queueMode).toBe('FIFO');

    store.addClipToQueue('First'); // queue: ['First']
    store.addClipToQueue('Second'); // queue: ['Second', 'First']

    // Oldest first (FIFO) gives the clip added first: 'First'
    const fifoPopped = store.popClipFromQueue();
    expect(fifoPopped).toBe('First');
    expect(useSecurityStore.getState().clipQueue).toEqual(['Second']);

    // Switch to newest first (LIFO)
    store.addClipToQueue('Third'); // queue: ['Third', 'Second']
    store.setQueueMode('LIFO');
    expect(useSecurityStore.getState().queueMode).toBe('LIFO');

    // Newest first gives the clip added last: 'Third'
    const lifoPopped = store.popClipFromQueue();
    expect(lifoPopped).toBe('Third');
    expect(useSecurityStore.getState().clipQueue).toEqual(['Second']);
  });

  it('pastes, in each mode, the clip pastePosition ranks first, then the rest in rank order', () => {
    for (const mode of ['FIFO', 'LIFO'] as const) {
      const store = useSecurityStore.getState();
      store.clearClipQueue();
      store.setQueueMode(mode);
      ['a', 'b', 'c', 'd'].forEach(c => store.addClipToQueue(c));
      const queue = useSecurityStore.getState().clipQueue;
      const ranked = queue.map((clip, i) => ({ clip, p: pastePosition(i, queue.length, mode) }))
        .sort((x, y) => x.p - y.p).map(x => x.clip);
      const pasted = queue.map(() => useSecurityStore.getState().popClipFromQueue());
      expect(pasted, mode).toEqual(ranked);
      expect(pasted, mode).toEqual(mode === 'FIFO' ? ['a', 'b', 'c', 'd'] : ['d', 'c', 'b', 'a']);
    }
  });

  it('selects only the given clips, so a batch delete leaves the others', () => {
    const store = useSecurityStore.getState();
    store.clearClipQueue();
    ['a', 'b', 'c'].forEach(c => store.addClipToQueue(c)); // queue: ['c', 'b', 'a']
    store.selectAllClips([2]);
    expect(useSecurityStore.getState().selectedClipIndices).toEqual([2]);
    expect(store.batchDeleteSelectedClips()).toBe(1);
    expect(useSecurityStore.getState().clipQueue).toEqual(['c', 'b']);
    store.selectAllClips();
    expect(useSecurityStore.getState().selectedClipIndices).toEqual([0, 1]);
  });

  it('manages pinned clips (stored in the database) and reordering in queue', async () => {
    const store = useSecurityStore.getState();
    store.clearClipQueue();

    // Pinning
    await store.pinClip('Persistent Secret Free Note');
    expect(useSecurityStore.getState().isClipPinned('Persistent Secret Free Note')).toBe(true);
    expect(dbPins).toEqual(['Persistent Secret Free Note']);

    await store.unpinClip('Persistent Secret Free Note');
    expect(dbPins).toEqual([]);
    expect(useSecurityStore.getState().isClipPinned('Persistent Secret Free Note')).toBe(false);

    // Reordering
    store.addClipToQueue('Item A');
    store.addClipToQueue('Item B');
    store.addClipToQueue('Item C'); // ['Item C', 'Item B', 'Item A']
    expect(useSecurityStore.getState().clipQueue).toEqual(['Item C', 'Item B', 'Item A']);

    // Move index 0 to index 2
    store.moveClip(0, 2);
    expect(useSecurityStore.getState().clipQueue).toEqual(['Item B', 'Item A', 'Item C']);

    // Update clip at index
    store.updateClipAt(1, 'Item A Updated');
    expect(useSecurityStore.getState().clipQueue[1]).toBe('Item A Updated');

    // Import queue
    store.importQueue(['Imported 1', 'Imported 2']);
    expect(useSecurityStore.getState().clipQueue[0]).toBe('Imported 1');
    expect(useSecurityStore.getState().clipQueue[1]).toBe('Imported 2');

    // Clear pinned clips
    await store.pinClip('Pin 1');
    await store.pinClip('Pin 2');
    expect(useSecurityStore.getState().pinnedClips).toEqual(['Pin 2', 'Pin 1']);
    await store.clearPinnedClips();
    expect(useSecurityStore.getState().pinnedClips.length).toBe(0);
    expect(dbPins).toEqual([]);
  });

  it('manages ArsClip removed clips recycle bin (remove, restore, delete, clear)', () => {
    const store = useSecurityStore.getState();
    store.clearClipQueue();
    store.clearRemovedClips();
    expect(useSecurityStore.getState().removedQueue.length).toBe(0);

    store.addClipToQueue('Alpha');
    store.addClipToQueue('Beta'); // ['Beta', 'Alpha']

    // Remove index 0 ('Beta')
    store.removeClipAt(0);
    expect(useSecurityStore.getState().clipQueue).toEqual(['Alpha']);
    expect(useSecurityStore.getState().removedQueue.length).toBe(1);
    expect(useSecurityStore.getState().removedQueue[0].text).toBe('Beta');

    // Restore 'Beta'
    const removedId = useSecurityStore.getState().removedQueue[0].id;
    store.restoreClip(removedId);
    expect(useSecurityStore.getState().clipQueue).toEqual(['Beta', 'Alpha']);
    expect(useSecurityStore.getState().removedQueue.length).toBe(0);

    // Clear queue moves all to recycle bin
    store.clearClipQueue();
    expect(useSecurityStore.getState().clipQueue.length).toBe(0);
    expect(useSecurityStore.getState().removedQueue.length).toBe(2);

    // Permanently delete one item
    store.permanentlyDeleteRemovedClip(0);
    expect(useSecurityStore.getState().removedQueue.length).toBe(1);

    // Purge recycle bin
    store.clearRemovedClips();
    expect(useSecurityStore.getState().removedQueue.length).toBe(0);
  });

  it('manages ArsClip scratchpad staging pad', () => {
    const store = useSecurityStore.getState();
    store.clearScratchpad();
    expect(useSecurityStore.getState().scratchpadText).toBe('');

    store.setScratchpadText('Line 1');
    expect(useSecurityStore.getState().scratchpadText).toBe('Line 1');

    store.appendToScratchpad('Line 2', '\n---\n');
    expect(useSecurityStore.getState().scratchpadText).toBe('Line 1\n---\nLine 2');

    store.clearScratchpad();
    expect(useSecurityStore.getState().scratchpadText).toBe('');
  });

  it('handles ArsClip ignored applications and media filters (UnitIgnoredClips.pas)', () => {
    const store = useSecurityStore.getState();

    // 1. Built-in and custom ignored applications
    expect(store.isApplicationIgnored('1Password')).toBe(true);
    expect(store.isApplicationIgnored('bitwarden')).toBe(true);
    expect(store.isApplicationIgnored('keepassxc')).toBe(true);
    expect(store.isApplicationIgnored('VSCode')).toBe(false);

    store.addIgnoredApplication('KeeWeb');
    expect(useSecurityStore.getState().isApplicationIgnored('keeweb')).toBe(true);

    store.removeIgnoredApplication('KeeWeb');
    expect(useSecurityStore.getState().isApplicationIgnored('keeweb')).toBe(false);

    // 2. shouldIgnoreClip by app name
    expect(store.shouldIgnoreClip('Some sensitive clip', { appName: '1Password' })).toBe(true);
    expect(store.shouldIgnoreClip('Normal clip text', { appName: 'Chrome' })).toBe(false);

    // 3. shouldIgnoreClip by media type
    store.setIgnoredMedia({ html: true, images: true });
    expect(useSecurityStore.getState().shouldIgnoreClip('<p>HTML Clip</p>', { mediaType: 'html' })).toBe(true);
    expect(useSecurityStore.getState().shouldIgnoreClip('Normal text', { mediaType: 'text' })).toBe(false);

    // Reset media
    store.setIgnoredMedia({ html: false, images: false });
    expect(useSecurityStore.getState().shouldIgnoreClip('<p>HTML Clip</p>', { mediaType: 'html' })).toBe(false);

    // 4. shouldIgnoreClip by size
    store.setMaxClipSizeBytes(100);
    const largeClip = 'x'.repeat(150);
    expect(useSecurityStore.getState().shouldIgnoreClip(largeClip)).toBe(true);
    const smallClip = 'x'.repeat(50);
    expect(useSecurityStore.getState().shouldIgnoreClip(smallClip)).toBe(false);

    // Reset max clip size
    store.setMaxClipSizeBytes(524288);

    // 5. addClipToQueue respects shouldIgnoreClip
    store.clearClipQueue();
    const addedIgnored = store.addClipToQueue('Secret text', { appName: '1Password' });
    expect(addedIgnored).toBe(false);
    expect(useSecurityStore.getState().clipQueue.length).toBe(0);

    const addedValid = store.addClipToQueue('Valid regular text', { appName: 'Sublime' });
    expect(addedValid).toBe(true);
    expect(useSecurityStore.getState().clipQueue[0]).toBe('Valid regular text');
  });

  it('performs multi-select stream batch surgery (merge newline, comma, json, delete, pin, cleanse)', async () => {
    const store = useSecurityStore.getState();
    store.clearClipQueue();
    store.clearPinnedClips();
    store.clearRemovedClips();
    store.clearSelectedClips();

    store.addClipToQueue('const alpha = 1;');
    store.addClipToQueue('const beta = 2;');
    store.addClipToQueue('const gamma = 3;');
    // Queue: ['const gamma = 3;', 'const beta = 2;', 'const alpha = 1;']
    expect(useSecurityStore.getState().clipQueue.length).toBe(3);

    // 1. Selection
    useSecurityStore.getState().toggleSelectClipIndex(0);
    useSecurityStore.getState().toggleSelectClipIndex(2);
    expect(useSecurityStore.getState().selectedClipIndices).toEqual([0, 2]);
    expect(useSecurityStore.getState().isClipSelected(0)).toBe(true);
    expect(useSecurityStore.getState().isClipSelected(1)).toBe(false);
    expect(useSecurityStore.getState().isClipSelected(2)).toBe(true);

    // Toggle off
    useSecurityStore.getState().toggleSelectClipIndex(0);
    expect(useSecurityStore.getState().selectedClipIndices).toEqual([2]);
    useSecurityStore.getState().toggleSelectClipIndex(0);

    // 2. Merge as newline
    const mergedNewline = useSecurityStore.getState().mergeSelectedClips({ mode: 'newline' });
    expect(mergedNewline).toBe('const gamma = 3;\nconst alpha = 1;');

    // 3. Merge as comma
    const mergedComma = useSecurityStore.getState().mergeSelectedClips({ mode: 'comma' });
    expect(mergedComma).toBe('const gamma = 3;, const alpha = 1;');

    // 4. Merge as JSON array
    const mergedJson = useSecurityStore.getState().mergeSelectedClips({ mode: 'json' });
    expect(JSON.parse(mergedJson)).toEqual(['const gamma = 3;', 'const alpha = 1;']);

    // 5. Merge with custom separator and push to queue
    const customMerged = useSecurityStore.getState().mergeSelectedClips({
      separator: ' --- ',
      mode: 'custom',
      pushToQueue: true
    });
    expect(customMerged).toBe('const gamma = 3; --- const alpha = 1;');
    expect(useSecurityStore.getState().clipQueue[0]).toBe('const gamma = 3; --- const alpha = 1;');

    // Reset queue for batch delete & pin tests
    store.clearClipQueue();
    store.addClipToQueue('Item 1');
    store.addClipToQueue('Item 2');
    store.addClipToQueue('Item 3');
    // Queue: ['Item 3', 'Item 2', 'Item 1']
    store.selectAllClips();
    expect(useSecurityStore.getState().selectedClipIndices).toEqual([0, 1, 2]);

    // 6. Batch Pin
    store.clearSelectedClips();
    store.toggleSelectClipIndex(0);
    store.toggleSelectClipIndex(1);
    const pinnedCount = store.batchPinSelectedClips();
    expect(pinnedCount).toBe(2);
    expect(useSecurityStore.getState().pinnedClips).toContain('Item 3');
    expect(useSecurityStore.getState().pinnedClips).toContain('Item 2');
    await vi.waitFor(() => expect(dbPins.sort()).toEqual(['Item 2', 'Item 3']));
    expect(useSecurityStore.getState().selectedClipIndices.length).toBe(0);

    // 7. Cleanse selected clips
    store.clearClipQueue();
    store.addClipToQueue('  whitespace item \n\n\n\n extra lines  ');
    store.toggleSelectClipIndex(0);
    store.cleanseSelectedClips();
    expect(useSecurityStore.getState().clipQueue[0]).toBe('whitespace item\n\nextra lines');

    // 8. Batch Delete
    store.clearSelectedClips();
    store.toggleSelectClipIndex(0);
    const deletedCount = store.batchDeleteSelectedClips();
    expect(deletedCount).toBe(1);
    expect(useSecurityStore.getState().clipQueue.length).toBe(0);
    expect(useSecurityStore.getState().removedQueue[0].text).toBe('whitespace item\n\nextra lines');
  });
});

describe('pushClipboardToQueue (Add clipboard)', () => {
  beforeEach(() => useSecurityStore.setState({ clipQueue: [] }));

  it('reads the clipboard through the backend and queues its text', async () => {
    clipboardText = '  gh pr create --fill  ';
    expect(await useSecurityStore.getState().pushClipboardToQueue()).toBe('gh pr create --fill');
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('read_text');
    expect(useSecurityStore.getState().clipQueue).toEqual(['gh pr create --fill']);
  });

  it('queues nothing when the clipboard holds no text', async () => {
    expect(await useSecurityStore.getState().pushClipboardToQueue()).toBeNull();
    expect(useSecurityStore.getState().clipQueue).toEqual([]);
  });

  it('queues nothing when the clipboard cannot be read', async () => {
    vi.mocked(invoke).mockRejectedValueOnce('clipboard unavailable');
    expect(await useSecurityStore.getState().pushClipboardToQueue()).toBeNull();
    expect(useSecurityStore.getState().clipQueue).toEqual([]);
  });

  it('never queues a secret from the clipboard', async () => {
    clipboardText = 'AKIAIOSFODNN7EXAMPLE';
    expect(await useSecurityStore.getState().pushClipboardToQueue()).toBeNull();
    expect(useSecurityStore.getState().clipQueue).toEqual([]);
  });

  it('queues given text without reading the clipboard', async () => {
    expect(await useSecurityStore.getState().pushClipboardToQueue('npm test')).toBe('npm test');
    expect(vi.mocked(invoke)).not.toHaveBeenCalledWith('read_text');
  });

  it('takes the clips a prompt used from the end that is pasted next', () => {
    const { setQueueMode, takeUsedClips } = useSecurityStore.getState();
    for (const [mode, order, left] of [['FIFO', ['a', 'b', 'c', 'a'], ['a', 'c']], ['LIFO', ['a', 'c', 'b', 'a'], ['c', 'a']]] as const) {
      setQueueMode(mode);
      useSecurityStore.setState({ clipQueue: ['a', 'c', 'b', 'a'] });
      expect(inPasteOrder(useSecurityStore.getState().clipQueue, mode)).toEqual(order);
      takeUsedClips(['a', 'b', 'not in the queue']);
      expect(useSecurityStore.getState().clipQueue).toEqual(left);
    }
    setQueueMode('FIFO');
  });

  it('adds a clip from the hotkey and says how many there are, or why it was not added', async () => {
    const { addFromHotkey } = useSecurityStore.getState();
    expect(await addFromHotkey('npm test')).toEqual({ added: true, message: 'Added to the clip queue: 1 clip.' });
    expect(await addFromHotkey('npm run lint')).toEqual({ added: true, message: 'Added to the clip queue: 2 clips.' });
    expect(await addFromHotkey('AKIAIOSFODNN7EXAMPLE')).toEqual({ added: false, message: 'Not added to the clip queue: it looks like a secret.' });
    const limit = useSecurityStore.getState().maxClipSizeBytes;
    expect((await addFromHotkey('a b '.repeat(limit / 4 + 1))).message).toBe('Not added to the clip queue: it is larger than the clip size limit.');
    expect(useSecurityStore.getState().clipQueue).toEqual(['npm run lint', 'npm test']);
  });

  it('brings a kept queue back in the same paste order, and never over clips already there', () => {
    const { setQueueMode, restoreQueue } = useSecurityStore.getState();
    for (const mode of ['FIFO', 'LIFO'] as const) {
      setQueueMode(mode);
      useSecurityStore.setState({ clipQueue: [] });
      restoreQueue(['a', 'b', 'c']);
      expect(inPasteOrder(useSecurityStore.getState().clipQueue, mode)).toEqual(['a', 'b', 'c']);
      restoreQueue(['old']);
      expect(useSecurityStore.getState().clipQueue).toHaveLength(3);
    }
    setQueueMode('FIFO');
  });
});
