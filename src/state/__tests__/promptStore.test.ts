import { describe, it, expect, beforeEach, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/tauri';
import { usePromptStore } from '../promptStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockInvoke = vi.mocked(invoke);
const backendDown = () => mockInvoke.mockRejectedValue(new Error('backend unavailable'));

describe('Prompt Store Hierarchical Categories & Tags (ArsClip Groups Port)', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockInvoke.mockResolvedValue(undefined);
    usePromptStore.setState({
      prompts: [
        {
          id: 'test-1',
          user_id: 'user-1',
          text: 'Code review template #security',
          category: 'Coding/TypeScript',
          context_id: 'ctx-1',
          tags: ['security', 'review'],
          is_favorite: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'test-2',
          user_id: 'user-1',
          text: 'Refactoring template #doctrine',
          category: 'Coding/Rust',
          context_id: 'ctx-1',
          tags: ['doctrine'],
          is_favorite: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: 'test-3',
          user_id: 'user-1',
          text: 'Email outreach snippet',
          category: 'Writing/Email',
          context_id: 'ctx-2',
          tags: ['outreach'],
          is_favorite: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
      ],
      selectedPrompt: null,
      selectedVersionId: null,
      isLoading: false,
      error: null,
    });
  });

  it('moves a prompt to a new category (ArsClip MovePermanentClip)', async () => {
    const store = usePromptStore.getState();
    await store.moveCategory('test-1', 'Coding/Frontend');

    const updated = usePromptStore.getState().prompts.find(p => p.id === 'test-1');
    expect(updated?.category).toBe('Coding/Frontend');
  });

  it('renames a root category and cascades to all child subcategories', async () => {
    const store = usePromptStore.getState();
    await store.renameCategory('Coding', 'Engineering');

    const prompts = usePromptStore.getState().prompts;
    const p1 = prompts.find(p => p.id === 'test-1');
    const p2 = prompts.find(p => p.id === 'test-2');
    const p3 = prompts.find(p => p.id === 'test-3');

    expect(p1?.category).toBe('Engineering/TypeScript');
    expect(p2?.category).toBe('Engineering/Rust');
    expect(p3?.category).toBe('Writing/Email'); // unaffected
  });

  it('renames a specific subcategory', async () => {
    const store = usePromptStore.getState();
    await store.renameCategory('Writing/Email', 'Communication/Drafts');

    const prompts = usePromptStore.getState().prompts;
    const p3 = prompts.find(p => p.id === 'test-3');
    expect(p3?.category).toBe('Communication/Drafts');
  });

  it('updates prompt tags', async () => {
    const store = usePromptStore.getState();
    await store.setPromptTags('test-2', ['doctrine', 'rust', 'performance']);

    const p2 = usePromptStore.getState().prompts.find(p => p.id === 'test-2');
    expect(p2?.tags).toEqual(['doctrine', 'rust', 'performance']);
  });

  it('adds the prompt the backend returns on create', async () => {
    const saved = { id: 'db-9', user_id: 'u', text: 'New DevOps prompt', category: 'Infrastructure/Kubernetes',
      context_id: 'ctx-infra', tags: ['k8s'], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    mockInvoke.mockResolvedValue(saved);
    await usePromptStore.getState().createPrompt({ text: 'New DevOps prompt', category: 'Infrastructure/Kubernetes', contextId: 'ctx-infra' });

    expect(mockInvoke).toHaveBeenCalledWith('create_prompt', expect.anything());
    expect(usePromptStore.getState().prompts.find(p => p.id === 'db-9')).toEqual(saved);
  });

  it('persists every prompt touched by a category rename', async () => {
    await usePromptStore.getState().renameCategory('Coding', 'Engineering');

    expect(mockInvoke).toHaveBeenCalledWith('update_prompt', { input: { id: 'test-1', category: 'Engineering/TypeScript' } });
    expect(mockInvoke).toHaveBeenCalledWith('update_prompt', { input: { id: 'test-2', category: 'Engineering/Rust' } });
    expect(mockInvoke).toHaveBeenCalledTimes(2);
  });
});

describe('Prompt Store when the backend fails (no fake success)', () => {
  const before = () => structuredClone(usePromptStore.getState().prompts);

  beforeEach(() => {
    mockInvoke.mockReset();
    usePromptStore.setState({
      prompts: [
        { id: 'a', user_id: 'u', text: 'A', category: 'Coding/Rust', context_id: 'c', tags: ['x'],
          is_favorite: false, created_at: new Date(0).toISOString(), updated_at: new Date(0).toISOString() },
        { id: 'b', user_id: 'u', text: 'B', category: 'Coding/Go', context_id: 'c', tags: [],
          is_favorite: false, created_at: new Date(0).toISOString(), updated_at: new Date(0).toISOString() },
      ],
      error: null,
    });
  });

  it.each([
    ['createPrompt', () => usePromptStore.getState().createPrompt({ text: 'X', category: 'General', contextId: 'c' })],
    ['updatePrompt', () => usePromptStore.getState().updatePrompt({ id: 'a', text: 'changed' })],
    ['deletePrompt', () => usePromptStore.getState().deletePrompt('a')],
    ['toggleFavorite', () => usePromptStore.getState().toggleFavorite('a')],
    ['moveCategory', () => usePromptStore.getState().moveCategory('a', 'Other')],
    ['setPromptTags', () => usePromptStore.getState().setPromptTags('a', ['y'])],
    ['renameCategory', () => usePromptStore.getState().renameCategory('Coding', 'Eng')],
  ])('%s rejects, leaves prompts unchanged and records an error', async (_name, act) => {
    backendDown();
    const snapshot = before();

    await expect(act()).rejects.toThrow();

    expect(usePromptStore.getState().prompts).toEqual(snapshot);
    expect(usePromptStore.getState().error).toBeTruthy();
  });

  it('a partial rename keeps only the saved prompts renamed', async () => {
    mockInvoke.mockImplementation(async (_cmd, args) => {
      if ((args as { input: { id: string } }).input.id === 'b') throw new Error('disk full');
    });

    await expect(usePromptStore.getState().renameCategory('Coding', 'Eng')).rejects.toThrow();

    const cats = Object.fromEntries(usePromptStore.getState().prompts.map(p => [p.id, p.category]));
    expect(cats).toEqual({ a: 'Eng/Rust', b: 'Coding/Go' });
  });
});

describe('refreshPrompts', () => {
  beforeEach(() => { mockInvoke.mockReset() });

  it('replaces the list without showing the loading state', async () => {
    const fresh = [{ id: 'from-extension', text: 'Saved in the browser' }];
    mockInvoke.mockResolvedValue(fresh);
    usePromptStore.setState({ prompts: [], isLoading: false });
    const pending = usePromptStore.getState().refreshPrompts();
    expect(usePromptStore.getState().isLoading).toBe(false);
    await pending;
    expect(mockInvoke).toHaveBeenCalledWith('get_prompts');
    expect(usePromptStore.getState().prompts).toEqual(fresh);
  });

  it('keeps the current list when the backend fails', async () => {
    const kept = [{ id: 'kept', text: 'Still here' }];
    usePromptStore.setState({ prompts: kept as never, error: null });
    backendDown();
    await usePromptStore.getState().refreshPrompts();
    expect(usePromptStore.getState().prompts).toEqual(kept);
    expect(usePromptStore.getState().error).toBeNull();
  });
});
