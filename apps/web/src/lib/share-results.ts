import { SITE_URL } from './env';
import { renderShareResultsImage } from './share-results-image';
import {
  buildShareResultsModel,
  type ShareResultsInput,
  type ShareResultsModel,
} from './share-results-model';

export const SHARE_CARD_FILENAME = 'trick-it-results.png';

export type ShareResultsOutcome = 'shared' | 'downloaded' | 'cancelled';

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

// Desktop share sheets (Windows, macOS) offer few targets, so computers get the file instead.
function isTouchDevice(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

function canShareFile(file: File): boolean {
  if (
    !isTouchDevice() ||
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/**
 * Opens the native share sheet with the prepared PNG on touch devices, or downloads it on
 * computers and when file sharing is unsupported or refused. Returns `'cancelled'` when the user dismisses the share sheet.
 */
export async function shareOrDownloadResults(
  prepared: PreparedShareResults,
  download: (blob: Blob, filename: string) => void = downloadBlob,
): Promise<ShareResultsOutcome> {
  if (canShareFile(prepared.file)) {
    try {
      await navigator.share({
        files: [prepared.file],
        title: prepared.title,
        text: prepared.text,
      });
      return 'shared';
    } catch (err) {
      if (isAbortError(err)) {
        return 'cancelled';
      }
    }
  }

  download(prepared.file, SHARE_CARD_FILENAME);
  return 'downloaded';
}
