import React, { useEffect, useState } from 'react';
import { useLibraryStore } from '../state/libraryStore';
import { toast } from 'react-hot-toast';

interface LibraryManagerProps {
  onLibrarySelect?: (libraryId: string) => void;
}

export const LibraryManager: React.FC<LibraryManagerProps> = ({ onLibrarySelect }) => {
  const {
    libraries,
    selectedLibraryId,
    isLoading,
    fetchLibraries,
    selectLibrary,
    createLibrary,
  } = useLibraryStore();

  const [newLibraryName, setNewLibraryName] = useState('');
  const [newLibraryDescription, setNewLibraryDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    loadLibraries();
  }, []);

  const loadLibraries = async () => {
    try {
      setIsCreating(true);
      await fetchLibraries();
    } catch (error) {
      toast.error('Failed to load libraries');
      console.error(error);
    } finally {
      setIsCreating(false);
    }
  };

  const handleCreateLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLibraryName.trim()) return;

    setIsCreating(true);
    try {
      await createLibrary(newLibraryName.trim(), newLibraryDescription.trim());
      setNewLibraryName('');
      setNewLibraryDescription('');
      toast.success('Library created successfully');
    } catch (error) {
      toast.error('Failed to create library');
      console.error(error);
    } finally {
      setIsCreating(false);
    }
  };

  const handleLibrarySelect = (libraryId: string) => {
    selectLibrary(libraryId);
    onLibrarySelect?.(libraryId);
  };


  if (isLoading) {
    return (
      <div className="animate-pulse space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 bg-surface-elevated rounded-lg" />
        ))}
      </div>
    );
  }

  return (
    <div className="bg-surface border border-border-subtle rounded-lg shadow">
      <div className="p-4 border-b border-border-subtle">
        <h2 className="text-lg font-medium text-primary">Libraries</h2>
      </div>

      <div className="p-4">
        <form onSubmit={handleCreateLibrary} className="mb-4 space-y-4">
          <div>
            <label htmlFor="libraryName" className="block text-sm font-medium text-primary">
              Library Name
            </label>
            <input
              type="text"
              id="libraryName"
              value={newLibraryName}
              onChange={(e) => setNewLibraryName(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Enter library name..."
              disabled={isCreating}
            />
          </div>

          <div>
            <label htmlFor="libraryDescription" className="block text-sm font-medium text-primary">
              Description (optional)
            </label>
            <textarea
              id="libraryDescription"
              value={newLibraryDescription}
              onChange={(e) => setNewLibraryDescription(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Enter library description..."
              rows={2}
              disabled={isCreating}
            />
          </div>

          <button
            type="submit"
            disabled={isCreating || !newLibraryName.trim()}
            className="w-full inline-flex justify-center rounded-md border border-transparent bg-primary-600 py-2 px-4 text-sm font-medium text-white shadow-sm hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Create Library
          </button>
        </form>

        <div className="space-y-2">
          {libraries.map((library) => {

            return (
              <div
                key={library.id}
                className={`group flex items-center justify-between px-4 py-3 rounded-md text-sm transition-colors ${
                  selectedLibraryId === library.id
                    ? 'bg-primary-500/10 text-primary-400'
                    : 'text-primary hover:bg-surface-elevated'
                }`}
              >
                <button
                  onClick={() => handleLibrarySelect(library.id)}
                  className="flex-1 text-left"
                >
                  <div className="font-medium">{library.name}</div>
                  {library.createdAt && (
                    <div className="mt-1 text-xs text-secondary">{library.createdAt}</div>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
}; 