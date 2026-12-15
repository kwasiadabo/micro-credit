import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Printer, X } from 'lucide-react';
import { printPdfPages, renderPdfPages, saveBlob, showsPdfInline } from '../lib/files.js';
import { Button } from './ui.jsx';

/**
 * A PDF shown in the page itself, in the flow of the page: it never covers the menu, the filters or any
 * button. On a computer the browser's own PDF viewer shows it in a frame (zoom, find, page through); on a
 * phone, which can't show a PDF in a frame, its pages are drawn as pictures.
 * The frame is sized to end above the Ask Sikaba button when the panel is scrolled to the top.
 */
export default function PdfPanel({ doc, loading = false, error = null, onClose }) {
  const ref = useRef(null);
  const [inline] = useState(showsPdfInline);
  const [url, setUrl] = useState(null);
  const [pages, setPages] = useState({ list: null, error: null });
  const [printing, setPrinting] = useState(false);
  const blob = doc?.blob;

  // Bring the panel into view when it opens out of sight (e.g. from further down the page).
  useEffect(() => {
    const top = ref.current?.getBoundingClientRect().top;
    if (top != null && (top < 0 || top > window.innerHeight * 0.6)) ref.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (!blob) return undefined;
    if (inline) {
      const u = URL.createObjectURL(blob);
      setUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    let live = true;
    setPages({ list: null, error: null });
    renderPdfPages(blob).then((list) => live && setPages({ list, error: null })).catch((e) => live && setPages({ list: null, error: e }));
    return () => { live = false; };
  }, [blob, inline]);

  const print = async () => {
    setPrinting(true);
    try { printPdfPages(pages.list ?? await renderPdfPages(blob)); } finally { setPrinting(false); }
  };
  const failed = error ?? pages.error;
  const busy = loading || (!failed && (inline ? !url : !pages.list));

  return (
    <section ref={ref} aria-label={doc?.title ?? 'PDF'} className="card mb-4 scroll-mt-20 overflow-hidden print:hidden lg:scroll-mt-24">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <FileText className="size-4 shrink-0 text-slate-400" />
        <h2 className="min-w-0 flex-1 basis-[calc(100%-2rem)] truncate text-sm font-semibold text-slate-800 sm:basis-auto">{doc?.title ?? 'PDF'}</h2>
        {loading && doc && <Loader2 className="size-4 animate-spin text-slate-400" aria-label="Updating" />}
        <span className="flex-1 sm:hidden" />
        <Button size="sm" variant="secondary" icon={Download} disabled={!blob} onClick={() => saveBlob(blob, doc.name)}>Download</Button>
        <Button size="sm" variant="secondary" icon={Printer} disabled={!blob} loading={printing} onClick={print}>Print</Button>
        <Button size="sm" variant="ghost" icon={X} onClick={onClose} aria-label="Close PDF">Close</Button>
      </header>
      {failed ? (
        <p role="alert" className="px-4 py-10 text-center text-sm text-rose-700">{error ? error.message : <>This document could not be shown here. Use <b>Download</b> to open it on this device.</>}</p>
      ) : busy && !url && !pages.list ? (
        <p className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" />Opening…</p>
      ) : inline ? (
        <iframe title={doc.title} src={`${url}#view=FitH&navpanes=0`} className="block h-[calc(100dvh-17rem)] min-h-[24rem] w-full bg-slate-100 lg:h-[calc(100dvh-14rem)]" data-testid="document-frame" />
      ) : (
        <div className="space-y-3 bg-slate-100 p-2 sm:p-3" data-testid="document-pages">
          {pages.list.map((p, i) => <img key={i} src={p.src} alt={`${doc.title} — page ${i + 1} of ${pages.list.length}`} className="mx-auto block w-full max-w-3xl bg-white shadow ring-1 ring-slate-200" />)}
        </div>
      )}
    </section>
  );
}
