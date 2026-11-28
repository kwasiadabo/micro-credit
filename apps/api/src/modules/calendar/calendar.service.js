import { Holiday, Setting } from '../../models/index.js';

export async function getSettings(transaction) {
  const [settings] = await Setting.findOrCreate({ where: { id: 1 }, defaults: { id: 1 }, transaction });
  return settings;
}

/** Calendar object consumed by the shared loan engine. */
export async function loadCalendar(transaction) {
  const settings = await getSettings(transaction);
  const holidays = await Holiday.findAll({ attributes: ['date', 'recurring'], raw: true, transaction });
  return {
    weekendDays: settings.weekendDays.split(',').filter(Boolean).map(Number),
    shiftRule: settings.shiftRule,
    holidays,
    daysInYear: settings.daysInYear,
  };
}
