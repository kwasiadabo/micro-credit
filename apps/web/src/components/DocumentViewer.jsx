import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, Loader2, Printer } from 'lucide-react';
import { closeDocument, useDocument } from '../lib/docViewer.js';
import { printPdfPages, renderPdfPages, saveBlob } from '../lib/files.js';
import PdfPanel from './PdfPanel.jsx';
import { Button, Modal } from './ui.jsx';

/** The document window (mounted once at the app root): receipts, schedules, certificates and other single documents. */
export default function DocumentViewer() {
  const current = useDocument();
  const doc = current?.inline ? null : current; // reports open in the page instead (InlineDocument)
  const [state, setState] = useState({ pages: null, error: null });

  useEffect(() => {
    setState({ pages: null, error: null }); // closing (or opening another) drops the old pages
    if (!doc) return undefined;
    let live = true;
    renderPdfPages(doc.blob).then((pages) => live && setState({ pages, error: null })).catch((error) => live && setState({ pages: null, error }));
    return () => { live = false; };
  }, [doc]);

  const pages = doc ? state.pages : null;
  return (
    <Modal
      open={!!doc}
      onClose={closeDocument}
      wide
      title={doc?.title ?? ''}
      footer={doc && (
        <>
          <Button variant="secondary" icon={Download} onClick={() => saveBlob(doc.blob, doc.name)}>Download</Button>
          <Button icon={Printer} disabled={!pages} onClick={() => printPdfPages(pages)}>Print</Button>
        </>
      )}
    >
      {state.error ? (
        <p role="alert" className="py-8 text-center text-sm text-rose-700">This document could not be shown here. Use <b>Download</b> to open it on this device.</p>
      ) : !pages ? (
        <p className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" />Opening…</p>
      ) : (
        <div className="space-y-3 rounded-lg bg-slate-100 p-2 sm:p-3" data-testid="document-pages">
          {pages.map((p, i) => <img key={i} src={p.src} alt={`${doc?.title ?? 'Document'} — page ${i + 1} of ${pages.length}`} className="mx-auto block w-full max-w-2xl bg-white shadow ring-1 ring-slate-200" />)}
        </div>
      )}
    </Modal>
  );
}

/**
 * A report opened from a screen (arrears, collection sheet, customer list…): shown at the top of the page's
 * content, pushing the page down rather than covering it. Leaving the screen closes it.
 */
export function InlineDocument() {
  const current = useDocument();
  const { pathname } = useLocation();
  const here = current?.inline && current.path === pathname;
  useEffect(() => { if (current?.inline && !here) closeDocument(); }, [current, here]);
  if (!here) return null;
  return <PdfPanel key={current.openedAt} doc={current} onClose={closeDocument} />;
}
