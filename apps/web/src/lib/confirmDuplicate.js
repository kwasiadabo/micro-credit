/**
 * "This looks like a payment already recorded": asks whether to record it as well. A native <dialog> opened on top of
 * any open form (forms are dialogs too, and everything outside them can't be clicked), so it works from anywhere.
 * Resolves true only for the "yes" button ("Record it as well"; the server may word it otherwise, e.g. "Save anyway").
 */
export function askRecordAgain(message, { title = 'This looks like a payment already recorded', yes = 'Record it as well', no = "Don't record it" } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'm-auto w-[min(92vw,28rem)] rounded-xl p-0 shadow-2xl ring-1 ring-slate-200 backdrop:bg-slate-900/40';
    d.innerHTML = `
      <div class="p-5">
        <p class="text-base font-semibold text-amber-800"></p>
        <p class="mt-2 text-sm text-slate-700"></p>
      </div>
      <div class="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
        <button type="button" data-a="no" class="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-800"></button>
        <button type="button" data-a="yes" class="rounded-lg px-3.5 py-2 text-sm font-medium text-amber-800 ring-1 ring-amber-300 hover:bg-amber-50"></button>
      </div>`;
    d.querySelector('p.text-sm').textContent = message; // text only, never markup
    d.querySelector('p.text-base').textContent = title;
    d.querySelector('[data-a="no"]').textContent = no;
    d.querySelector('[data-a="yes"]').textContent = yes;
    const done = (yes) => { d.close(); d.remove(); resolve(yes); };
    d.addEventListener('click', (e) => { const a = e.target.closest('button')?.dataset.a; if (a) done(a === 'yes'); });
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    document.body.appendChild(d);
    d.showModal();
    d.querySelector('[data-a="no"]').focus(); // the safe choice is the default
  });
}
