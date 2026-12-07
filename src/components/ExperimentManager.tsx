import React, { useEffect, useState } from 'react';
import { useExperimentStore } from '../state/experimentStore';

interface ExperimentManagerProps {
  onExperimentSelect?: (experimentId: string) => void;
}

export const ExperimentManager: React.FC<ExperimentManagerProps> = ({
  onExperimentSelect,
}) => {
  const {
    experiments,
    selectedExperimentId,
    variants,
    stats,
    isLoading,
    fetchExperiments,
    createExperiment,
    selectExperiment,
    logResult,
  } = useExperimentStore();

  const [newExperimentName, setNewExperimentName] = useState('');
  const [newExperimentDescription, setNewExperimentDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [result, setResult] = useState('');

  useEffect(() => {
    fetchExperiments();
  }, []);

  const handleCreateExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExperimentName.trim()) return;

    setIsCreating(true);
    try {
      await createExperiment(
        newExperimentName.trim(),
        newExperimentDescription.trim() || undefined
      );
      setNewExperimentName('');
      setNewExperimentDescription('');
    } catch (error) {
      // Error is handled by the store
    } finally {
      setIsCreating(false);
    }
  };

  const handleExperimentSelect = async (experimentId: string) => {
    await selectExperiment(experimentId);
    onExperimentSelect?.(experimentId);
  };

  const handleLogResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVariantId || !result.trim()) return;

    try {
      await logResult(selectedVariantId, result.trim());
      setResult('');
    } catch (error) {
      // Error is handled by the store
    }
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
        <h2 className="text-lg font-medium text-primary">A/B Testing</h2>
      </div>

      <div className="p-4">
        <form onSubmit={handleCreateExperiment} className="mb-4 space-y-4">
          <div>
            <label
              htmlFor="experimentName"
              className="block text-sm font-medium text-primary"
            >
              Experiment Name
            </label>
            <input
              type="text"
              id="experimentName"
              value={newExperimentName}
              onChange={(e) => setNewExperimentName(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Enter experiment name..."
              disabled={isCreating}
            />
          </div>

          <div>
            <label
              htmlFor="experimentDescription"
              className="block text-sm font-medium text-primary"
            >
              Description (optional)
            </label>
            <textarea
              id="experimentDescription"
              value={newExperimentDescription}
              onChange={(e) => setNewExperimentDescription(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Enter experiment description..."
              rows={2}
              disabled={isCreating}
            />
          </div>

          <button
            type="submit"
            disabled={isCreating || !newExperimentName.trim()}
            className="w-full inline-flex justify-center rounded-md border border-transparent bg-primary-600 py-2 px-4 text-sm font-medium text-white shadow-sm hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Create Experiment
          </button>
        </form>

        <div className="space-y-4">
          <div className="space-y-2">
            {experiments.map((experiment) => (
              <div
                key={experiment.id}
                className={`group flex items-center justify-between px-4 py-3 rounded-md text-sm transition-colors ${
                  selectedExperimentId === experiment.id
                    ? 'bg-primary-500/10 text-primary-400'
                    : 'text-primary hover:bg-surface-elevated'
                }`}
              >
                <button
                  onClick={() => handleExperimentSelect(experiment.id)}
                  className="flex-1 text-left"
                >
                  <div className="font-medium">{experiment.name}</div>
                  {experiment.description && (
                    <div className="mt-1 text-xs text-secondary">
                      {experiment.description}
                    </div>
                  )}
                </button>
              </div>
            ))}
          </div>

          {selectedExperimentId && (
            <div className="mt-6 space-y-4">
              <h3 className="text-sm font-medium text-primary">Log Results</h3>
              <form onSubmit={handleLogResult} className="space-y-4">
                <div>
                  <label
                    htmlFor="variant"
                    className="block text-sm font-medium text-primary"
                  >
                    Select Variant
                  </label>
                  <select
                    id="variant"
                    value={selectedVariantId || ''}
                    onChange={(e) => setSelectedVariantId(e.target.value)}
                    className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    required
                  >
                    <option value="">Select a variant...</option>
                    {variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        {variant.text.length > 60 ? `${variant.text.slice(0, 59)}…` : variant.text}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="result"
                    className="block text-sm font-medium text-primary"
                  >
                    Result
                  </label>
                  <textarea
                    id="result"
                    value={result}
                    onChange={(e) => setResult(e.target.value)}
                    className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="Enter the result..."
                    rows={3}
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={!selectedVariantId || !result.trim()}
                  className="w-full inline-flex justify-center rounded-md border border-transparent bg-primary-600 py-2 px-4 text-sm font-medium text-white shadow-sm hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Log Result
                </button>
              </form>

              {stats.length > 0 && (
                <div className="mt-6">
                  <h3 className="text-sm font-medium text-primary mb-2">
                    Results Summary
                  </h3>
                  <div className="bg-canvas rounded-lg p-4 space-y-3">
                    {variants
                      .filter((variant) => stats.some(([id]) => id === variant.id))
                      .map((variant) => (
                        <section key={variant.id} aria-label={`Results for ${variant.text}`}>
                          <h4 className="text-xs font-medium text-primary truncate">{variant.text}</h4>
                          {stats
                            .filter(([id]) => id === variant.id)
                            .map(([, result, count]) => (
                              <div
                                key={result}
                                className="flex justify-between items-center py-1"
                              >
                                <span className="text-sm text-secondary">{result}</span>
                                <span className="text-sm font-medium text-primary">
                                  {count}
                                </span>
                              </div>
                            ))}
                        </section>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}; 