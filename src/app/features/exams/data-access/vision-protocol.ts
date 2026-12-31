import type { Mask } from './image-preprocessing.cpu';
import type { Reading } from './photo-identity';
import type { PhotoWarning } from './vision-regions';

// A decoding score is a screening heuristic, not a calibrated probability.
export const MIN_NAME_SCORE = 80;

export type VisionTask = { type: 'load' } | { type: 'lines' | 'detect' | 'words'; image: Blob };
export type VisionRequest = VisionTask & { id: number; assets: string };
export type VisionReading = Reading & { readonly inkBand?: Mask };
export type VisionResult = {
  lines: VisionReading[];
  wordGroups?: Reading[][];
  isolatedHeader?: Mask;
  suggestedHeader?: Mask;
  warning?: PhotoWarning;
  hasInk: boolean;
};
export type VisionReply = { id: number; result: VisionResult | null };
