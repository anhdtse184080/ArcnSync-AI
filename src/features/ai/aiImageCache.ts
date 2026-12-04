import { aiApi } from './aiApi';
import type { AiAttachment } from './aiApi';
import { aiAttachmentPath } from './aiLogic';

/**
 * Blob URLs of the AI page's images, one per attachment id for as long as the page is open: the server answers
 * `Cache-Control: private, no-store`, so the browser would download every image again on each render. The page calls
 * dispose() when it closes, which frees every URL.
 */
export class AiImageCache {
  private urls = new Map<string, Promise<string>>();
  private created = new Set<string>();
  /** Bumped by dispose(): a download that started before it frees its URL instead of landing in the cache. */
  private generation = 0;

  /** The image's blob URL; errors stay ApiError (404 AI_ATTACHMENT_NOT_FOUND) and are not cached. */
  load(messageId: string, attachment: AiAttachment): Promise<string> {
    const cached = this.urls.get(attachment.id);
    if (cached) return cached;
    const generation = this.generation;
    const pending = aiApi.fetchAttachment(aiAttachmentPath(messageId, attachment)).then((blob) => {
      const url = URL.createObjectURL(blob);
      if (generation !== this.generation) {
        URL.revokeObjectURL(url);
        throw new Error('The AI page was closed.');
      }
      this.created.add(url);
      return url;
    });
    pending.catch(() => {
      if (this.urls.get(attachment.id) === pending) this.urls.delete(attachment.id);
    });
    this.urls.set(attachment.id, pending);
    return pending;
  }

  /** A photo from this device, shown at once under `id` (no download for the photo just sent). */
  adopt(id: string, file: Blob): void {
    const url = URL.createObjectURL(file);
    this.created.add(url);
    this.urls.set(id, Promise.resolve(url));
  }

  /** The server's id for a photo adopted under a temporary id. */
  alias(id: string, from: string): void {
    const url = this.urls.get(from);
    if (url && !this.urls.has(id)) this.urls.set(id, url);
  }

  /** A photo removed before it was sent: free its URL unless another id still shows it. */
  drop(id: string): void {
    const url = this.urls.get(id);
    if (!url) return;
    this.urls.delete(id);
    if ([...this.urls.values()].includes(url)) return;
    url.then((u) => { if (this.created.delete(u)) URL.revokeObjectURL(u); }, () => undefined);
  }

  dispose(): void {
    this.generation += 1;
    for (const url of this.created) URL.revokeObjectURL(url);
    this.created.clear();
    this.urls.clear();
  }
}
