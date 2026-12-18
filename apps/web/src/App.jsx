import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { Loading } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './features/auth/LoginPage.jsx';
import VendorCheckPage from './features/vendor/VendorCheckPage.jsx';
import DashboardPage from './features/dashboard/DashboardPage.jsx';
import CustomersPage from './features/customers/CustomersPage.jsx';
import CustomerFormPage from './features/customers/CustomerFormPage.jsx';
import CustomerDetailPage from './features/customers/CustomerDetailPage.jsx';
import LoansPage from './features/loans/LoansPage.jsx';
import NewLoanPage from './features/loans/NewLoanPage.jsx';
import LoanDetailPage from './features/loans/LoanDetailPage.jsx';
import ApprovalsPage from './features/loans/ApprovalsPage.jsx';
import ReceiptsPage from './features/receipts/ReceiptsPage.jsx';
import ReportsPage from './features/reports/ReportsPage.jsx';
import ReportViewPage from './features/reports/ReportViewPage.jsx';
import ProductsPage from './features/products/ProductsPage.jsx';
import ProductFormPage from './features/products/ProductFormPage.jsx';
import BranchesPage from './features/admin/BranchesPage.jsx';
import UsersPage from './features/admin/UsersPage.jsx';
import CalendarPage from './features/admin/CalendarPage.jsx';
import EodPage from './features/admin/EodPage.jsx';
import BackupsPage from './features/admin/BackupsPage.jsx';
import InvestmentsPage from './features/investments/InvestmentsPage.jsx';
import InvestmentDetailPage from './features/investments/InvestmentDetailPage.jsx';
import InvestorsPage from './features/investments/InvestorsPage.jsx';
import InvestorDetailPage from './features/investments/InvestorDetailPage.jsx';
import PayoutsPage from './features/investments/PayoutsPage.jsx';
import InvestmentProductsPage from './features/investments/InvestmentProductsPage.jsx';
import HelpPage from './features/help/HelpPage.jsx';
import AuditPage from './features/admin/AuditPage.jsx';
import SikabaHistoryPage from './features/admin/SikabaHistoryPage.jsx';
import BankAccountsPage from './features/admin/BankAccountsPage.jsx';
import CompanyPage from './features/admin/CompanyPage.jsx';
import ChequesPage from './features/cheques/ChequesPage.jsx';
import CollectionsPage from './features/collections/CollectionsPage.jsx';
import TodayPage from './features/collections/TodayPage.jsx';
import DailyAccountsPage from './features/collections/DailyAccountsPage.jsx';
import RepaymentPage from './features/repayments/RepaymentPage.jsx';
import TransferCustomersPage from './features/customers/TransferCustomersPage.jsx';
import ArrearsPage from './features/arrears/ArrearsPage.jsx';
import AskPage from './features/insights/AskPage.jsx';
import GroupsPage from './features/groups/GroupsPage.jsx';
import GroupDetailPage from './features/groups/GroupDetailPage.jsx';
import NewGroupLoanPage from './features/groups/NewGroupLoanPage.jsx';
import GroupLoanDetailPage from './features/groups/GroupLoanDetailPage.jsx';
import AccountingPage from './features/accounting/AccountingPage.jsx';
import OpeningBalancesPage from './features/accounting/OpeningBalancesPage.jsx';
import ChartPage from './features/accounting/ChartPage.jsx';
import JournalsPage from './features/accounting/JournalsPage.jsx';
import JournalDetailPage from './features/accounting/JournalDetailPage.jsx';
import EntryFormRoute from './features/accounting/EntryFormPage.jsx';
import CashCountPage from './features/accounting/CashCountPage.jsx';
import BankRecPage from './features/accounting/BankRecPage.jsx';
import CloseBooksPage from './features/accounting/CloseBooksPage.jsx';
import PayablesPage, { BillDetailPage, NewBillPage } from './features/finance/PayablesPage.jsx';
import AssetsPage from './features/finance/AssetsPage.jsx';
import ExpensesPage, { ExpenseCategoriesPage, ExpenseDetailPage, NewExpensePage } from './features/finance/ExpensesPage.jsx';
import PayrollPage, { PayrollRunPage } from './features/finance/PayrollPage.jsx';
import BudgetsPage, { BudgetEditPage } from './features/finance/BudgetsPage.jsx';
import BogProfilePage from './features/finance/BogProfilePage.jsx';
import FinanceSettingsPage, { ExportPage } from './features/finance/FinanceSettingsPage.jsx';
import ImportPage from './features/admin/ImportPage.jsx';
import FollowUpPage from './features/ops/FollowUpPage.jsx';
import MessagesPage, { OpsSettingsPage } from './features/ops/MessagesPage.jsx';
import BroadcastPage from './features/ops/BroadcastPage.jsx';
import PerformancePage from './features/ops/PerformancePage.jsx';
import FieldPage from './features/ops/FieldPage.jsx';
import SecurityPage from './features/security/SecurityPage.jsx';
import CompliancePage from './features/compliance/CompliancePage.jsx';
import CasesPage from './features/cases/CasesPage.jsx';
import OverpaymentsPage from './features/overpayments/OverpaymentsPage.jsx';
import VendorPage from './features/vendor/VendorPage.jsx';
import SavingsPage from './features/savings/SavingsPage.jsx';
import RolesPage from './features/admin/RolesPage.jsx';
import ChoosePasswordPage from './features/auth/ChoosePasswordPage.jsx';
import LocationRequiredPage from './features/auth/LocationRequiredPage.jsx';
import { useLocationStatus } from './lib/clientContext.js';

function BillRoute() {
  const { id } = useParams();
  return <BillDetailPage key={id} id={id} />;
}

function Guard({ perm, children }) {
  const { can } = useAuth();
  return !perm || can(perm) ? children : <Navigate to="/" replace />;
}

function AnyGuard({ perms, children }) {
  const { can } = useAuth();
  return perms.some(can) ? children : <Navigate to="/" replace />;
}

export default function App() {
  const { user, loading } = useAuth();
  const location = useLocationStatus();
  // The software vendor's link from its text: no sign-in, whoever is (or isn't) signed in on this browser.
  const vendorCheck = /^\/vendor-check\/([A-Za-z0-9_-]{43})$/.exec(window.location.pathname);
  if (vendorCheck) return <VendorCheckPage code={vendorCheck[1]} />;
  if (loading) return <Loading />;
  if (!user) return <LoginPage />;
  if (user.mustChangePassword) return <ChoosePasswordPage />; // a password set by someone else is replaced first
  if (user.requireLocation && location !== 'ok') return <LocationRequiredPage status={location} />; // field staff share where they work
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="ask" element={<Guard perm="insights.ask"><AskPage /></Guard>} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="customers/new" element={<Guard perm="customers.manage"><CustomerFormPage /></Guard>} />
        <Route path="customers/:id" element={<CustomerDetailPage />} />
        <Route path="customers/:id/edit" element={<Guard perm="customers.manage"><CustomerFormPage /></Guard>} />
        <Route path="groups" element={<GroupsPage />} />
        <Route path="groups/:id" element={<GroupDetailPage />} />
        <Route path="groups/:id/loans/new" element={<Guard perm="loans.apply"><NewGroupLoanPage /></Guard>} />
        <Route path="group-loans/:id" element={<GroupLoanDetailPage />} />
        <Route path="loans" element={<LoansPage />} />
        <Route path="loans/new" element={<Guard perm="loans.apply"><NewLoanPage /></Guard>} />
        <Route path="loans/:id" element={<LoanDetailPage />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route path="receipts" element={<Guard perm="reports.view"><ReceiptsPage /></Guard>} />
        <Route path="repayments" element={<Navigate to="/receipts" replace />} />
        <Route path="cheques" element={<ChequesPage />} />
        <Route path="arrears" element={<Guard perm="reports.view"><ArrearsPage /></Guard>} />
        <Route path="collections" element={<Guard perm="reports.view"><CollectionsPage /></Guard>} />
        <Route path="collections/today" element={<Guard perm="collections.account"><TodayPage /></Guard>} />
        <Route path="collections/accounts" element={<Guard perm="collections.account"><DailyAccountsPage /></Guard>} />
        <Route path="transfer-customers" element={<Guard perm="customers.manage"><TransferCustomersPage /></Guard>} />
        <Route path="loan-repayment" element={<Guard perm="repayments.post"><RepaymentPage /></Guard>} />
        <Route path="reports" element={<Guard perm="reports.view"><ReportsPage /></Guard>} />
        <Route path="reports/:key" element={<Guard perm="reports.view"><ReportViewPage /></Guard>} />
        <Route path="products" element={<Guard perm="products.manage"><ProductsPage /></Guard>} />
        <Route path="products/new" element={<Guard perm="products.manage"><ProductFormPage /></Guard>} />
        <Route path="products/:id" element={<Guard perm="products.manage"><ProductFormPage /></Guard>} />
        <Route path="admin/branches" element={<Guard perm="branches.manage"><BranchesPage /></Guard>} />
        <Route path="admin/users" element={<Guard perm="users.manage"><UsersPage /></Guard>} />
        <Route path="admin/roles" element={<AnyGuard perms={['roles.manage', 'users.manage']}><RolesPage /></AnyGuard>} />
        <Route path="admin/calendar" element={<Guard perm="calendar.manage"><CalendarPage /></Guard>} />
        <Route path="admin/company" element={<Guard perm="company.manage"><CompanyPage /></Guard>} />
        <Route path="admin/bank-accounts" element={<Guard perm="bankaccounts.manage"><BankAccountsPage /></Guard>} />
        <Route path="admin/eod" element={<Guard perm="eod.run"><EodPage /></Guard>} />
        <Route path="admin/backups" element={<Guard perm="backups.manage"><BackupsPage /></Guard>} />
        <Route path="help" element={<HelpPage />} />
        <Route path="help/:slug" element={<HelpPage />} />
        <Route path="investments" element={<Guard perm="investments.view"><InvestmentsPage /></Guard>} />
        <Route path="investments/investors" element={<Guard perm="investments.view"><InvestorsPage /></Guard>} />
        <Route path="investments/investors/:id" element={<Guard perm="investments.view"><InvestorDetailPage /></Guard>} />
        <Route path="investments/payouts" element={<Guard perm="investments.view"><PayoutsPage /></Guard>} />
        <Route path="investments/products" element={<Guard perm="investments.view"><InvestmentProductsPage /></Guard>} />
        <Route path="investments/:id" element={<Guard perm="investments.view"><InvestmentDetailPage /></Guard>} />
        <Route path="admin/audit" element={<Guard perm="audit.view"><AuditPage /></Guard>} />
        <Route path="admin/sikaba" element={<Guard perm="sikaba.history"><SikabaHistoryPage /></Guard>} />
        <Route path="accounting" element={<Guard perm="accounting.view"><AccountingPage /></Guard>} />
        <Route path="accounting/opening" element={<Guard perm="accounting.manage"><OpeningBalancesPage /></Guard>} />
        <Route path="accounting/accounts" element={<Guard perm="accounting.view"><ChartPage /></Guard>} />
        <Route path="accounting/journals" element={<Guard perm="accounting.view"><JournalsPage /></Guard>} />
        <Route path="accounting/journals/:id" element={<Guard perm="accounting.view"><JournalDetailPage /></Guard>} />
        <Route path="accounting/new/:kind" element={<Guard perm="accounting.post"><EntryFormRoute /></Guard>} />
        <Route path="accounting/cash-count" element={<Guard perm="accounting.cashcount"><CashCountPage /></Guard>} />
        <Route path="accounting/bank" element={<Guard perm="accounting.view"><BankRecPage /></Guard>} />
        <Route path="accounting/close" element={<Guard perm="accounting.view"><CloseBooksPage /></Guard>} />
        <Route path="accounting/reports" element={<Guard perm="accounting.view"><ReportsPage category="Accounting" /></Guard>} />
        <Route path="finance/bills" element={<Guard perm="accounting.view"><PayablesPage /></Guard>} />
        <Route path="finance/bills/new" element={<Guard perm="accounting.post"><NewBillPage /></Guard>} />
        <Route path="finance/bills/:id" element={<Guard perm="accounting.view"><BillRoute /></Guard>} />
        <Route path="expenses" element={<AnyGuard perms={['expenses.record', 'accounting.view']}><ExpensesPage /></AnyGuard>} />
        <Route path="expenses/new" element={<Guard perm="expenses.record"><NewExpensePage /></Guard>} />
        <Route path="expenses/categories" element={<Guard perm="accounting.manage"><ExpenseCategoriesPage /></Guard>} />
        <Route path="expenses/:id" element={<AnyGuard perms={['expenses.record', 'accounting.view']}><ExpenseDetailPage /></AnyGuard>} />
        <Route path="finance/assets" element={<Guard perm="accounting.view"><AssetsPage /></Guard>} />
        <Route path="finance/payroll" element={<Guard perm="payroll.view"><PayrollPage /></Guard>} />
        <Route path="finance/payroll/:id" element={<Guard perm="payroll.view"><PayrollRunPage /></Guard>} />
        <Route path="finance/budgets" element={<Guard perm="accounting.view"><BudgetsPage /></Guard>} />
        <Route path="finance/budgets/:id" element={<Guard perm="accounting.view"><BudgetEditPage /></Guard>} />
        <Route path="finance/settings" element={<Guard perm="accounting.view"><FinanceSettingsPage /></Guard>} />
        <Route path="finance/bog-profile" element={<Guard perm="accounting.view"><BogProfilePage /></Guard>} />
        <Route path="finance/export" element={<Guard perm="accounting.manage"><ExportPage /></Guard>} />
        <Route path="admin/import" element={<Guard perm="data.import"><ImportPage /></Guard>} />
        <Route path="followup" element={<Guard perm="followup.log"><FollowUpPage /></Guard>} />
        <Route path="messages" element={<Guard perm="sms.manage"><MessagesPage /></Guard>} />
        <Route path="broadcast" element={<Guard perm="sms.broadcast"><BroadcastPage /></Guard>} />
        <Route path="performance" element={<Guard perm="performance.view"><PerformancePage /></Guard>} />
        <Route path="field" element={<Guard perm="repayments.post"><FieldPage /></Guard>} />
        <Route path="admin/operations" element={<Guard perm="ops.settings"><OpsSettingsPage /></Guard>} />
        <Route path="security" element={<SecurityPage />} />
        <Route path="overpayments" element={<AnyGuard perms={['repayments.post', 'refunds.manage']}><OverpaymentsPage /></AnyGuard>} />
        <Route path="cases" element={<AnyGuard perms={['cases.record', 'cases.manage', 'compliance.view']}><CasesPage /></AnyGuard>} />
        <Route path="compliance" element={<AnyGuard perms={['compliance.view', 'bureau.report', 'collateral.release', 'customers.verify']}><CompliancePage /></AnyGuard>} />
        <Route path="admin/vendor" element={<Guard perm="vendor.billing"><VendorPage /></Guard>} />
        <Route path="savings" element={<AnyGuard perms={['deposits.manage', 'susu.collect', 'savings.runs', 'savings.products']}><SavingsPage /></AnyGuard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
