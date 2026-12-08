import { SITE_URL } from './env';
import { renderShareResultsImage } from './share-results-image';
import {
  buildShareResultsModel,
  type ShareResultsInput,
  type ShareResultsModel,
} from './share-results-model';

export const SHARE_CARD_FILENAME = 'trick-it-results.png';

export type ShareResultsOutcome = 'shared' | 'cancelled';

function buildShareText(model: ShareResultsModel): string {
  const winnerText =
    model.winners.length === 0
      ? 'We just finished a game of Trick It!'
      : model.winners.length === 1
        ? `${model.winners[0]!.name} won in ${model.roomName} with ${model.winners[0]!.score} pts!`
        : `${model.winners.map((w) => w.name).join(' & ')} tied for victory in ${model.roomName} (${model.winners[0]!.score} pts)!`;
  return `${winnerText} Play at ${SITE_URL}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'AbortError';
}

export interface PreparedShareResults {
  file: File;
  title: string;
  text: string;
}

/** Renders the 1080x1350 PNG ahead of the click: browsers only open the share sheet right after a tap. */
export async function prepareShareResults(
  input: ShareResultsInput,
  renderImage: (input: ShareResultsInput) => Promise<Blob> = renderShareResultsImage,
): Promise<PreparedShareResults> {
  const model = buildShareResultsModel(input);
  const blob = await renderImage(input);
  return {
    file: new File([blob], SHARE_CARD_FILENAME, { type: 'image/png' }),
    title: `Trick It — ${model.roomName}`,
    text: buildShareText(model),
  };
}

export function canShareResults(prepared: PreparedShareResults): boolean {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [prepared.file] });
  } catch {
    return false;
  }
}

/** Opens the system share sheet. Rejects when the browser refuses; `'cancelled'` when the player dismisses it. */
export async function shareResults(prepared: PreparedShareResults): Promise<ShareResultsOutcome> {
  try {
    await navigator.share({ files: [prepared.file], title: prepared.title, text: prepared.text });
    return 'shared';
  } catch (err) {
    if (isAbortError(err)) return 'cancelled';
    throw err;
  }
}

export function canCopyResultsImage(): boolean {
  return typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
}

// Pasting the image is how it reaches apps the system share sheet does not list, like Discord on Windows.
export function copyResultsImage(prepared: PreparedShareResults): Promise<void> {
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': prepared.file })]);
}

export function downloadResults(prepared: PreparedShareResults): void {
  downloadBlob(prepared.file, SHARE_CARD_FILENAME);
}
