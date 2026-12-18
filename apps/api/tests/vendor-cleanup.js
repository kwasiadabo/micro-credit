/** Remove test bills: receipts that point at them keep their number (no bill), and bills they covered are released. */
export async function dropBills(where) {
  const { VendorInvoice, VendorReceipt } = await import('../src/models/index.js');
  const ids = (await VendorInvoice.findAll({ where, attributes: ['id'] })).map((b) => b.id);
  if (ids.length) {
    await VendorReceipt.update({ invoiceId: null }, { where: { invoiceId: ids } });
    await VendorInvoice.update({ coveredById: null }, { where: { coveredById: ids } });
  }
  await VendorInvoice.destroy({ where });
}
