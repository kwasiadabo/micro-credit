/**
 * Saving and showing files: one place for every download, PDF page drawing and printing.
 */

const KINDS = {
  pdf: ['PDF document', 'application/pdf'],
  xlsx: ['Excel workbook', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  csv: ['CSV file', 'text/csv'],
  iif: ['QuickBooks file', 'text/plain'],
  txt: ['Text file', 'text/plain'],
  xml: ['XML file', 'application/xml'],
  json: ['JSON file', 'application/json'],
  zip: ['ZIP archive', 'application/zip'],
};

/** The browser's own download, into its downloads folder (or wherever it asks). */
function plainDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Save a file. Where the browser allows it (Chrome and Edge on a computer) a Save box asks where on the
 * computer to put it; elsewhere it is an ordinary download. Resolves to false if the person cancelled.
 */
export async function saveBlob(blob, name) {
  if (typeof window.showSaveFilePicker !== 'function') {
    plainDownload(blob, name);
    return true;
  }
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  const kind = KINDS[ext];
  let handle;
  try {
    handle = await window.showSaveFilePicker({ suggestedName: name, ...(kind && { types: [{ description: kind[0], accept: { [kind[1]]: [`.${ext}`] } }] }) });
  } catch (e) {
    if (e?.name === 'AbortError') return false; // cancelled in the Save box
    plainDownload(blob, name); // not allowed here (e.g. the click was too long ago): download as usual
    return true;
  }
  const out = await handle.createWritable();
  await out.write(blob);
  await out.close();
  return true;
}

/** Whether this browser shows a PDF inside the page itself (computers do; phones and tablets don't). */
export const showsPdfInline = () => navigator.pdfViewerEnabled === true && window.matchMedia?.('(pointer: fine)').matches;

/** Draw every page of a PDF to an image with pdf.js (for phones, and for printing at the paper's own size). */
export async function renderPdfPages(blob) {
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

/** Print only the document, at its own paper size (receipts are A5). */
export function printPdfPages(pages) {
  document.getElementById('document-print')?.remove(); // the last one printed (kept until now: some browsers print after print() returns)
  const sheet = document.createElement('div');
  sheet.id = 'document-print';
  sheet.setAttribute('aria-hidden', 'true');
  for (const p of pages) {
    const img = document.createElement('img');
    img.src = p.src;
    img.alt = '';
    sheet.appendChild(img);
  }
  document.body.appendChild(sheet);
  const style = document.createElement('style');
  style.textContent = `@page { size: ${pages[0].width}pt ${pages[0].height}pt; margin: 0; }`;
  document.head.appendChild(style);
  document.body.classList.add('printing-document');
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    document.body.classList.remove('printing-document');
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1000); // browsers that print synchronously, or never fire afterprint
}
