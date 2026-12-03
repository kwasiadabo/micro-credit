import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Loader2, Printer } from 'lucide-react';
import { closeDocument, useDocument } from '../lib/docViewer.js';
import { Button, Modal } from './ui.jsx';

/** Draw every page of a PDF to an image with pdf.js (phones cannot show a PDF inside a page). */
async function renderPages(blob) {
  const [{ getDocument, GlobalWorkerOptions }, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  GlobalWorkerOptions.workerSrc = worker.default;
  const pdf = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  try {
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 }); // PDF points
      const viewport = page.getViewport({ scale: Math.min(3, 1600 / base.width) }); // sharp on screen and paper
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
      pages.push({ src: canvas.toDataURL('image/png'), width: base.width, height: base.height });
      page.cleanup();
    }
  } finally {
    pdf.destroy();
  }
  return pages;
}

function download(doc) {
  const url = URL.createObjectURL(doc.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = doc.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Print only the document, at its own paper size (receipts are A5). */
function print(pages) {
  const style = document.createElement('style');
  style.textContent = `@page { size: ${pages[0].width}pt ${pages[0].height}pt; margin: 0; }`;
  document.head.appendChild(style);
  document.body.classList.add('printing-document');
  const done = () => {
    document.body.classList.remove('printing-document');
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1000); // browsers that print synchronously, or never fire afterprint
}

/** The one document viewer (mounted once at the app root): receipts, schedules and reports open here. */
export default function DocumentViewer() {
  const doc = useDocument();
  const [state, setState] = useState({ pages: null, error: null });

  useEffect(() => {
    setState({ pages: null, error: null }); // closing (or opening another) drops the old pages
    if (!doc) return undefined;
    let live = true;
    renderPages(doc.blob).then((pages) => live && setState({ pages, error: null })).catch((error) => live && setState({ pages: null, error }));
    return () => { live = false; };
  }, [doc]);

  const pages = doc ? state.pages : null;
  return (
    <>
      <Modal
        open={!!doc}
        onClose={closeDocument}
        wide
        title={doc?.title ?? ''}
        footer={doc && (
          <>
            <Button variant="secondary" icon={Download} onClick={() => download(doc)}>Download</Button>
            <Button icon={Printer} disabled={!pages} onClick={() => print(pages)}>Print</Button>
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
      {pages && createPortal(
        <div id="document-print" aria-hidden="true">
          {pages.map((p, i) => <img key={i} src={p.src} alt="" />)}
        </div>,
        document.body,
      )}
    </>
  );
}
