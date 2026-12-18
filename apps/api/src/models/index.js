import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { defineSchema } from './schema.js';

// Never sent to the browser or written to logs; only the sign-in code reads them (scope 'withPassword').
const USER_SECRETS = ['passwordHash', 'totpSecret', 'totpRecoveryCodes', 'totpLastStep'];

const models = {};
for (const def of defineSchema(DataTypes)) {
  // `addedIn` is migration metadata, not a Sequelize option.
  const attributes = Object.fromEntries(Object.entries(def.attributes).map(([k, { addedIn, ...a }]) => [k, a]));
  models[def.model] = sequelize.define(def.model, attributes, {
    tableName: def.table,
    timestamps: def.timestamps !== false,
    updatedAt: def.updatedAt === false ? false : 'updatedAt',
    // Secrets and security counters never leave the server unless explicitly requested.
    defaultScope: def.model === 'User' ? { attributes: { exclude: [...USER_SECRETS, 'sessionVersion', 'failedLoginCount'] } } : undefined,
    scopes: def.model === 'User' ? { withPassword: { attributes: { include: [...USER_SECRETS, 'sessionVersion', 'failedLoginCount'] } }, withSession: { attributes: { exclude: [...USER_SECRETS, 'failedLoginCount'] } } } : undefined,
  });
}

const {
  Branch, User, CreditProduct, ProductCharge, Customer, Guarantor, CustomerDocument, Account, Loan, LoanSchedule,
  Repayment, RepaymentAllocation, AccountTransaction, AuditLog, EodRun, CompanyBankAccount, DisbursementCheque,
  AiConversation, AiUsage, Group, GroupMember, GroupLoan, GroupRepayment,
  GlAccount, Journal, JournalLine, CashCount, BankStatementLine,
  FixedAsset, Budget, Employee, PayrollRun, Payslip, Supplier, Bill, SupplierPayment,
  SmsMessage, MomoTransaction, CollectionAction, Waiver, CommissionRun,
  SavingsProduct, Collateral, WatchlistEntry, SuspiciousReport, CreditCheck, FixedDeposit, SavingsRun, VendorInvoice, Role, Broadcast, PriorPayment, Backup,
  InvestmentProduct, Investor, Investment, InvestmentPayment, SikabaMessage, CollectionAccount, IdempotencyKey, ApprovalRequest,
  KycReview, CustomerConsent, Case, CaseNote, LoanDocument, BureauSubmission, MonitoringAlert, ProductVersion, Overpayment, UserSession, RestoreTest, VendorReceipt, VendorPayment, OfficerShortage, ShortageRecovery, OfficerOverage,
} = models;

CompanyBankAccount.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Loan.belongsTo(CompanyBankAccount, { as: 'disbursementBankAccount', foreignKey: 'disbursementBankAccountId' });
Loan.hasMany(DisbursementCheque, { as: 'cheques', foreignKey: 'loanId' });
DisbursementCheque.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
DisbursementCheque.belongsTo(CompanyBankAccount, { as: 'bankAccount', foreignKey: 'bankAccountId' });
DisbursementCheque.belongsTo(User, { as: 'issuer', foreignKey: 'issuedBy' });
DisbursementCheque.belongsTo(User, { as: 'statusUser', foreignKey: 'statusBy' });
DisbursementCheque.belongsTo(DisbursementCheque, { as: 'replaces', foreignKey: 'replacesChequeId' });

User.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Branch.hasMany(User, { as: 'users', foreignKey: 'branchId' });

CreditProduct.hasMany(ProductCharge, { as: 'charges', foreignKey: 'productId' });
ProductCharge.belongsTo(CreditProduct, { as: 'product', foreignKey: 'productId' });

Customer.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Customer.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
Customer.hasMany(Guarantor, { as: 'guarantors', foreignKey: 'customerId' });
Customer.hasMany(CustomerDocument, { as: 'documents', foreignKey: 'customerId' });
Customer.hasMany(Account, { as: 'accounts', foreignKey: 'customerId' });
Customer.hasMany(Loan, { as: 'loans', foreignKey: 'customerId' });
Guarantor.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
CustomerDocument.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });

Account.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Account.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Account.hasMany(AccountTransaction, { as: 'transactions', foreignKey: 'accountId' });
AccountTransaction.belongsTo(Account, { as: 'account', foreignKey: 'accountId' });
AccountTransaction.belongsTo(User, { as: 'poster', foreignKey: 'postedBy' });

Loan.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Loan.belongsTo(Account, { as: 'account', foreignKey: 'accountId' });
Loan.belongsTo(CreditProduct, { as: 'product', foreignKey: 'productId' });
Loan.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Loan.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
Loan.belongsTo(Guarantor, { as: 'guarantor', foreignKey: 'guarantorId' });
Loan.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Loan.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
Loan.belongsTo(User, { as: 'recommender', foreignKey: 'recommendedBy' });
Loan.hasMany(LoanSchedule, { as: 'schedule', foreignKey: 'loanId' });
Loan.hasMany(Repayment, { as: 'repayments', foreignKey: 'loanId' });
LoanSchedule.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });

Repayment.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
Loan.hasMany(PriorPayment, { as: 'priorPayments', foreignKey: 'loanId' });
PriorPayment.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Backup.belongsTo(User, { as: 'requester', foreignKey: 'requestedBy' });
Investor.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Investor.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Investor.hasMany(Investment, { as: 'investments', foreignKey: 'investorId' });
Investment.belongsTo(Investor, { as: 'investor', foreignKey: 'investorId' });
Investment.belongsTo(InvestmentProduct, { as: 'product', foreignKey: 'productId' });
Investment.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Investment.belongsTo(CompanyBankAccount, { as: 'bankAccount', foreignKey: 'bankAccountId' });
Investment.belongsTo(User, { as: 'capturer', foreignKey: 'capturedBy' });
Investment.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
Investment.hasMany(InvestmentPayment, { as: 'payments', foreignKey: 'investmentId' });
InvestmentPayment.belongsTo(Investment, { as: 'investment', foreignKey: 'investmentId' });
InvestmentPayment.belongsTo(User, { as: 'payer', foreignKey: 'paidBy' });
PriorPayment.belongsTo(User, { as: 'reverser', foreignKey: 'reversedBy' });
Repayment.belongsTo(User, { as: 'receiver', foreignKey: 'receivedBy' });
Repayment.hasMany(RepaymentAllocation, { as: 'allocations', foreignKey: 'repaymentId' });
RepaymentAllocation.belongsTo(Repayment, { as: 'repayment', foreignKey: 'repaymentId' });
RepaymentAllocation.belongsTo(LoanSchedule, { as: 'schedule', foreignKey: 'scheduleId' });

AuditLog.belongsTo(User, { as: 'user', foreignKey: 'userId' });
EodRun.belongsTo(User, { as: 'user', foreignKey: 'triggeredBy' });
AiConversation.belongsTo(User, { as: 'user', foreignKey: 'userId' });

Group.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Group.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
Group.hasMany(GroupMember, { as: 'members', foreignKey: 'groupId' });
Group.hasMany(GroupLoan, { as: 'loans', foreignKey: 'groupId' });
GroupMember.belongsTo(Group, { as: 'group', foreignKey: 'groupId' });
GroupMember.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Customer.hasMany(GroupMember, { as: 'memberships', foreignKey: 'customerId' });
GroupLoan.belongsTo(Group, { as: 'group', foreignKey: 'groupId' });
GroupLoan.belongsTo(CreditProduct, { as: 'product', foreignKey: 'productId' });
GroupLoan.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
GroupLoan.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
GroupLoan.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
GroupLoan.hasMany(Loan, { as: 'memberLoans', foreignKey: 'groupLoanId' });
GroupLoan.hasMany(GroupRepayment, { as: 'repayments', foreignKey: 'groupLoanId' });
Loan.belongsTo(GroupLoan, { as: 'groupLoan', foreignKey: 'groupLoanId' });
GroupRepayment.belongsTo(GroupLoan, { as: 'groupLoan', foreignKey: 'groupLoanId' });
GroupRepayment.belongsTo(User, { as: 'receiver', foreignKey: 'receivedBy' });
GroupRepayment.hasMany(Repayment, { as: 'memberRepayments', foreignKey: 'groupRepaymentId' });
Repayment.belongsTo(GroupRepayment, { as: 'groupRepayment', foreignKey: 'groupRepaymentId' });
AiUsage.belongsTo(User, { as: 'user', foreignKey: 'userId' });
SikabaMessage.belongsTo(User, { as: 'user', foreignKey: 'userId' });

GlAccount.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
GlAccount.belongsTo(CompanyBankAccount, { as: 'bankAccount', foreignKey: 'bankAccountId' });
Journal.hasMany(JournalLine, { as: 'lines', foreignKey: 'journalId' });
Journal.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Journal.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Journal.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
Journal.belongsTo(Journal, { as: 'reversalOf', foreignKey: 'reversalOfId' });
JournalLine.belongsTo(Journal, { as: 'journal', foreignKey: 'journalId' });
JournalLine.belongsTo(GlAccount, { as: 'account', foreignKey: 'accountId' });
JournalLine.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
CollectionAccount.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
CollectionAccount.belongsTo(User, { as: 'taker', foreignKey: 'takenBy' });
CollectionAccount.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
CashCount.belongsTo(GlAccount, { as: 'account', foreignKey: 'accountId' });
CashCount.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
CashCount.belongsTo(User, { as: 'counter', foreignKey: 'countedBy' });
CashCount.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
CashCount.belongsTo(Journal, { as: 'journal', foreignKey: 'journalId' });
BankStatementLine.belongsTo(GlAccount, { as: 'account', foreignKey: 'accountId' });
BankStatementLine.belongsTo(JournalLine, { as: 'matchedLine', foreignKey: 'matchedLineId' });

FixedAsset.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
FixedAsset.belongsTo(Journal, { as: 'journal', foreignKey: 'journalId' });
Budget.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Budget.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Budget.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
Employee.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Employee.belongsTo(User, { as: 'user', foreignKey: 'userId' });
User.hasOne(Employee, { as: 'employee', foreignKey: 'userId' }); // the staff member behind the account (all but administrators)
PayrollRun.hasMany(Payslip, { as: 'payslips', foreignKey: 'runId' });
PayrollRun.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
PayrollRun.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
Payslip.belongsTo(PayrollRun, { as: 'run', foreignKey: 'runId' });
Payslip.belongsTo(Employee, { as: 'employee', foreignKey: 'employeeId' });
Payslip.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Bill.belongsTo(Supplier, { as: 'supplier', foreignKey: 'supplierId' });
Bill.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Bill.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Bill.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
Supplier.hasMany(Bill, { as: 'bills', foreignKey: 'supplierId' });
SupplierPayment.belongsTo(Supplier, { as: 'supplier', foreignKey: 'supplierId' });
SupplierPayment.belongsTo(GlAccount, { as: 'cashAccount', foreignKey: 'cashAccountId' });
SupplierPayment.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });

SmsMessage.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
SmsMessage.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
SmsMessage.belongsTo(User, { as: 'user', foreignKey: 'userId' });
SmsMessage.belongsTo(Broadcast, { as: 'broadcast', foreignKey: 'broadcastId' });
Broadcast.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Broadcast.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Broadcast.hasMany(SmsMessage, { as: 'messages', foreignKey: 'broadcastId' });
MomoTransaction.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
MomoTransaction.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
MomoTransaction.belongsTo(User, { as: 'initiator', foreignKey: 'initiatedBy' });
CollectionAction.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
CollectionAction.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Loan.hasMany(CollectionAction, { as: 'actions', foreignKey: 'loanId' });
Loan.belongsTo(User, { as: 'recoveryOfficer', foreignKey: 'recoveryOfficerId' });
Loan.belongsTo(Loan, { as: 'restructuredFrom', foreignKey: 'restructuredFromId' });
Loan.belongsTo(Loan, { as: 'topUpOf', foreignKey: 'topUpOfLoanId' });
Waiver.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
ApprovalRequest.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
ApprovalRequest.belongsTo(GroupLoan, { as: 'groupLoan', foreignKey: 'groupLoanId' });
ApprovalRequest.belongsTo(User, { as: 'requester', foreignKey: 'requestedBy' });
ApprovalRequest.belongsTo(User, { as: 'decider', foreignKey: 'decidedBy' });
KycReview.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
KycReview.belongsTo(User, { as: 'reviewer', foreignKey: 'reviewedBy' });
Customer.hasMany(KycReview, { as: 'kycReviews', foreignKey: 'customerId' });
Customer.belongsTo(User, { as: 'kycReviewer', foreignKey: 'kycReviewedBy' });
Customer.belongsTo(User, { as: 'relatedUser', foreignKey: 'relatedUserId' });
Customer.belongsTo(User, { as: 'eddApprover', foreignKey: 'eddApprovedBy' });
CustomerConsent.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
CustomerConsent.belongsTo(User, { as: 'recorder', foreignKey: 'recordedBy' });
CustomerConsent.belongsTo(CustomerDocument, { as: 'document', foreignKey: 'documentId' });
Customer.hasMany(CustomerConsent, { as: 'consents', foreignKey: 'customerId' });
Case.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Case.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
Case.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Case.belongsTo(User, { as: 'assignee', foreignKey: 'assignedTo' });
Case.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Case.belongsTo(User, { as: 'resolver', foreignKey: 'resolvedBy' });
Case.hasMany(CaseNote, { as: 'notes', foreignKey: 'caseId' });
CaseNote.belongsTo(User, { as: 'author', foreignKey: 'createdBy' });
LoanDocument.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
CreditProduct.hasMany(ProductVersion, { as: 'versions', foreignKey: 'productId' });
Overpayment.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Overpayment.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
Overpayment.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Overpayment.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
Overpayment.belongsTo(User, { as: 'settler', foreignKey: 'settledBy' });
UserSession.belongsTo(User, { as: 'user', foreignKey: 'userId' });
RestoreTest.belongsTo(Backup, { as: 'backup', foreignKey: 'backupId' });
RestoreTest.belongsTo(User, { as: 'recorder', foreignKey: 'recordedBy' });
VendorReceipt.belongsTo(VendorInvoice, { as: 'invoice', foreignKey: 'invoiceId' });
VendorReceipt.belongsTo(User, { as: 'assigner', foreignKey: 'assignedBy' });
VendorPayment.belongsTo(VendorInvoice, { as: 'invoice', foreignKey: 'invoiceId' });
VendorInvoice.hasMany(VendorPayment, { as: 'payments', foreignKey: 'invoiceId' });
OfficerShortage.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
OfficerShortage.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
OfficerShortage.belongsTo(CollectionAccount, { as: 'account', foreignKey: 'accountId' });
OfficerShortage.hasMany(ShortageRecovery, { as: 'recoveries', foreignKey: 'shortageId' });
ShortageRecovery.belongsTo(OfficerShortage, { as: 'shortage', foreignKey: 'shortageId' });
ShortageRecovery.belongsTo(User, { as: 'recorder', foreignKey: 'recordedBy' });
OfficerOverage.belongsTo(User, { as: 'officer', foreignKey: 'officerId' });
OfficerOverage.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
OfficerOverage.belongsTo(CollectionAccount, { as: 'account', foreignKey: 'accountId' });
OfficerOverage.belongsTo(User, { as: 'keepRequester', foreignKey: 'keepRequestedBy' });
ProductVersion.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
LoanDocument.belongsTo(User, { as: 'issuer', foreignKey: 'issuedBy' });
BureauSubmission.belongsTo(User, { as: 'recorder', foreignKey: 'recordedBy' });
MonitoringAlert.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
MonitoringAlert.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
MonitoringAlert.belongsTo(User, { as: 'staff', foreignKey: 'staffId' });
MonitoringAlert.belongsTo(User, { as: 'reviewer', foreignKey: 'reviewedBy' });
MonitoringAlert.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
BureauSubmission.belongsTo(BureauSubmission, { as: 'resubmissionOf', foreignKey: 'resubmissionOfId' });
Waiver.belongsTo(User, { as: 'requester', foreignKey: 'requestedBy' });
Waiver.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
CommissionRun.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
CommissionRun.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });

Account.belongsTo(SavingsProduct, { as: 'savingsProduct', foreignKey: 'savingsProductId' });
Account.belongsTo(User, { as: 'agent', foreignKey: 'agentId' });
Collateral.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
Collateral.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
Collateral.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
Collateral.belongsTo(User, { as: 'receiver', foreignKey: 'receivedBy' });
Collateral.belongsTo(User, { as: 'releaser', foreignKey: 'releasedBy' });
Loan.hasMany(Collateral, { as: 'collaterals', foreignKey: 'loanId' });
SuspiciousReport.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
SuspiciousReport.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
SuspiciousReport.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
SuspiciousReport.belongsTo(User, { as: 'reviewer', foreignKey: 'reviewedBy' });
CreditCheck.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
CreditCheck.belongsTo(Loan, { as: 'loan', foreignKey: 'loanId' });
CreditCheck.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
CreditCheck.belongsTo(CustomerDocument, { as: 'document', foreignKey: 'documentId' });
Customer.belongsTo(User, { as: 'idVerifier', foreignKey: 'idVerifiedBy' });
FixedDeposit.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
FixedDeposit.belongsTo(Branch, { as: 'branch', foreignKey: 'branchId' });
FixedDeposit.belongsTo(SavingsProduct, { as: 'product', foreignKey: 'productId' });
FixedDeposit.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
SavingsRun.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
VendorInvoice.belongsTo(User, { as: 'payer', foreignKey: 'paidBy' });

export { sequelize };
export default models;
export const {
  Counter, Setting, Holiday,
} = models;
export {
  Branch, User, CreditProduct, ProductCharge, Customer, Guarantor, CustomerDocument, Account, Loan, LoanSchedule,
  Repayment, RepaymentAllocation, AccountTransaction, AuditLog, EodRun, CompanyBankAccount, DisbursementCheque,
  AiConversation, AiUsage, Group, GroupMember, GroupLoan, GroupRepayment,
  GlAccount, Journal, JournalLine, CashCount, BankStatementLine,
  FixedAsset, Budget, Employee, PayrollRun, Payslip, Supplier, Bill, SupplierPayment,
  SmsMessage, MomoTransaction, CollectionAction, Waiver, CommissionRun,
  SavingsProduct, Collateral, WatchlistEntry, SuspiciousReport, CreditCheck, FixedDeposit, SavingsRun, VendorInvoice, Role, Broadcast, PriorPayment, Backup,
  InvestmentProduct, Investor, Investment, InvestmentPayment, SikabaMessage, CollectionAccount, IdempotencyKey, ApprovalRequest,
  KycReview, CustomerConsent, Case, CaseNote, LoanDocument, BureauSubmission, MonitoringAlert, ProductVersion, Overpayment, UserSession, RestoreTest, VendorReceipt, VendorPayment, OfficerShortage, ShortageRecovery, OfficerOverage,
};
