import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { Loading } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './features/auth/LoginPage.jsx';
import DashboardPage from './features/dashboard/DashboardPage.jsx';
import CustomersPage from './features/customers/CustomersPage.jsx';
import CustomerFormPage from './features/customers/CustomerFormPage.jsx';
import CustomerDetailPage from './features/customers/CustomerDetailPage.jsx';
import LoansPage from './features/loans/LoansPage.jsx';
import NewLoanPage from './features/loans/NewLoanPage.jsx';
import LoanDetailPage from './features/loans/LoanDetailPage.jsx';
import ApprovalsPage from './features/loans/ApprovalsPage.jsx';
import RepaymentsPage from './features/repayments/RepaymentsPage.jsx';
import ReportsPage from './features/reports/ReportsPage.jsx';
import ReportViewPage from './features/reports/ReportViewPage.jsx';
import ProductsPage from './features/products/ProductsPage.jsx';
import ProductFormPage from './features/products/ProductFormPage.jsx';
import BranchesPage from './features/admin/BranchesPage.jsx';
import UsersPage from './features/admin/UsersPage.jsx';
import CalendarPage from './features/admin/CalendarPage.jsx';
import EodPage from './features/admin/EodPage.jsx';
import AuditPage from './features/admin/AuditPage.jsx';
import BankAccountsPage from './features/admin/BankAccountsPage.jsx';
import CompanyPage from './features/admin/CompanyPage.jsx';
import ChequesPage from './features/cheques/ChequesPage.jsx';
import CollectionsPage from './features/collections/CollectionsPage.jsx';
import ArrearsPage from './features/arrears/ArrearsPage.jsx';
import AskPage from './features/insights/AskPage.jsx';
import GroupsPage from './features/groups/GroupsPage.jsx';
import GroupDetailPage from './features/groups/GroupDetailPage.jsx';
import NewGroupLoanPage from './features/groups/NewGroupLoanPage.jsx';
import GroupLoanDetailPage from './features/groups/GroupLoanDetailPage.jsx';

function Guard({ perm, children }) {
  const { can } = useAuth();
  return !perm || can(perm) ? children : <Navigate to="/" replace />;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <LoginPage />;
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
        <Route path="repayments" element={<RepaymentsPage />} />
        <Route path="cheques" element={<ChequesPage />} />
        <Route path="arrears" element={<Guard perm="reports.view"><ArrearsPage /></Guard>} />
        <Route path="collections" element={<Guard perm="reports.view"><CollectionsPage /></Guard>} />
        <Route path="reports" element={<Guard perm="reports.view"><ReportsPage /></Guard>} />
        <Route path="reports/:key" element={<Guard perm="reports.view"><ReportViewPage /></Guard>} />
        <Route path="products" element={<Guard perm="products.manage"><ProductsPage /></Guard>} />
        <Route path="products/new" element={<Guard perm="products.manage"><ProductFormPage /></Guard>} />
        <Route path="products/:id" element={<Guard perm="products.manage"><ProductFormPage /></Guard>} />
        <Route path="admin/branches" element={<Guard perm="branches.manage"><BranchesPage /></Guard>} />
        <Route path="admin/users" element={<Guard perm="users.manage"><UsersPage /></Guard>} />
        <Route path="admin/calendar" element={<Guard perm="calendar.manage"><CalendarPage /></Guard>} />
        <Route path="admin/company" element={<Guard perm="company.manage"><CompanyPage /></Guard>} />
        <Route path="admin/bank-accounts" element={<Guard perm="bankaccounts.manage"><BankAccountsPage /></Guard>} />
        <Route path="admin/eod" element={<Guard perm="eod.run"><EodPage /></Guard>} />
        <Route path="admin/audit" element={<Guard perm="audit.view"><AuditPage /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
