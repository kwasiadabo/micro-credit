/**
 * Who may use the app: apart from administrators, every user must be an active employee of the company,
 * that is, linked to an employee record that is active and has not passed its end date.
 */
import { Op } from 'sequelize';
import { Employee } from '../models/index.js';
import { today } from './time.js';

/** The one role that may use the app without being an employee (e.g. the software vendor's or IT's account). */
// Administrators and IT administrators may be outside staff (the vendor, an IT firm), so they need no employee record.
export const needsEmployment = (role) => role !== 'ADMIN' && role !== 'IT_ADMIN';

/** An employee still working for the company: active, and the end date (last day) not yet passed. */
export const employedWhere = () => ({ active: true, [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today() } }] });

/** The user's current employee record, if any. */
export const employeeOf = (userId, transaction) => Employee.findOne({ where: { userId, ...employedWhere() }, transaction });

/** Whether the user may use the app now. */
export const mayUseApp = async (user) => !needsEmployment(user.role) || !!(await employeeOf(user.id));

export const NOT_EMPLOYED = 'Only active employees of the company can use the app. Ask an administrator to link your account to your employee record.';
