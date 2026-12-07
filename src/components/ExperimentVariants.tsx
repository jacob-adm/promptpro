import React, { useState } from 'react';
import { useExperimentStore } from '../state/experimentStore';

interface ExperimentVariantsProps {
  experimentId: string;
}

export const ExperimentVariants: React.FC<ExperimentVariantsProps> = ({
  experimentId,
}) => {
  const { variants, addVariant } = useExperimentStore();
  const [newVariantText, setNewVariantText] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const handleAddVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVariantText.trim()) return;

    setIsAdding(true);
    try {
      await addVariant(experimentId, newVariantText.trim());
      setNewVariantText('');
    } catch (error) {
      // Error is handled by the store
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="bg-surface border border-border-subtle rounded-lg shadow">
      <div className="p-4 border-b border-border-subtle">
        <h2 className="text-lg font-medium text-primary">Experiment Variants</h2>
      </div>

      <div className="p-4">
        <form onSubmit={handleAddVariant} className="mb-4 space-y-4">
          <div>
            <label
              htmlFor="variantText"
              className="block text-sm font-medium text-primary"
            >
              New Variant
            </label>
            <textarea
              id="variantText"
              value={newVariantText}
              onChange={(e) => setNewVariantText(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Enter variant text..."
              rows={3}
              disabled={isAdding}
            />
          </div>

          <button
            type="submit"
            disabled={isAdding || !newVariantText.trim()}
            className="w-full inline-flex justify-center rounded-md border border-transparent bg-primary-600 py-2 px-4 text-sm font-medium text-white shadow-sm hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Add Variant
          </button>
        </form>

        <div className="space-y-4">
          {variants.map((variant) => (
            <div
              key={variant.id}
              className="p-4 bg-canvas rounded-lg"
            >
              <div className="text-sm text-primary whitespace-pre-wrap">
                {variant.text}
              </div>
              <div className="mt-2 text-xs text-secondary">
                Variant ID: {variant.id}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}; 