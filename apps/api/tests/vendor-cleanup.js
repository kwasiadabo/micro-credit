/** Remove test bills, with their Paystack payments; receipts that point at them keep their number, and bills they covered are released. */
export async function dropBills(where) {
  const { VendorInvoice, VendorPayment, VendorReceipt } = await import('../src/models/index.js');
  const ids = (await VendorInvoice.findAll({ where, attributes: ['id'] })).map((b) => b.id);
  if (ids.length) {
    await VendorPayment.destroy({ where: { invoiceId: ids } });
    await VendorReceipt.update({ invoiceId: null }, { where: { invoiceId: ids } });
    await VendorInvoice.update({ coveredById: null }, { where: { coveredById: ids } });
  }
  await VendorInvoice.destroy({ where });
}

/**
 * A stand-in for Paystack (the tests never call the real one). `pay(reference)` makes a started payment succeed (or
 * `pay(reference, { status: 'failed' })` fail); verify answers like Paystack's /transaction/verify.
 */
export async function fakePaystack() {
  const { usePaystack } = await import('../src/modules/vendor/paystack.js');
  const txns = new Map();
  const fake = {
    started: [],
    initialize: async ({ reference, amount, email, callbackUrl, metadata }) => {
      fake.started.push({ reference, amount: Number(amount), email, callbackUrl, metadata });
      txns.set(reference, { status: 'ongoing', amount: Number(amount), currency: 'GHS' });
      return { authorization_url: `https://checkout.paystack.test/${reference}`, access_code: 'x', reference };
    },
    verify: async (reference) => {
      const t = txns.get(reference);
      if (!t) throw Object.assign(new Error('Transaction reference not found'), { status: 502 });
      return { id: 4099260516, reference, ...t, gateway_response: t.status === 'success' ? 'Approved' : t.status, channel: 'mobile_money', fees: Math.round(t.amount * 0.0195), paid_at: t.status === 'success' ? new Date().toISOString() : null, receipt_number: null };
    },
    pay: (reference, patch = {}) => Object.assign(txns.get(reference), { status: 'success', ...patch }),
    off: () => usePaystack(null),
  };
  usePaystack(fake);
  return fake;
}
