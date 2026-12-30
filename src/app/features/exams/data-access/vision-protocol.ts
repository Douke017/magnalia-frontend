import type { Mask } from './image-preprocessing.cpu';
import type { Reading } from './photo-identity';
import type { PhotoWarning } from './vision-regions';

export type VisionTask = { type: 'load' } | { type: 'lines' | 'detect'; image: Blob };
export type VisionRequest = VisionTask & { id: number; assets: string };
export type VisionReading = Reading & { readonly inkBand?: Mask };
export type VisionResult = { lines: VisionReading[]; warning?: PhotoWarning; hasInk: boolean };
export type VisionReply = { id: number; result: VisionResult | null };
