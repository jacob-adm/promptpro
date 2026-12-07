import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';

export interface Experiment {
  id: string;
  name: string;
  description?: string;
  created_at: string;
}

export interface ExperimentVariant {
  id: string;
  experiment_id: string;
  text: string;
  created_at: string;
}

export interface ExperimentLog {
  id: string;
  variant_id: string;
  result: string;
  created_at: string;
}

interface ExperimentStore {
  experiments: Experiment[];
  selectedExperimentId: string | null;
  variants: ExperimentVariant[];
  results: ExperimentLog[];
  /** [variantId, result, count] */
  stats: [string, string, number][];
  isLoading: boolean;
  error: string | null;
  fetchExperiments: () => Promise<void>;
  createExperiment: (name: string, description?: string) => Promise<void>;
  selectExperiment: (experimentId: string) => Promise<void>;
  addVariant: (experimentId: string, text: string) => Promise<void>;
  logResult: (variantId: string, result: string) => Promise<void>;
}

export const useExperimentStore = create<ExperimentStore>((set, get) => ({
  experiments: [],
  selectedExperimentId: null,
  variants: [],
  results: [],
  stats: [],
  isLoading: false,
  error: null,

  fetchExperiments: async () => {
    set({ isLoading: true, error: null });
    try {
      const experiments = await invoke<Experiment[]>('get_experiments');
      set({ experiments });
    } catch (error) {
      set({ error: 'Failed to fetch experiments' });
      toast.error('Failed to fetch experiments');
    } finally {
      set({ isLoading: false });
    }
  },

  createExperiment: async (name: string, description?: string) => {
    set({ isLoading: true, error: null });
    try {
      const experiment = await invoke<Experiment>('create_experiment', { input: { name, description } });
      set((state) => ({
        experiments: [...state.experiments, experiment],
      }));
      toast.success('Experiment created successfully');
    } catch (error) {
      set({ error: 'Failed to create experiment' });
      toast.error('Failed to create experiment');
    } finally {
      set({ isLoading: false });
    }
  },

  selectExperiment: async (experimentId: string) => {
    set({ isLoading: true, error: null, selectedExperimentId: experimentId });
    try {
      const [variants, results, stats] = await Promise.all([
        invoke<ExperimentVariant[]>('get_experiment_variants', { experimentId }),
        invoke<ExperimentLog[]>('get_experiment_results', { experimentId }),
        invoke<[string, string, number][]>('get_experiment_stats', { experimentId }),
      ]);
      set({ variants, results, stats });
    } catch (error) {
      set({ error: 'Failed to fetch experiment details' });
      toast.error('Failed to fetch experiment details');
    } finally {
      set({ isLoading: false });
    }
  },

  addVariant: async (experimentId: string, text: string) => {
    set({ isLoading: true, error: null });
    try {
      const variant = await invoke<ExperimentVariant>('add_variant_to_experiment', {
        experimentId,
        text,
      });
      set((state) => ({
        variants: [...state.variants, variant],
      }));
    } catch (error) {
      set({ error: 'Failed to add variant' });
      toast.error('Failed to add variant');
    } finally {
      set({ isLoading: false });
    }
  },

  logResult: async (variantId: string, result: string) => {
    set({ isLoading: true, error: null });
    try {
      await invoke('log_experiment_result', { input: { variantId, result } });
      // The backend returns nothing; reload what it stored.
      const experimentId = get().selectedExperimentId;
      const [results, stats] = await Promise.all([
        invoke<ExperimentLog[]>('get_experiment_results', { experimentId }),
        invoke<[string, string, number][]>('get_experiment_stats', { experimentId }),
      ]);
      set({ results, stats });
      toast.success('Result logged successfully');
    } catch (error) {
      set({ error: 'Failed to log result' });
      toast.error('Failed to log result');
    } finally {
      set({ isLoading: false });
    }
  },
})); 