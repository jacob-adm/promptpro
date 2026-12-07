import React from 'react';
import { LibraryManager } from '../components/LibraryManager';
import { LibraryPrompts } from '../components/LibraryPrompts';
import { useLibraryStore } from '../state/libraryStore';

export const LibraryPage: React.FC = () => {
  const { selectedLibraryId } = useLibraryStore();
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-primary">Library</h1>
          <p className="mt-2 text-sm text-secondary">
            Group your prompts into libraries. Libraries stay on this computer.
          </p>
        </div>

        <LibraryManager />

        {selectedLibraryId && <LibraryPrompts libraryId={selectedLibraryId} />}
      </div>
    </div>
  );
}; 