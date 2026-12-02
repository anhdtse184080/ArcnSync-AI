import type { ReactNode } from 'react';
import { Button, Modal } from '@/components/ui';
import { t } from '@/i18n';
import { LazyGlbPreview } from './LazyGlbPreview';
import { modelLoader } from './modelLoader';

/** One .glb in a large modal: orbit, zoom, reset view. `note` sits above the canvas (e.g. "sample model"). */
export function ModelViewerDialog({ title, path, note, onClose }: {
  title: string;
  path: string;
  note?: ReactNode;
  onClose: () => void;
}) {
  return (
    <Modal
      title={title}
      size="lg"
      onClose={onClose}
      footer={<Button variant="primary" onClick={onClose}>{t('common.close')}</Button>}
    >
      {note && <p className="mb-3 rounded-lg bg-muted px-3 py-2 text-[13px] text-ink-2">{note}</p>}
      <LazyGlbPreview modelKey={path} load={modelLoader(path)} />
    </Modal>
  );
}
