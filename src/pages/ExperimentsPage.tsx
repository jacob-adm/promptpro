import React from 'react';
import { Comparisons } from '../components/Comparisons';
import { ExperimentManager } from '../components/ExperimentManager';
import { ExperimentVariants } from '../components/ExperimentVariants';
import { useExperimentStore } from '../state/experimentStore';

export const ExperimentsPage: React.FC = () => {
  const { selectedExperimentId } = useExperimentStore();

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-primary">A/B Testing</h1>
          <p className="mt-2 text-sm text-secondary">
            Create and manage experiments to test different prompt variations.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div>
            <ExperimentManager />
          </div>
          {selectedExperimentId && (
            <div>
              <ExperimentVariants experimentId={selectedExperimentId} />
            </div>
          )}
        </div>

        <Comparisons />
      </div>
    </div>
  );
}; 