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

export interface ShareOrDownloadDeps {
  renderImage?: (input: ShareResultsInput) => Promise<Blob>;
  download?: (blob: Blob, filename: string) => void;
}

/**
 * Generates the 1080x1350 PNG and shares it via the Web Share API when file sharing
 * is supported, falling back to a direct PNG download on any non-AbortError failure.
 * Returns `'cancelled'` silently when the user dismisses the native share sheet (`AbortError`).
 */
export async function shareOrDownloadGameResults(
  input: ShareResultsInput,
  deps: ShareOrDownloadDeps = {},
): Promise<ShareResultsOutcome> {
  const model = buildShareResultsModel(input);
  const render = deps.renderImage ?? renderShareResultsImage;
  const download = deps.download ?? downloadBlob;
  const blob = await render(input);

  const supportsFileShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function';

  if (supportsFileShare) {
    const file = new File([blob], SHARE_CARD_FILENAME, { type: 'image/png' });
    let canShareFiles = false;
    try {
      canShareFiles = navigator.canShare({ files: [file] });
    } catch {
      canShareFiles = false;
    }

    if (canShareFiles) {
      try {
        await navigator.share({
          files: [file],
          title: `Trick It — ${model.roomName}`,
          text: buildShareText(model),
        });
        return 'shared';
      } catch (err) {
        if (isAbortError(err)) {
          return 'cancelled';
        }
        // Any non-user-cancellation share error falls through to direct PNG download.
      }
    }
  }

  download(blob, SHARE_CARD_FILENAME);
  return 'downloaded';
}
