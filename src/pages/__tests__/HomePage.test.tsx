import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HomePage } from '../HomePage';
import { useContextStore } from '../../state/contextStore';

const contextMenuProps = vi.fn();
vi.mock('../../components/ContextMenu', () => ({
  ContextMenu: (props: { selectedContextId?: string }) => { contextMenuProps(props); return null; },
}));
vi.mock('../../components/PromptList', () => ({ PromptList: () => null }));
const editorProps = vi.fn();
vi.mock('../../components/PromptEditor', () => ({
  PromptEditor: (props: { promptId?: string }) => { editorProps(props); return null; },
}));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

describe('HomePage', () => {
  it('tells the context list which context is selected', () => {
    useContextStore.setState({ selectedContextId: 'ctx-client' });
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(contextMenuProps).toHaveBeenLastCalledWith(expect.objectContaining({ selectedContextId: 'ctx-client' }));
  });

  it('opens the prompt the command palette asks for', () => {
    render(<MemoryRouter initialEntries={[{ pathname: '/', state: { openPrompt: 'p-42' } }]}><HomePage /></MemoryRouter>);
    expect(editorProps).toHaveBeenLastCalledWith(expect.objectContaining({ promptId: 'p-42' }));
  });
});
