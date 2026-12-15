'use strict';

// Apart from administrators, every user must now be an active employee of the company. Accounts not yet tied to
// an employee record are tied to the one with the same email, or else the same phone number, when exactly one
// unlinked employee matches. Accounts still without one cannot sign in until an administrator links them
// (Users page); administrators are not affected.
const phone = (p) => String(p ?? '').replace(/\D/g, '').slice(-9); // 0244123456 and +233244123456 alike
const email = (e) => String(e ?? '').trim().toLowerCase();

module.exports = {
  up: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements });
    const [users] = await q("SELECT id, email, phone FROM Users WHERE role <> 'ADMIN' AND id NOT IN (SELECT userId FROM Employees WHERE userId IS NOT NULL)");
    if (!users.length) return;
    const [free] = await q('SELECT id, email, phone FROM Employees WHERE userId IS NULL');
    const taken = new Set();
    const only = (list) => (list.length === 1 ? list[0] : null);
    for (const u of users) {
      const open = free.filter((e) => !taken.has(e.id));
      const match = (email(u.email) && only(open.filter((e) => email(e.email) === email(u.email))))
        || (phone(u.phone).length === 9 && only(open.filter((e) => phone(e.phone) === phone(u.phone))));
      if (!match) continue;
      taken.add(match.id);
      await q('UPDATE Employees SET userId = ?, updatedAt = SYSDATETIMEOFFSET() WHERE id = ? AND userId IS NULL', [u.id, match.id]);
    }
  },
  down: async () => {},
};
