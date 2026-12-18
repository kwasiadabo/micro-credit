/**
 * Single source of truth for the database schema. Used by the Sequelize models (src/models/index.js)
 * and by the initial migration, so the two can never drift.
 *
 * Conventions:
 *   - Money is BIGINT minor units (pesewas). tedious returns BIGINT as a string, so money columns
 *     carry a getter that converts back to a JS number.
 *   - Dates without time are DATEONLY ("YYYY-MM-DD").
 *   - Foreign keys are NO ACTION (SQL Server rejects multiple cascade paths).
 *   - Schema versions: a table or column added after the first release carries `addedIn: N`; migration
 *     N creates exactly those pieces (see src/db/schema-migration.cjs). Indexes may carry `addedIn` / `removedIn`
 *     (give them a `name`). Never edit an existing version.
 */

export function defineSchema(DataTypes) {
  const id = { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false };
  const fk = (table, allowNull = false) => ({
    type: DataTypes.INTEGER,
    allowNull,
    references: { model: table, key: 'id' },
    onDelete: 'NO ACTION',
    onUpdate: 'NO ACTION',
  });
  const money = (name, { allowNull = false, defaultValue = 0 } = {}) => ({
    type: DataTypes.BIGINT,
    allowNull,
    defaultValue: allowNull ? undefined : defaultValue,
    get() {
      const v = this.getDataValue(name);
      return v == null ? v : Number(v);
    },
  });
  const moneyCols = (...names) => Object.fromEntries(names.map((n) => [n, money(n)]));
  const str = (len, allowNull = true, extra = {}) => ({ type: DataTypes.STRING(len), allowNull, ...extra });
  const bool = (defaultValue = false) => ({ type: DataTypes.BOOLEAN, allowNull: false, defaultValue });
  const int = (defaultValue = 0, allowNull = false) => ({ type: DataTypes.INTEGER, allowNull, defaultValue });
  const date = (allowNull = true) => ({ type: DataTypes.DATEONLY, allowNull });
  const ts = (allowNull = true) => ({ type: DataTypes.DATE, allowNull });
  const rate = (allowNull = true) => ({ type: DataTypes.DECIMAL(12, 6), allowNull });
  const text = () => ({ type: DataTypes.TEXT, allowNull: true });
  const json = (name) => ({
    type: DataTypes.TEXT,
    allowNull: true,
    get() {
      const v = this.getDataValue(name);
      return v ? JSON.parse(v) : null;
    },
    set(v) {
      this.setDataValue(name, v == null ? null : JSON.stringify(v));
    },
  });

  return [
    {
      model: 'Counter',
      table: 'Counters',
      timestamps: false,
      attributes: { name: { type: DataTypes.STRING(50), primaryKey: true }, value: int(0) },
    },
    {
      model: 'Setting',
      table: 'Settings',
      attributes: {
        id,
        companyName: str(150, false, { defaultValue: 'First Time Grade Consult Ltd.' }),
        currency: str(3, false, { defaultValue: 'GHS' }),
        weekendDays: str(20, false, { defaultValue: '0,6' }),
        shiftRule: str(10, false, { defaultValue: 'NEXT' }),
        daysInYear: int(365),
        lastEodDate: date(),
        address: str(255),
        phone: str(40),
        email: str(150),
        // v6: uploaded company logo (stored under UPLOAD_DIR/branding); null = built-in FTG logo
        logoFile: { ...str(255), addedIn: 6 },
        logoMime: { ...str(50), addedIn: 6 },
        logoUpdatedAt: { ...ts(), addedIn: 6 },
        // v9: paid by every applicant before approval, as % of the principal (see shared loan/upfront.js)
        processingFeePct: { type: DataTypes.DECIMAL(12, 6), allowNull: false, defaultValue: 0, addedIn: 9 },
        collateralPct: { type: DataTypes.DECIMAL(12, 6), allowNull: false, defaultValue: 0, addedIn: 9 },
        // v10 accounting: the general ledger starts on booksOpenedDate (opening balances); nothing may be
        // posted on or before booksClosedThrough. Provision rates per PAR bucket (JSON), voucher approval limit.
        booksOpenedDate: { ...date(), addedIn: 10 },
        booksClosedThrough: { ...date(), addedIn: 10 },
        financialYearStartMonth: { ...int(1), addedIn: 10 },
        voucherApprovalLimit: { ...money('voucherApprovalLimit', { defaultValue: 100000 }), addedIn: 10 },
        provisionRates: { ...json('provisionRates'), addedIn: 10 },
        classificationDays: { ...json('classificationDays'), addedIn: 54 }, // first day past due of each loan class (DEFAULT_CLASSIFICATION_DAYS)
        // v11: tax rates (VAT, levies, withholding), payroll statutory rates and PAYE bands, prudential minimums
        financeSettings: { ...json('financeSettings'), addedIn: 11 },
        // v13: SMS templates and schedule, approval limits, early-settlement rebate, commission rules
        opsSettings: { ...json('opsSettings'), addedIn: 13 },
        // v14: affordability limit, credit-check rule, cash transaction report threshold, roles that must use two-step sign-in
        complianceSettings: { ...json('complianceSettings'), addedIn: 14 },
        // v14: a fixed registration fee replaces the processing fee %; cash collateral is set per product.
        // enforceCollateral is no longer used (v25): a product's collateral % above 0 is what requires it.
        registrationFee: { ...money('registrationFee'), addedIn: 14 },
        enforceCollateral: { ...bool(false), addedIn: 14 },
        softwareSupportFee: { ...money('softwareSupportFee', { allowNull: true }), addedIn: 14 }, // per loan, for the vendor; null = SOFTWARE_SUPPORT_FEE
        // v17: permissions the built-in roles have already been given, so permissions added in later versions
        // reach them automatically without restoring ones an administrator took away
        knownPermissions: { ...json('knownPermissions'), addedIn: 17 },
        // v28: withholding tax deducted from interest paid to investors (% of the interest; investors can be exempt)
        investmentWhtPct: { ...rate(), defaultValue: 8, addedIn: 28 },
      },
    },
    {
      model: 'Branch',
      table: 'Branches',
      attributes: {
        id,
        code: str(20, false),
        name: str(120, false),
        address: str(255),
        phone: str(40),
        active: bool(true),
      },
      indexes: [{ unique: true, fields: ['code'] }],
    },
    {
      model: 'User',
      table: 'Users',
      attributes: {
        id,
        branchId: fk('Branches', true),
        name: str(120, false),
        email: str(150, false),
        phone: str(40),
        passwordHash: str(255, false),
        role: str(20, false),
        active: bool(true),
        lastLoginAt: ts(),
        // v4 account security: lockout after repeated failures, and a session version embedded in every
        // token so logout / password change / role change / deactivation revoke all existing sessions.
        failedLoginCount: { ...int(0), addedIn: 4 },
        lockedUntil: { ...ts(), addedIn: 4 },
        sessionVersion: { ...int(0), addedIn: 4 },
        passwordChangedAt: { ...ts(), addedIn: 4 },
        // v14 two-step sign-in (authenticator app, RFC 6238). The secret is encrypted; recovery codes are hashed.
        totpSecret: { ...str(255), addedIn: 14 },
        totpEnabled: { ...bool(false), addedIn: 14 },
        totpEnabledAt: { ...ts(), addedIn: 14 },
        totpLastStep: { ...int(0), addedIn: 14 }, // last 30-second step used: a code can't be replayed
        totpRecoveryCodes: { ...json('totpRecoveryCodes'), addedIn: 14 },
        // v16: a password set by someone else must be replaced by the user's own at their next sign-in
        mustChangePassword: { ...bool(false), addedIn: 16 },
        // v57 why and when the account was switched off (e.g. INACTIVE: not used for the inactivity period)
        deactivatedAt: { ...ts(), addedIn: 57 },
        deactivatedReason: { ...str(20), addedIn: 57 },
      },
      indexes: [{ unique: true, fields: ['email'] }],
    },
    {
      // v15 roles and what each may do (the six built-in roles are created from the code's defaults)
      model: 'Role',
      table: 'Roles',
      addedIn: 15,
      attributes: {
        id,
        code: str(20, false), // stored on Users.role
        name: str(60, false),
        description: str(255),
        scope: str(12, false, { defaultValue: 'BRANCH' }), // COMPANY | BRANCH | PORTFOLIO
        permissions: json('permissions'),
        isSystem: bool(false),
        active: bool(true),
        // v19: people on this role must share their device's location to make any change (field staff)
        requireLocation: { ...bool(false), addedIn: 19 },
      },
      indexes: [{ unique: true, fields: ['code'], name: 'ux_roles_code' }],
    },
    {
      model: 'Holiday',
      table: 'Holidays',
      attributes: {
        id, date: date(false), name: str(120, false), recurring: bool(false),
        // v21: greeting texted to customers on the day (blank: the default wording); greet false = no message
        greet: { ...bool(true), addedIn: 21 },
        greeting: { ...str(480), addedIn: 21 },
      },
      indexes: [{ unique: true, fields: ['date'] }],
    },
    {
      model: 'CreditProduct',
      table: 'CreditProducts',
      attributes: {
        id,
        code: str(20, false),
        name: str(120, false),
        description: text(),
        currency: str(3, false, { defaultValue: 'GHS' }),
        minPrincipal: money('minPrincipal'),
        maxPrincipal: money('maxPrincipal'),
        minInstalments: int(1),
        maxInstalments: int(12),
        frequencies: str(60, false, { defaultValue: 'MONTHLY' }),
        interestMethod: str(20, false, { defaultValue: 'FLAT' }),
        ratePct: rate(false),
        rateBasis: str(20, false, { defaultValue: 'PER_MONTH' }),
        // Grace before repayments start: graceDays holds the LENGTH, graceUnit (v5) says days/weeks/months.
        graceDays: int(0),
        graceUnit: { ...str(10, false, { defaultValue: 'DAYS' }), addedIn: 5 },
        penaltyMode: str(20, false, { defaultValue: 'NONE' }),
        penaltyAmount: money('penaltyAmount'),
        penaltyRatePct: rate(),
        penaltyGraceDays: int(0),
        penaltyCapPct: rate(),
        defaultDpdThreshold: int(30),
        allocationOrder: str(60, false, { defaultValue: 'PENALTY,CHARGES,INTEREST,PRINCIPAL' }),
        requireGuarantor: bool(false),
        active: bool(true),
        collateralPct: { type: DataTypes.DECIMAL(12, 6), allowNull: false, defaultValue: 0, addedIn: 14 }, // cash collateral, % of the principal
        currentVersion: { ...int(null, true), addedIn: 52 }, // ProductVersion.versionNo of the terms now in force
      },
      indexes: [{ unique: true, fields: ['code'] }],
    },
    {
      model: 'ProductCharge',
      table: 'ProductCharges',
      attributes: {
        id,
        productId: fk('CreditProducts'),
        code: str(20, false),
        name: str(120, false),
        calcType: str(10, false),
        amount: money('amount'),
        ratePct: rate(),
        timing: str(20, false),
        active: bool(true),
      },
      indexes: [{ fields: ['productId'] }],
    },
    {
      model: 'Customer',
      table: 'Customers',
      attributes: {
        id,
        customerNo: str(20, false),
        branchId: fk('Branches'),
        officerId: fk('Users', true),
        firstName: str(80, false),
        lastName: str(80, false),
        otherNames: str(80),
        gender: str(10),
        dateOfBirth: date(),
        phone: str(40, false),
        altPhone: str(40),
        email: str(150),
        idType: str(30, true, { defaultValue: 'GHANA_CARD' }),
        idNumber: str(40),
        address: str(255),
        city: str(80),
        occupation: str(120),
        businessName: str(150),
        businessAddress: str(255),
        monthlyIncome: money('monthlyIncome', { allowNull: true }),
        kycStatus: str(20, false, { defaultValue: 'PENDING' }),
        status: str(20, false, { defaultValue: 'ACTIVE' }),
        notes: text(),
        createdBy: fk('Users', true),
        externalRef: { ...str(60), addedIn: 12 }, // id in the system the customer was imported from
        smsOptOut: { ...bool(false), addedIn: 13 }, // the customer asked not to receive text messages
        // v39: who last switched the customer's texts on or off, when and why
        smsChangedAt: { ...ts(), addedIn: 39 },
        smsChangedBy: { ...str(120), addedIn: 39 }, // the staff member's name
        smsChangeReason: { ...str(200), addedIn: 39 },
        // v14 KYC / AML and affordability profile
        monthlyExpenses: { ...money('monthlyExpenses', { allowNull: true }), addedIn: 14 },
        idVerifiedAt: { ...ts(), addedIn: 14 },
        idVerifiedBy: { ...fk('Users', true), addedIn: 14 },
        idVerification: { ...json('idVerification'), addedIn: 14 }, // { method, result, reference, notes, nameOnId, dobOnId }
        isPep: { ...bool(false), addedIn: 14 }, // politically exposed person: enhanced due diligence
        riskRating: { ...str(10, false, { defaultValue: 'LOW' }), addedIn: 14 }, // LOW | MEDIUM | HIGH
        amlStatus: { ...str(20, false, { defaultValue: 'NOT_CHECKED' }), addedIn: 14 }, // NOT_CHECKED | CLEAR | POSSIBLE_MATCH | CONFIRMED_MATCH
        amlCheckedAt: { ...ts(), addedIn: 14 },
        amlMatches: { ...json('amlMatches'), addedIn: 14 },
        amlReviewedBy: { ...fk('Users', true), addedIn: 14 },
        amlReviewNotes: { ...str(500), addedIn: 14 },
        // v43 BoG KYC: ID expiry, employment and source of funds, periodic review by risk rating
        idExpiryDate: { ...date(), addedIn: 43 },
        employer: { ...str(150), addedIn: 43 },
        employmentType: { ...str(20), addedIn: 43 }, // EMPLOYMENT_TYPES
        sourceOfFunds: { ...str(200), addedIn: 43 },
        kycReviewDue: { ...date(), addedIn: 43 }, // next periodic KYC review (set when verified and at each review)
        kycReviewedAt: { ...ts(), addedIn: 43 },
        kycReviewedBy: { ...fk('Users', true), addedIn: 43 },
        // v45 related parties (staff, directors, shareholders and their relatives): loans approved by head office
        relatedParty: { ...str(20), addedIn: 45 }, // RELATED_PARTY_TYPES; null = not related
        relatedTo: { ...str(150), addedIn: 45 }, // the staff member, director or shareholder they are, or are related to
        relatedUserId: { ...fk('Users', true), addedIn: 45 }, // that person's login, when they have one: never handles this customer's loans
        // v49 secure disposal after the retention period: personal data removed, financial records kept
        anonymisedAt: { ...ts(), addedIn: 49 },
        anonymisedBy: { ...fk('Users', true), addedIn: 49 },
        // v51 enhanced due diligence (high risk and PEPs): source of wealth and a senior officer's approval
        sourceOfWealth: { ...str(500), addedIn: 51 },
        eddApprovedAt: { ...ts(), addedIn: 51 },
        eddApprovedBy: { ...fk('Users', true), addedIn: 51 },
        eddNotes: { ...str(1000), addedIn: 51 },
        sector: { ...str(20), addedIn: 55 }, // BUSINESS_SECTORS: what the customer's business does
      },
      indexes: [{ unique: true, fields: ['customerNo'] }, { fields: ['branchId'] }, { fields: ['officerId'] }, { fields: ['phone'] }, { fields: ['externalRef'], addedIn: 12, name: 'ix_customers_external_ref' }],
    },
    {
      model: 'Guarantor',
      table: 'Guarantors',
      attributes: {
        id,
        customerId: fk('Customers'),
        name: str(150, false),
        phone: str(40, false),
        relationship: str(60),
        idNumber: str(40),
        address: str(255),
        occupation: str(120),
      },
      indexes: [{ fields: ['customerId'] }],
    },
    {
      model: 'CustomerDocument',
      table: 'CustomerDocuments',
      attributes: {
        id,
        customerId: fk('Customers'),
        docType: str(40, false),
        fileName: str(255, false),
        storedName: str(255, false),
        mimeType: str(100, false),
        size: int(0),
        uploadedBy: fk('Users', true),
      },
      indexes: [{ fields: ['customerId'] }],
    },
    {
      // v14 savings products: regular savings (with or without interest), fixed deposits and susu
      model: 'SavingsProduct',
      table: 'SavingsProducts',
      addedIn: 14,
      attributes: {
        id,
        code: str(20, false),
        name: str(120, false),
        kind: str(15, false), // SAVINGS | FIXED_DEPOSIT | SUSU
        ratePct: { ...rate(false), defaultValue: 0 }, // yearly interest
        minBalance: money('minBalance'), // savings: kept in the account; fixed deposit: smallest deposit
        termMonths: int(0, true), // fixed deposit: default term (any term from the product's list may be chosen)
        terms: str(60), // fixed deposit: allowed terms in months, e.g. "3,6,12"
        breakPenaltyPct: { ...rate(), defaultValue: 50 }, // fixed deposit broken early: share of the earned interest forfeited
        susuCommissionDays: int(1, true), // susu: days of contribution kept as commission each cycle
        susuCycleDays: int(31, true),
        description: text(),
        active: bool(true),
      },
      indexes: [{ unique: true, fields: ['code'], name: 'ux_savings_products_code' }],
    },
    {
      model: 'Account',
      table: 'Accounts',
      attributes: {
        id,
        accountNo: str(20, false),
        customerId: fk('Customers'),
        branchId: fk('Branches'),
        type: str(10, false),
        status: str(20, false, { defaultValue: 'ACTIVE' }),
        balance: money('balance'),
        openedDate: date(false),
        closedDate: date(),
        openedBy: fk('Users', true),
        // v14: savings product (interest), and susu: the agreed daily contribution and the current cycle start
        savingsProductId: { ...fk('SavingsProducts', true), addedIn: 14 },
        susuDailyAmount: { ...money('susuDailyAmount', { allowNull: true }), addedIn: 14 },
        susuCycleStart: { ...date(), addedIn: 14 },
        agentId: { ...fk('Users', true), addedIn: 14 }, // susu collector
      },
      indexes: [{ unique: true, fields: ['accountNo'] }, { fields: ['customerId'] }],
    },
    {
      model: 'CompanyBankAccount',
      table: 'CompanyBankAccounts',
      addedIn: 2,
      attributes: {
        id,
        bankName: str(120, false),
        bankBranch: str(120),
        accountName: str(150, false),
        accountNumber: str(40, false),
        branchId: fk('Branches', true),
        active: bool(true),
      },
      indexes: [{ unique: true, fields: ['bankName', 'accountNumber'] }],
    },
    // Group lending (solidarity groups). Defined before Loans: Loans.groupLoanId references GroupLoans.
    {
      model: 'Group',
      table: 'Groups',
      addedIn: 8,
      attributes: {
        id,
        groupNo: str(20, false),
        name: str(120, false),
        branchId: fk('Branches'),
        officerId: fk('Users', true),
        meetingDay: str(10), // MONDAY … SUNDAY
        meetingFrequency: str(10), // WEEKLY, BIWEEKLY, MONTHLY
        meetingPlace: str(200),
        formedDate: date(),
        status: str(10, false, { defaultValue: 'ACTIVE' }), // ACTIVE | INACTIVE
        notes: str(500),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['groupNo'], name: 'ux_groups_no' }, { fields: ['branchId'], name: 'ix_groups_branch' }, { fields: ['officerId'], name: 'ix_groups_officer' }],
    },
    {
      model: 'GroupMember',
      table: 'GroupMembers',
      addedIn: 8,
      attributes: {
        id,
        groupId: fk('Groups'),
        customerId: fk('Customers'),
        role: str(12, false, { defaultValue: 'MEMBER' }), // LEADER | SECRETARY | TREASURER | MEMBER
        joinedDate: date(false),
        leftDate: date(),
        active: bool(true),
      },
      indexes: [{ fields: ['groupId'], name: 'ix_group_members_group' }, { fields: ['customerId'], name: 'ix_group_members_customer' }],
    },
    {
      model: 'GroupLoan',
      table: 'GroupLoans',
      addedIn: 8,
      attributes: {
        id,
        groupLoanNo: str(20, false),
        groupId: fk('Groups'),
        productId: fk('CreditProducts'),
        branchId: fk('Branches'),
        officerId: fk('Users', true),
        frequency: str(10, false),
        instalments: int(1),
        purpose: str(255),
        applicationDate: date(false),
        requestedFirstRepaymentDate: date(),
        status: str(20, false, { defaultValue: 'PENDING' }), // follows the member loans
        principal: money('principal'),
        memberCount: int(0),
        disbursementDate: date(),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['groupLoanNo'], name: 'ux_group_loans_no' }, { fields: ['groupId'], name: 'ix_group_loans_group' }, { fields: ['status'], name: 'ix_group_loans_status' }],
    },
    {
      model: 'GroupRepayment',
      table: 'GroupRepayments',
      addedIn: 8,
      attributes: {
        id,
        receiptNo: str(20, false),
        groupLoanId: fk('GroupLoans'),
        amount: money('amount'),
        paymentDate: date(false),
        method: str(20, false),
        reference: str(100),
        notes: str(500),
        receivedBy: fk('Users', true),
        reversed: bool(false),
        reversedAt: ts(),
        reversedBy: fk('Users', true),
        reversalReason: str(500),
      },
      indexes: [{ unique: true, fields: ['receiptNo'], name: 'ux_group_repayments_receipt' }, { fields: ['groupLoanId'], name: 'ix_group_repayments_loan' }],
    },
    {
      model: 'Loan',
      table: 'Loans',
      attributes: {
        id,
        loanNo: str(20, false),
        customerId: fk('Customers'),
        accountId: fk('Accounts', true),
        productId: fk('CreditProducts'),
        branchId: fk('Branches'),
        officerId: fk('Users', true),
        guarantorId: fk('Guarantors', true),
        groupLoanId: { ...fk('GroupLoans', true), addedIn: 8 },
        principal: money('principal'),
        ratePct: rate(false),
        rateBasis: str(20, false),
        interestMethod: str(20, false),
        frequency: str(10, false),
        instalments: int(1),
        graceDays: int(0), // grace length, frozen from the product at application
        graceUnit: { ...str(10, false, { defaultValue: 'DAYS' }), addedIn: 5 },
        graceEndDate: { ...date(), addedIn: 5 },
        purpose: str(255),
        terms: json('terms'),
        applicationDate: date(false),
        requestedFirstRepaymentDate: date(),
        status: str(20, false, { defaultValue: 'PENDING' }),
        approvedAt: ts(),
        approvedBy: fk('Users', true),
        approvalNotes: str(500),
        rejectedAt: ts(),
        rejectedBy: fk('Users', true),
        rejectionReason: str(500),
        disbursementDate: date(),
        disbursedBy: fk('Users', true),
        disbursementMethod: str(20),
        disbursementReference: str(100),
        disbursementBankAccountId: { ...fk('CompanyBankAccounts', true), addedIn: 2 },
        netDisbursement: money('netDisbursement'),
        firstRepaymentDate: date(),
        maturityDate: date(),
        ...moneyCols(
          'totalInterest',
          'totalCharges',
          'upfrontCharges',
          'totalRepayable',
          'principalOutstanding',
          'interestOutstanding',
          'chargesOutstanding',
          'penaltyOutstanding',
          'totalOutstanding',
          'arrearsAmount',
          'totalPaid',
          'writeOffAmount',
        ),
        daysPastDue: int(0),
        parBucket: str(20, false, { defaultValue: 'CURRENT' }),
        isDefaulted: bool(false),
        defaultedDate: date(),
        lastRepaymentDate: date(),
        nextDueDate: date(),
        closedDate: date(),
        writtenOffDate: date(),
        writtenOffBy: fk('Users', true),
        writeOffReason: str(500),
        createdBy: fk('Users', true),
        // v9: processing fee + cash collateral paid before approval. collateralHeld is the part still
        // locked in the customer's savings account (reduced when applied to the loan, 0 once released).
        processingFee: { ...money('processingFee'), addedIn: 9 }, // from v14: the registration fee paid
        supportFee: { ...money('supportFee'), addedIn: 14 }, // software support fee collected for the vendor
        collateralAmount: { ...money('collateralAmount'), addedIn: 9 },
        collateralHeld: { ...money('collateralHeld'), addedIn: 9 },
        collateralReleasedDate: { ...date(), addedIn: 9 },
        collateralAdded: { ...money('collateralAdded'), addedIn: 24 }, // v24: cash collateral added after the fee & collateral receipt (not on it)
        // v27: part of the fee & collateral receipt's collateral the customer already had, so not paid in then: free
        // savings locked for this loan, and collateral moved over from the loan this one tops up (moved back if rejected)
        collateralFromSavings: { ...money('collateralFromSavings'), addedIn: 27 },
        collateralCarried: { ...money('collateralCarried'), addedIn: 27 },
        upfrontReceiptNo: { ...str(20), addedIn: 9 },
        upfrontPaidDate: { ...date(), addedIn: 9 },
        upfrontPaidAt: { ...ts(), addedIn: 22 }, // v22: when the fee and collateral were recorded (time of payment)
        upfrontMethod: { ...str(20), addedIn: 9 },
        upfrontReference: { ...str(100), addedIn: 9 },
        upfrontReceivedBy: { ...fk('Users', true), addedIn: 9 },
        // v12: loans in progress brought over from the previous system
        externalRef: { ...str(60), addedIn: 12 },
        migratedAt: { ...ts(), addedIn: 12 },
        // v13: amount-based approvals (committee loans need two), arrears follow-up, restructure and top-up
        approvals: { ...json('approvals'), addedIn: 13 }, // [{ userId, name, role, at, notes }]
        recoveryOfficerId: { ...fk('Users', true), addedIn: 13 },
        restructuredFromId: { ...fk('Loans', true), addedIn: 13 },
        topUpOfLoanId: { ...fk('Loans', true), addedIn: 13 },
        recoveredAmount: { ...money('recoveredAmount'), addedIn: 13 },
        // v14: affordability at application and the credit score
        affordability: { ...json('affordability'), addedIn: 14 }, // { income, expenses, otherDebts, instalmentMonthly, dtiPct, disposable }
        creditScore: { ...int(null, true), addedIn: 14 },
        scoreDetails: { ...json('scoreDetails'), addedIn: 14 },
        // v46 the customer's acceptance of the terms issued: when, how, witness, the signed copy (see LoanDocuments)
        termsAcceptedAt: { ...ts(), addedIn: 46 },
        termsAcceptance: { ...json('termsAcceptance'), addedIn: 46 }, // { method, acceptedDate, witnessName, signedDocumentId, keyFactsDocId, agreementDocId, notes, by }
        // The loan officer's recommendation on the application (RECOMMENDATIONS) and why.
        recommendation: { ...str(20), addedIn: 50 },
        recommendationNotes: { ...str(1000), addedIn: 50 },
        recommendedBy: { ...fk('Users', true), addedIn: 50 },
        recommendedAt: { ...ts(), addedIn: 50 },
        productVersion: { ...int(null, true), addedIn: 52 }, // the product's version when the loan was applied for
        sector: { ...str(20), addedIn: 55 }, // BUSINESS_SECTORS: what the loan is for (the customer's sector unless chosen)
      },
      indexes: [
        { unique: true, fields: ['loanNo'] },
        { fields: ['customerId'] },
        { fields: ['branchId', 'status'] },
        { fields: ['officerId', 'status'] },
        { fields: ['status', 'daysPastDue'] },
        { fields: ['groupLoanId'], addedIn: 8, name: 'ix_loans_group_loan' },
        { fields: ['customerId', 'collateralHeld'], addedIn: 9, name: 'ix_loans_collateral' },
      ],
    },
    {
      model: 'LoanSchedule',
      table: 'LoanSchedules',
      attributes: {
        id,
        loanId: fk('Loans'),
        instalmentNo: int(1),
        dueDate: date(false),
        ...moneyCols('principalDue', 'interestDue', 'chargesDue', 'penaltyDue', 'principalPaid', 'interestPaid', 'chargesPaid', 'penaltyPaid'),
        penaltyLastDate: date(),
        status: str(10, false, { defaultValue: 'PENDING' }),
        paidDate: date(),
      },
      indexes: [{ unique: true, fields: ['loanId', 'instalmentNo'] }, { fields: ['dueDate', 'status'] }],
    },
    {
      model: 'Repayment',
      table: 'Repayments',
      attributes: {
        id,
        receiptNo: str(20, false),
        loanId: fk('Loans'),
        amount: money('amount'),
        paymentDate: date(false),
        method: str(20, false),
        reference: str(100),
        ...moneyCols('principalPaid', 'interestPaid', 'chargesPaid', 'penaltyPaid'),
        notes: str(500),
        receivedBy: fk('Users', true),
        reversed: bool(false),
        reversedAt: ts(),
        reversedBy: fk('Users', true),
        reversalReason: str(500),
        groupRepaymentId: { ...fk('GroupRepayments', true), addedIn: 8 },
        clientRef: { ...str(60), addedIn: 13 }, // set by the offline field app so a synced payment is never posted twice
        isRecovery: { ...bool(false), addedIn: 13 }, // money recovered on a written-off loan (not allocated to the schedule)
      },
      indexes: [{ unique: true, fields: ['receiptNo'] }, { fields: ['loanId'] }, { fields: ['paymentDate'] }, { fields: ['groupRepaymentId'], addedIn: 8, name: 'ix_repayments_group' }, { fields: ['clientRef'], addedIn: 13, name: 'ix_repayments_client_ref' }],
    },
    {
      // v23: a payment made in the previous system on a loan brought over from it, itemised from the old
      // system's payment history. Together they make up part of the loan's "amount repaid before the import"
      // (Loans.terms.migration.amountPaid); no money moves in this app. Reversing one reduces that amount.
      model: 'PriorPayment',
      table: 'PriorPayments',
      addedIn: 23,
      attributes: {
        id,
        loanId: fk('Loans'),
        paymentDate: date(false),
        amount: money('amount'),
        reference: str(100), // the old system's receipt number
        method: str(20),
        notes: str(500),
        createdBy: fk('Users', true),
        reversed: bool(false),
        reversedAt: ts(),
        reversedBy: fk('Users', true),
        reversalReason: str(500),
      },
      indexes: [{ fields: ['loanId'], name: 'ix_prior_payments_loan' }],
    },
    {
      model: 'RepaymentAllocation',
      table: 'RepaymentAllocations',
      timestamps: false,
      attributes: {
        id,
        repaymentId: fk('Repayments'),
        scheduleId: fk('LoanSchedules'),
        instalmentNo: int(1),
        component: str(10, false),
        amount: money('amount'),
      },
      indexes: [{ fields: ['repaymentId'] }, { fields: ['scheduleId'] }],
    },
    {
      model: 'AccountTransaction',
      table: 'AccountTransactions',
      attributes: {
        id,
        accountId: fk('Accounts'),
        loanId: fk('Loans', true),
        repaymentId: fk('Repayments', true),
        txnDate: date(false),
        type: str(30, false),
        direction: str(6, false),
        amount: money('amount'),
        balanceAfter: money('balanceAfter'),
        reference: str(100),
        narration: str(255),
        reversalOfId: fk('AccountTransactions', true),
        postedBy: fk('Users', true),
      },
      indexes: [{ fields: ['accountId', 'id'] }, { fields: ['loanId'] }, { fields: ['txnDate'] }],
    },
    {
      model: 'DisbursementCheque',
      table: 'DisbursementCheques',
      addedIn: 2,
      attributes: {
        id,
        loanId: fk('Loans'),
        bankAccountId: fk('CompanyBankAccounts'),
        chequeNumber: str(30, false),
        chequeDate: date(false),
        payeeName: str(150, false),
        amount: money('amount'),
        issuedBy: fk('Users', true),
        // v3: clearing / cancellation tracking. A cancelled cheque can be replaced by a new one for the same loan.
        status: { ...str(12, false, { defaultValue: 'ISSUED' }), addedIn: 3 },
        clearedDate: { ...date(), addedIn: 3 },
        cancelledDate: { ...date(), addedIn: 3 },
        cancelReason: { ...str(255), addedIn: 3 },
        statusBy: { ...fk('Users', true), addedIn: 3 },
        statusAt: { ...ts(), addedIn: 3 },
        replacesChequeId: { ...fk('DisbursementCheques', true), addedIn: 3 },
      },
      indexes: [
        { unique: true, fields: ['loanId'], removedIn: 3, name: 'disbursement_cheques_loan_id' },
        { fields: ['loanId'], addedIn: 3, name: 'ix_disbursement_cheques_loan' },
        { fields: ['status'], addedIn: 3, name: 'ix_disbursement_cheques_status' },
        { unique: true, fields: ['bankAccountId', 'chequeNumber'] },
        { fields: ['chequeDate'] },
      ],
    },
    {
      model: 'EodRun',
      table: 'EodRuns',
      attributes: {
        id,
        runDate: date(false),
        status: str(20, false),
        loansProcessed: int(0),
        ...moneyCols('penaltiesAccrued'),
        newDefaulters: int(0),
        startedAt: ts(false),
        finishedAt: ts(),
        triggeredBy: fk('Users', true),
        error: text(),
      },
      indexes: [{ unique: true, fields: ['runDate'] }],
    },
    // "Ask SikaDesk" analytics assistant (natural-language questions answered from the reports).
    {
      model: 'AiConversation',
      table: 'AiConversations',
      addedIn: 7,
      attributes: {
        id,
        userId: fk('Users'),
        title: str(200, false),
        messages: json('messages'), // Claude API turns, replayed unchanged (thinking blocks, tool results)
        display: json('display'), // what the chat page shows: questions, answers, charts, tables
        questionCount: int(0),
      },
      indexes: [{ fields: ['userId', 'updatedAt'], name: 'ix_ai_conversations_user' }],
    },
    {
      // v32: every question put to Sikaba and its answer, for administrators (Sikaba chat history).
      model: 'SikabaMessage',
      table: 'SikabaMessages',
      addedIn: 32,
      updatedAt: false,
      attributes: {
        id,
        userId: fk('Users'),
        conversationKey: str(36, false), // the browser's id for one conversation (New conversation starts another)
        question: text(),
        answer: text(),
        screen: str(300),
        status: str(20, false), // ok | refused | error | stopped | limit
        answeredAt: ts(),
      },
      indexes: [{ fields: ['createdAt'], name: 'ix_sikaba_messages_created' }, { fields: ['conversationKey'], name: 'ix_sikaba_messages_conversation' }, { fields: ['userId', 'createdAt'], name: 'ix_sikaba_messages_user' }],
    },
    {
      model: 'AiUsage',
      table: 'AiUsages',
      addedIn: 7,
      updatedAt: false,
      attributes: {
        id,
        userId: fk('Users'),
        conversationId: fk('AiConversations', true),
        model: str(60, false),
        inputTokens: int(0),
        outputTokens: int(0),
        cacheReadTokens: int(0),
        cacheWriteTokens: int(0),
        costMicroUsd: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0, get() { return Number(this.getDataValue('costMicroUsd') ?? 0); } },
        status: str(20, false), // ok | refused | error | limit
        // v31: which assistant: null = Ask SikaDesk (analytics), 'sikaba' = Sikaba (the guide to the app)
        feature: { ...str(20), addedIn: 31 },
      },
      indexes: [{ fields: ['createdAt'], name: 'ix_ai_usages_created' }, { fields: ['userId', 'createdAt'], name: 'ix_ai_usages_user' }],
    },
    {
      model: 'AuditLog',
      table: 'AuditLogs',
      updatedAt: false,
      attributes: {
        id,
        userId: fk('Users', true),
        action: str(60, false),
        entityType: str(40, false),
        entityId: str(40),
        details: json('details'),
        ip: str(64),
        // v18: where the action came from — device (from the browser) and location (the device's own GPS, when
        // the user allows it; accuracy in metres)
        device: { ...str(160), addedIn: 18 },
        userAgent: { ...str(400), addedIn: 18 },
        latitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true, addedIn: 18 },
        longitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true, addedIn: 18 },
        locationAccuracy: { ...int(null, true), addedIn: 18 },
        // v56 tamper evidence: entries are sealed in order into a hash chain (lib/audit-chain.js); changing or
        // deleting a sealed entry breaks the chain from that point
        chainNo: { ...int(null, true), addedIn: 56 },
        prevHash: { ...str(64), addedIn: 56 },
        hash: { ...str(64), addedIn: 56 },
      },
      indexes: [{ fields: ['entityType', 'entityId'] }, { fields: ['createdAt'] }, { fields: ['chainNo'], addedIn: 56, name: 'ix_audit_chain_no' }],
    },
    // --- v10: accounting (general ledger) ---------------------------------------------------------------
    {
      model: 'GlAccount',
      table: 'GlAccounts',
      addedIn: 10,
      attributes: {
        id,
        code: str(20, false),
        name: str(120, false),
        type: str(10, false), // ASSET | LIABILITY | EQUITY | INCOME | EXPENSE
        // Accounts the posting rules use are found by systemKey (CASH and BANK also by branch / bank account).
        systemKey: str(40),
        branchId: fk('Branches', true),
        bankAccountId: fk('CompanyBankAccounts', true),
        isCash: bool(false), // cash, bank and mobile money: appear in the cash book and cash position
        description: str(255),
        active: bool(true),
        // v37: an expense account offered as a category on the Expenses page (switched off there, not deactivated:
        // an account with spending this year still has a balance).
        expenseCategory: { ...bool(true), addedIn: 37 },
      },
      indexes: [{ unique: true, fields: ['code'], name: 'ux_gl_accounts_code' }, { fields: ['systemKey'], name: 'ix_gl_accounts_system_key' }],
    },
    {
      model: 'Journal',
      table: 'Journals',
      addedIn: 10,
      attributes: {
        id,
        journalNo: str(20, false),
        date: date(false),
        branchId: fk('Branches', true),
        // Where it came from: DISBURSEMENT, REPAYMENT, ... (automatic) or PAYMENT, RECEIPT, TRANSFER, JOURNAL,
        // OPENING, CASH_COUNT, PROVISION, YEAR_END (entered or run by the accountant).
        sourceType: str(30, false),
        sourceId: str(40),
        narration: str(255, false),
        status: str(12, false, { defaultValue: 'POSTED' }), // PENDING (awaiting approval) | POSTED | REJECTED
        total: money('total'),
        payee: str(150),
        paymentMethod: str(20),
        reference: str(100),
        attachmentFile: str(255),
        attachmentName: str(255),
        attachmentMime: str(100),
        details: json('details'),
        reversalOfId: fk('Journals', true),
        createdBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
        rejectedReason: str(255),
      },
      indexes: [
        { unique: true, fields: ['journalNo'], name: 'ux_journals_no' },
        { fields: ['date'], name: 'ix_journals_date' },
        { fields: ['sourceType', 'sourceId'], name: 'ix_journals_source' },
        { fields: ['status'], name: 'ix_journals_status' },
      ],
    },
    {
      model: 'JournalLine',
      table: 'JournalLines',
      addedIn: 10,
      timestamps: false,
      attributes: {
        id,
        journalId: fk('Journals'),
        accountId: fk('GlAccounts'),
        branchId: fk('Branches', true),
        debit: money('debit'),
        credit: money('credit'),
        memo: str(255),
      },
      indexes: [{ fields: ['journalId'], name: 'ix_journal_lines_journal' }, { fields: ['accountId'], name: 'ix_journal_lines_account' }],
    },
    {
      model: 'CashCount',
      table: 'CashCounts',
      addedIn: 10,
      attributes: {
        id,
        accountId: fk('GlAccounts'),
        branchId: fk('Branches', true),
        date: date(false),
        expected: money('expected'),
        counted: money('counted'),
        variance: money('variance'),
        notes: str(500),
        status: str(12, false, { defaultValue: 'PENDING' }), // PENDING | APPROVED | REJECTED
        countedBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
        journalId: fk('Journals', true),
      },
      indexes: [{ fields: ['accountId', 'date'], name: 'ix_cash_counts_account_date' }],
    },
    {
      // v33: a loan officer's account of a day's collections: the money handed over by method, against what was
      // recorded. One per officer and day; the figures recorded are kept as they stood when it was taken.
      model: 'CollectionAccount',
      table: 'CollectionAccounts',
      addedIn: 33,
      attributes: {
        id,
        officerId: fk('Users'),
        branchId: fk('Branches', true),
        date: date(false),
        lines: json('lines'), // [{ method, recorded, declared }]
        includedIds: json('includedIds'), // repayments recorded by office staff that the officer collected
        receiptCount: int(0),
        recorded: money('recorded'),
        declared: money('declared'),
        difference: money('difference'), // declared - recorded
        status: str(12, false), // AGREED | SHORT | OVER | METHOD (the total agrees, the methods don't)
        notes: str(500),
        takenBy: fk('Users'),
      },
      indexes: [{ unique: true, fields: ['officerId', 'date'], name: 'ux_collection_accounts_officer_date' }, { fields: ['date'], name: 'ix_collection_accounts_date' }],
    },
    {
      model: 'BankStatementLine',
      table: 'BankStatementLines',
      addedIn: 10,
      attributes: {
        id,
        accountId: fk('GlAccounts'),
        date: date(false),
        description: str(255),
        reference: str(100),
        amount: { ...money('amount'), allowNull: false }, // + money into the bank, − money out
        batch: str(40),
        matchedLineId: fk('JournalLines', true),
        matchedBy: fk('Users', true),
        matchedAt: ts(),
        createdBy: fk('Users', true),
      },
      indexes: [{ fields: ['accountId', 'date'], name: 'ix_bank_lines_account_date' }, { fields: ['matchedLineId'], name: 'ix_bank_lines_matched' }],
    },
    // --- v11: fixed assets, budgets, payroll, suppliers and bills -----------------------------------------
    {
      model: 'FixedAsset',
      table: 'FixedAssets',
      addedIn: 11,
      attributes: {
        id,
        assetNo: str(20, false),
        name: str(150, false),
        category: str(20, false),
        branchId: fk('Branches', true),
        serialNo: str(80),
        location: str(150),
        custodian: str(120),
        acquisitionDate: date(false),
        cost: money('cost'),
        residualValue: money('residualValue'),
        method: str(20, false, { defaultValue: 'STRAIGHT_LINE' }), // STRAIGHT_LINE | REDUCING_BALANCE
        usefulLifeMonths: int(36),
        ratePct: rate(), // reducing balance: % a year
        accumulatedDepreciation: money('accumulatedDepreciation'),
        depreciatedThrough: date(),
        status: str(20, false, { defaultValue: 'ACTIVE' }), // ACTIVE | DISPOSED
        disposalDate: date(),
        disposalProceeds: money('disposalProceeds', { allowNull: true }),
        notes: str(500),
        journalId: fk('Journals', true),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['assetNo'], name: 'ux_fixed_assets_no' }, { fields: ['status'], name: 'ix_fixed_assets_status' }],
    },
    {
      model: 'Budget',
      table: 'Budgets',
      addedIn: 11,
      attributes: {
        id,
        name: str(120, false),
        yearStart: date(false), // first day of the financial year
        branchId: fk('Branches', true), // null = whole company
        lines: json('lines'), // [{ accountId, amounts: [12 monthly amounts in minor units] }]
        status: str(12, false, { defaultValue: 'DRAFT' }), // DRAFT | APPROVED
        createdBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
      },
      indexes: [{ fields: ['yearStart'], name: 'ix_budgets_year' }],
    },
    {
      model: 'Employee',
      table: 'Employees',
      addedIn: 11,
      attributes: {
        id,
        staffNo: str(20, false),
        firstName: str(80, false),
        lastName: str(80, false),
        branchId: fk('Branches', true),
        userId: fk('Users', true),
        position: str(120),
        phone: str(40),
        email: str(150),
        ghanaCard: str(40), // also the TIN for PAYE
        ssnitNo: str(40),
        bankName: str(120),
        bankAccount: str(40),
        momoNumber: str(40),
        basicSalary: money('basicSalary'),
        allowances: json('allowances'), // [{ name, amount, taxable }]
        deductions: json('deductions'), // [{ name, amount }] after tax: staff loan, welfare, union dues...
        ssnitExempt: bool(false),
        startDate: date(),
        endDate: date(),
        active: bool(true),
      },
      indexes: [{ unique: true, fields: ['staffNo'], name: 'ux_employees_staff_no' }],
    },
    {
      model: 'PayrollRun',
      table: 'PayrollRuns',
      addedIn: 11,
      attributes: {
        id,
        period: str(7, false), // YYYY-MM
        status: str(12, false, { defaultValue: 'DRAFT' }), // DRAFT | APPROVED | PAID
        ...moneyCols('totalGross', 'totalSsnitEmployee', 'totalSsnitEmployer', 'totalPaye', 'totalDeductions', 'totalNet'),
        rates: json('rates'), // the statutory rates used
        createdBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
        journalId: fk('Journals', true),
        paidDate: date(),
        paidBy: fk('Users', true),
        paymentJournalId: fk('Journals', true),
      },
      indexes: [{ unique: true, fields: ['period'], name: 'ux_payroll_runs_period' }],
    },
    {
      model: 'Payslip',
      table: 'Payslips',
      addedIn: 11,
      attributes: {
        id,
        runId: fk('PayrollRuns'),
        employeeId: fk('Employees'),
        branchId: fk('Branches', true),
        basic: money('basic'),
        allowances: json('allowances'),
        ...moneyCols('gross', 'ssnitEmployee', 'ssnitEmployer', 'tier1', 'tier2', 'taxable', 'paye', 'otherDeductions', 'net'),
        deductions: json('deductions'),
      },
      indexes: [{ fields: ['runId'], name: 'ix_payslips_run' }, { fields: ['employeeId'], name: 'ix_payslips_employee' }],
    },
    {
      model: 'Supplier',
      table: 'Suppliers',
      addedIn: 11,
      attributes: {
        id,
        name: str(150, false),
        tin: str(40),
        phone: str(40),
        email: str(150),
        address: str(255),
        bankName: str(120),
        bankAccount: str(40),
        momoNumber: str(40),
        whtCategory: str(20, false, { defaultValue: 'NONE' }), // NONE | GOODS | WORKS | SERVICES | RENT_RESIDENTIAL | RENT_COMMERCIAL
        active: bool(true),
      },
      indexes: [{ fields: ['name'], name: 'ix_suppliers_name' }],
    },
    {
      model: 'Bill',
      table: 'Bills',
      addedIn: 11,
      attributes: {
        id,
        billNo: str(20, false),
        supplierId: fk('Suppliers'),
        branchId: fk('Branches', true),
        invoiceNo: str(60),
        billDate: date(false),
        dueDate: date(false),
        description: str(255),
        lines: json('lines'), // [{ accountId, description, amount }] before tax
        taxes: json('taxes'), // [{ code, name, rate, amount }]
        ...moneyCols('subtotal', 'taxTotal', 'total', 'paid'),
        status: str(12, false, { defaultValue: 'PENDING' }), // PENDING | OPEN | PAID | VOID | REJECTED
        journalId: fk('Journals', true),
        createdBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
        voidReason: str(255),
      },
      indexes: [{ unique: true, fields: ['billNo'], name: 'ux_bills_no' }, { fields: ['supplierId', 'status'], name: 'ix_bills_supplier' }],
    },
    // --- v13: SMS, mobile money, arrears follow-up, waivers, commission -------------------------------------
    {
      // v20: a message the institution sent to many customers and/or staff at once
      model: 'Broadcast',
      table: 'Broadcasts',
      addedIn: 20,
      attributes: {
        id,
        body: str(640, false),
        audience: json('audience'), // { customers: {...filters} | null, staff: {...filters} | null }
        branchId: fk('Branches', true), // the sender's branch when their reach is one branch
        recipients: int(0), // messages queued
        excluded: int(0), // opted out, no valid number, or the same number twice
        createdBy: fk('Users', true), // null: sent by the system (holiday greetings)
        holidayDate: { ...date(), addedIn: 21 }, // a holiday greeting: the day it was for (sent once)
      },
      indexes: [{ fields: ['createdAt'], name: 'ix_broadcasts_created' }, { fields: ['holidayDate'], name: 'ix_broadcasts_holiday', addedIn: 21 }],
    },
    {
      model: 'SmsMessage',
      table: 'SmsMessages',
      addedIn: 13,
      attributes: {
        id,
        customerId: fk('Customers', true),
        loanId: fk('Loans', true),
        phone: str(40, false),
        event: str(30, false), // REPAYMENT, DISBURSEMENT, DUE_REMINDER, ARREARS, PROMISE, CUSTOM
        body: str(640, false),
        status: str(12, false, { defaultValue: 'QUEUED' }), // QUEUED | SENT | FAILED | SKIPPED
        provider: str(20),
        providerRef: str(120),
        error: str(255),
        attempts: int(0),
        dedupeKey: str(120), // one reminder per loan, event and day
        sentAt: ts(),
        createdBy: fk('Users', true),
        // v20: a message sent as part of a broadcast, and the staff member it went to (staff are not customers)
        broadcastId: { ...fk('Broadcasts', true), addedIn: 20 },
        userId: { ...fk('Users', true), addedIn: 20 },
        // v38: delivery report from the provider, after it accepted the message
        delivery: { ...str(16), addedIn: 38 }, // DELIVERED | NOT_DELIVERED | PENDING | OTHER (null: no report yet)
        deliveryNote: { ...str(255), addedIn: 38 }, // the provider's own status words / reason
        deliveredAt: { ...ts(), addedIn: 38 }, // when the report came in
        // v40: how many texts the message took when it was sent (a long message is two or more)
        parts: { ...int(null, true), addedIn: 40 },
      },
      indexes: [{ fields: ['status', 'id'], name: 'ix_sms_status' }, { fields: ['dedupeKey'], name: 'ix_sms_dedupe' }, { fields: ['customerId'], name: 'ix_sms_customer' }, { fields: ['broadcastId'], name: 'ix_sms_broadcast', addedIn: 20 }, { fields: ['providerRef'], name: 'ix_sms_provider_ref', addedIn: 38 }],
    },
    {
      model: 'MomoTransaction',
      table: 'MomoTransactions',
      addedIn: 13,
      attributes: {
        id,
        kind: str(12, false), // COLLECTION | DISBURSEMENT
        referenceId: str(40, false), // X-Reference-Id (UUID) sent to MTN
        externalId: str(60),
        loanId: fk('Loans', true),
        customerId: fk('Customers', true),
        phone: str(20, false),
        amount: money('amount'),
        currency: str(3, false, { defaultValue: 'GHS' }),
        status: str(12, false, { defaultValue: 'PENDING' }), // PENDING | SUCCESSFUL | FAILED
        reason: str(255),
        financialTransactionId: str(60),
        payload: json('payload'), // what to do on success (disbursement terms)
        repaymentId: fk('Repayments', true),
        initiatedBy: fk('Users', true),
        completedAt: ts(),
        lastCheckedAt: ts(),
      },
      indexes: [{ unique: true, fields: ['referenceId'], name: 'ux_momo_reference' }, { fields: ['status'], name: 'ix_momo_status' }, { fields: ['loanId'], name: 'ix_momo_loan' }],
    },
    {
      model: 'CollectionAction',
      table: 'CollectionActions',
      addedIn: 13,
      attributes: {
        id,
        loanId: fk('Loans'),
        branchId: fk('Branches', true),
        type: str(12, false), // CALL | VISIT | SMS | LETTER | NOTE | PROMISE
        outcome: str(30), // REACHED, NO_ANSWER, WRONG_NUMBER, PROMISED, PAID, REFUSED, NOT_FOUND ...
        note: str(1000),
        promiseDate: date(),
        promiseAmount: money('promiseAmount', { allowNull: true }),
        promiseStatus: str(10), // OPEN | KEPT | BROKEN
        nextActionDate: date(),
        latitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true },
        longitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true },
        clientRef: str(60),
        createdBy: fk('Users', true),
      },
      indexes: [{ fields: ['loanId'], name: 'ix_collection_actions_loan' }, { fields: ['promiseStatus', 'promiseDate'], name: 'ix_collection_actions_promise' }, { fields: ['clientRef'], name: 'ix_collection_actions_client_ref' }],
    },
    {
      model: 'Waiver',
      table: 'Waivers',
      addedIn: 13,
      attributes: {
        id,
        loanId: fk('Loans'),
        kind: str(20, false), // PENALTY | INTEREST | CHARGES | EARLY_SETTLEMENT
        amount: money('amount'),
        reason: str(500, false),
        status: str(12, false, { defaultValue: 'PENDING' }), // PENDING | APPROVED | REJECTED
        details: json('details'),
        requestedBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
      },
      indexes: [{ fields: ['loanId'], name: 'ix_waivers_loan' }, { fields: ['status'], name: 'ix_waivers_status' }],
    },
    {
      model: 'CommissionRun',
      table: 'CommissionRuns',
      addedIn: 13,
      attributes: {
        id,
        period: str(7, false),
        status: str(12, false, { defaultValue: 'DRAFT' }), // DRAFT | APPROVED
        lines: json('lines'),
        total: money('total'),
        rules: json('rules'),
        createdBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
      },
      indexes: [{ unique: true, fields: ['period'], name: 'ux_commission_period' }],
    },
    {
      // v14 non-cash collateral (vehicles, land documents, equipment ...) with what is held and where
      model: 'Collateral',
      table: 'Collaterals',
      addedIn: 14,
      attributes: {
        id,
        collateralNo: str(20, false),
        customerId: fk('Customers'),
        loanId: fk('Loans', true),
        branchId: fk('Branches'),
        type: str(20, false), // VEHICLE | LAND | BUILDING | EQUIPMENT | STOCK | HOUSEHOLD | SAVINGS_BOOK | OTHER
        description: str(255, false),
        ownerName: str(150),
        identifier: str(100), // registration number, plot number, serial number
        documentsHeld: str(500), // e.g. "Original title deed, indenture, site plan"
        storageLocation: str(150), // where the documents / item are kept
        marketValue: money('marketValue'),
        forcedSaleValue: money('forcedSaleValue'),
        valuationDate: date(),
        valuer: str(150),
        insuredUntil: date(),
        status: str(12, false, { defaultValue: 'HELD' }), // HELD | RELEASED | REALISED
        receivedDate: date(false),
        receivedBy: fk('Users', true),
        releasedDate: date(),
        releasedBy: fk('Users', true),
        releaseNotes: str(500),
        notes: str(1000),
      },
      indexes: [{ unique: true, fields: ['collateralNo'], name: 'ux_collaterals_no' }, { fields: ['customerId'], name: 'ix_collaterals_customer' }, { fields: ['loanId'], name: 'ix_collaterals_loan' }, { fields: ['status'], name: 'ix_collaterals_status' }],
    },
    {
      // v14 sanctions and politically-exposed-person lists customers are screened against
      model: 'WatchlistEntry',
      table: 'WatchlistEntries',
      addedIn: 14,
      attributes: {
        id,
        listName: str(30, false), // UN, OFAC, EU, UK, GHANA_PEP, LOCAL ...
        kind: str(10, false), // SANCTION | PEP
        name: str(200, false),
        aliases: str(1000),
        dateOfBirth: str(30),
        country: str(80),
        reference: str(80),
        tokens: str(400, false), // normalised name words, for matching
      },
      indexes: [{ fields: ['listName'], name: 'ix_watchlist_list' }],
    },
    {
      // v14 suspicious transaction reports for the Financial Intelligence Centre (restricted: no tipping off)
      model: 'SuspiciousReport',
      table: 'SuspiciousReports',
      addedIn: 14,
      attributes: {
        id,
        reportNo: str(20, false),
        customerId: fk('Customers'),
        loanId: fk('Loans', true),
        branchId: fk('Branches', true),
        grounds: str(2000, false),
        amount: money('amount', { allowNull: true }),
        status: str(12, false, { defaultValue: 'OPEN' }), // OPEN | SUBMITTED | CLOSED
        decision: str(1000),
        ficReference: str(80),
        submittedAt: ts(),
        createdBy: fk('Users', true),
        reviewedBy: fk('Users', true),
        reviewedAt: ts(),
      },
      indexes: [{ unique: true, fields: ['reportNo'], name: 'ux_str_no' }, { fields: ['status'], name: 'ix_str_status' }],
    },
    {
      // v14 credit bureau checks (entered from the bureau report until a bureau connection is set up)
      model: 'CreditCheck',
      table: 'CreditChecks',
      addedIn: 14,
      attributes: {
        id,
        customerId: fk('Customers'),
        loanId: fk('Loans', true),
        bureau: str(20, false), // XDS | HUDSON_PRICE | DNB | OTHER
        checkedDate: date(false),
        reference: str(80),
        consentGiven: bool(false),
        result: str(15, false), // CLEAR | MINOR_ISSUES | ADVERSE | NO_RECORD
        bureauScore: int(null, true),
        activeLoans: int(0, true),
        outstandingBalance: money('outstandingBalance', { allowNull: true }),
        monthlyRepayments: money('monthlyRepayments', { allowNull: true }), // owed to other lenders each month
        worstStatus: str(60),
        notes: str(1000),
        documentId: fk('CustomerDocuments', true),
        createdBy: fk('Users', true),
      },
      indexes: [{ fields: ['customerId', 'checkedDate'], name: 'ix_credit_checks_customer' }, { fields: ['loanId'], name: 'ix_credit_checks_loan' }],
    },
    {
      // v14 fixed (term) deposits
      model: 'FixedDeposit',
      table: 'FixedDeposits',
      addedIn: 14,
      attributes: {
        id,
        depositNo: str(20, false),
        customerId: fk('Customers'),
        branchId: fk('Branches'),
        productId: fk('SavingsProducts'),
        amount: money('amount'),
        ratePct: rate(false),
        termMonths: int(1),
        startDate: date(false),
        maturityDate: date(false),
        interestAtMaturity: money('interestAtMaturity'),
        fundedFrom: str(20, false), // CASH | SAVINGS | BANK_TRANSFER | MOBILE_MONEY
        status: str(12, false, { defaultValue: 'ACTIVE' }), // ACTIVE | PAID | BROKEN
        closedDate: date(),
        interestPaid: money('interestPaid'),
        paidTo: str(20), // SAVINGS | CASH
        rolloverOf: fk('FixedDeposits', true),
        createdBy: fk('Users', true),
        closedBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['depositNo'], name: 'ux_fixed_deposits_no' }, { fields: ['status', 'maturityDate'], name: 'ix_fixed_deposits_status' }, { fields: ['customerId'], name: 'ix_fixed_deposits_customer' }],
    },
    {
      // v14 the software vendor's monthly bill: the support fee on every loan processed in the month
      model: 'VendorInvoice',
      table: 'VendorInvoices',
      addedIn: 14,
      attributes: {
        id,
        period: str(7, false), // YYYY-MM the loans were processed in
        loans: int(0),
        amount: money('amount'),
        dueDate: date(false),
        status: str(10, false, { defaultValue: 'DUE' }), // DUE | CONFIRMING (payment recorded, waiting for the vendor) | PAID | NIL | CANCELLED (a yearly plan not paid in time)
        paidDate: date(),
        paidAmount: money('paidAmount'),
        penaltyPaid: money('penaltyPaid'),
        momoReference: str(80),
        paidBy: fk('Users', true),
        remindedOn: str(60), // dates reminders went out, e.g. "2026-12-01,2026-12-10"
        loanNos: text(),
        // v40: the monthly plan (price band by active loans) and texts above its allowance; amount = planFee + textsAmount.
        // Bills before v40 were loans × the support fee (loans, loanNos) and have no band.
        activeLoans: { ...int(null, true), addedIn: 40 }, // at the end of the month
        band: { ...str(10), addedIn: 40 }, // the band charged (PLAN_BANDS code, ENT for Enterprise)
        planListFee: { ...money('planListFee'), addedIn: 40 },
        planDiscount: { ...money('planDiscount'), addedIn: 40 },
        planFee: { ...money('planFee'), addedIn: 40 },
        feesCollected: { ...money('feesCollected'), addedIn: 40 }, // old per-loan support fees collected that month, used towards the bill
        textsIncluded: { ...int(null, true), addedIn: 40 }, // the allowance that month
        textsSent: { ...int(0), addedIn: 40 },
        extraTexts: { ...int(0), addedIn: 40 },
        textRate: { ...int(0), addedIn: 40 }, // pesewas per extra text
        textsAmount: { ...money('textsAmount'), addedIn: 40 },
        // v58: paid only once the vendor confirms the receipt number it issued for the payment.
        receiptNo: { ...str(40), addedIn: 58 },
        receiptEnteredAt: { ...ts(), addedIn: 58 },
        confirmedAt: { ...ts(), addedIn: 58 },
        rejectedReason: { ...str(300), addedIn: 58 }, // the vendor's reason when it last refused a payment
        // v59: the yearly plan (12 months for the price of 10). Its period is Y + the month it was asked for (Y202612);
        // its 12 months start when it is paid. A monthly bill for a month it covers charges only the extra texts.
        kind: { ...str(5, false, { defaultValue: 'MONTH' }), addedIn: 59 }, // MONTH | YEAR
        coversFrom: { ...str(7), addedIn: 59 }, // YEAR: first and last month covered (YYYY-MM)
        coversTo: { ...str(7), addedIn: 59 },
        yearMonthlyFee: { ...money('yearMonthlyFee'), addedIn: 59 }, // YEAR: the monthly plan fee it was priced at
        coveredById: { ...fk('VendorInvoices', true), addedIn: 59 }, // MONTH: the yearly plan that paid its plan fee
        paymentCharge: { ...money('paymentCharge'), addedIn: 61 }, // Paystack's charge added to the payment (paid by the company)
      },
      indexes: [{ unique: true, fields: ['period'], name: 'ux_vendor_invoices_period' }],
    },
    {
      // v14 monthly interest on savings and susu commission runs (one per month and kind)
      model: 'SavingsRun',
      table: 'SavingsRuns',
      addedIn: 14,
      attributes: {
        id,
        kind: str(15, false), // INTEREST | SUSU_COMMISSION
        period: str(10, false), // YYYY-MM (interest) or YYYY-MM-DD (susu: the run date)
        total: money('total'),
        accounts: int(0),
        lines: json('lines'),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['kind', 'period'], name: 'ux_savings_runs' }],
    },
    {
      // v26: automatic and manual backups (database + uploaded files), and their copy off the server.
      model: 'Backup',
      table: 'Backups',
      addedIn: 26,
      attributes: {
        id,
        trigger: str(10, false), // SCHEDULED | MANUAL
        requestedBy: fk('Users', true),
        status: str(10, false, { defaultValue: 'RUNNING' }), // RUNNING | OK | FAILED
        startedAt: ts(false),
        finishedAt: ts(),
        stamp: str(20, false), // YYYYMMDD-HHMMSS, as in the file names
        dbFile: str(200),
        dbBytes: { type: DataTypes.BIGINT, allowNull: true, get() { const v = this.getDataValue('dbBytes'); return v == null ? null : Number(v); } },
        uploadsFile: str(200),
        uploadsBytes: { type: DataTypes.BIGINT, allowNull: true, get() { const v = this.getDataValue('uploadsBytes'); return v == null ? null : Number(v); } },
        offsite: str(10, false, { defaultValue: 'OFF' }), // OFF (not set up) | PENDING | OK | FAILED
        offsiteDetail: str(500),
        error: str(1000),
        // v57 files encrypted (AES-256-GCM with BACKUP_ENCRYPTION_KEY) and their SHA-256, to prove a copy is intact
        encrypted: { ...bool(false), addedIn: 57 },
        dbSha256: { ...str(64), addedIn: 57 },
        uploadsSha256: { ...str(64), addedIn: 57 },
      },
      indexes: [{ fields: ['startedAt'], name: 'ix_backups_started' }, { fields: ['status'], name: 'ix_backups_status' }],
    },
    {
      model: 'SupplierPayment',
      table: 'SupplierPayments',
      addedIn: 11,
      attributes: {
        id,
        paymentNo: str(20, false),
        supplierId: fk('Suppliers'),
        date: date(false),
        cashAccountId: fk('GlAccounts'),
        ...moneyCols('amount', 'withholding', 'netPaid'),
        whtRate: rate(),
        allocations: json('allocations'), // [{ billId, amount }]
        reference: str(100),
        journalId: fk('Journals', true),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['paymentNo'], name: 'ux_supplier_payments_no' }, { fields: ['supplierId'], name: 'ix_supplier_payments_supplier' }],
    },
    // --- v28: investments (money placed with the company by investors, for a fixed term at a fixed rate) -------
    {
      model: 'InvestmentProduct',
      table: 'InvestmentProducts',
      addedIn: 28,
      attributes: {
        id,
        code: str(20, false),
        name: str(120, false),
        description: text(),
        terms: json('terms'), // [{ months, ratePct }]: each term offered with its yearly rate
        payoutOptions: str(40, false, { defaultValue: 'MATURITY' }), // allowed of MATURITY,MONTHLY,QUARTERLY
        minAmount: money('minAmount'),
        maxAmount: money('maxAmount', { allowNull: true }),
        earlyRatePct: { ...rate(false), defaultValue: 0 }, // yearly rate for the days held when closed before maturity
        maxRatePct: { ...rate(), addedIn: 30 }, // v30: highest rate staff may agree with an investor (null: any)
        active: bool(true),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['code'], name: 'ux_investment_products_code' }],
    },
    {
      model: 'Investor',
      table: 'Investors',
      addedIn: 28,
      attributes: {
        id,
        investorNo: str(20, false),
        type: str(12, false, { defaultValue: 'INDIVIDUAL' }), // INDIVIDUAL | COMPANY
        name: str(200, false), // full name, or the company's registered name
        branchId: fk('Branches'),
        customerId: fk('Customers', true), // when the investor is also a customer
        idType: str(30), // GHANA_CARD | PASSPORT | VOTER_ID | DRIVERS_LICENCE | COMPANY_REG
        idNumber: str(40),
        tin: str(30),
        dateOfBirth: date(),
        phone: str(30, false),
        email: str(150),
        address: str(255),
        occupation: str(120),
        contactPerson: str(150), // company: who speaks for it
        nextOfKinName: str(150),
        nextOfKinPhone: str(30),
        nextOfKinRelation: str(60),
        payoutMethod: str(20, false, { defaultValue: 'CASH' }), // CASH | BANK_TRANSFER | MOBILE_MONEY | CHEQUE
        bankName: str(120),
        bankBranch: str(120),
        bankAccountName: str(150),
        bankAccountNumber: str(40),
        momoNumber: str(30),
        momoName: str(150),
        whtExempt: bool(false),
        whtExemptReason: str(255),
        smsOptOut: bool(false),
        status: str(12, false, { defaultValue: 'ACTIVE' }), // ACTIVE | INACTIVE
        notes: text(),
        createdBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['investorNo'], name: 'ux_investors_no' }, { fields: ['branchId'], name: 'ix_investors_branch' }, { fields: ['customerId'], name: 'ix_investors_customer' }],
    },
    {
      model: 'Investment',
      table: 'Investments',
      addedIn: 28,
      attributes: {
        id,
        investmentNo: str(20, false),
        investorId: fk('Investors'),
        branchId: fk('Branches'),
        productId: fk('InvestmentProducts'),
        amount: money('amount'),
        ratePct: rate(false), // yearly: the product's rate for the term, or the rate agreed with the investor (frozen)
        standardRatePct: { ...rate(), addedIn: 30 }, // v30: the product's rate for the term at capture, when a different rate was agreed
        rateReason: { ...str(255), addedIn: 30 }, // v30: why a different rate was agreed
        earlyRatePct: rate(false), // frozen at capture
        termMonths: int(1),
        payoutFrequency: str(12, false), // MATURITY | MONTHLY | QUARTERLY
        maturityInstruction: str(20, false, { defaultValue: 'PAYOUT' }), // PAYOUT | ROLLOVER_PRINCIPAL | ROLLOVER_ALL
        whtPct: rate(false), // frozen at capture: 0 when the investor is exempt
        receivedDate: date(false), // money received; interest runs from here
        startDate: date(false),
        maturityDate: date(false),
        expectedInterest: money('expectedInterest'), // gross, whole term
        fundedBy: str(20, false), // CASH | BANK_TRANSFER | CHEQUE | MOBILE_MONEY | ROLLOVER
        bankAccountId: fk('CompanyBankAccounts', true),
        reference: str(100),
        receiptNo: str(20), // the money received (IR...)
        // PENDING (captured, awaiting approval) | ACTIVE | PAYOUT_DUE (matured or closed early, being paid) | CLOSED | REJECTED
        status: str(12, false, { defaultValue: 'PENDING' }),
        closeType: str(12), // MATURITY | EARLY | ROLLOVER | REJECTED
        closedDate: date(),
        earlyCloseRequest: json('earlyCloseRequest'), // { date, reason, requestedBy, requestedAt, quote }
        // v29: a change of the maturity instruction, asked for and approved by different people (kept once decided, for the record)
        instructionChange: { ...json('instructionChange'), addedIn: 29 }, // { from, to, reason, requestedBy…, status: PENDING | APPROVED | DECLINED, decidedBy… }
        rolloverOfId: fk('Investments', true),
        rolledIntoId: fk('Investments', true),
        capturedBy: fk('Users', true),
        approvedBy: fk('Users', true),
        approvedAt: ts(),
        rejectedBy: fk('Users', true),
        rejectedReason: str(255),
        maturityReminderSent: bool(false),
        notes: str(500),
      },
      indexes: [
        { unique: true, fields: ['investmentNo'], name: 'ux_investments_no' },
        { fields: ['investorId'], name: 'ix_investments_investor' },
        { fields: ['status', 'maturityDate'], name: 'ix_investments_status' },
      ],
    },
    {
      // Each payment the investment makes: interest each period, the final payout, an early closing; paid by staff from the due list.
      model: 'InvestmentPayment',
      table: 'InvestmentPayments',
      addedIn: 28,
      attributes: {
        id,
        investmentId: fk('Investments'),
        seq: int(1),
        kind: str(12, false), // INTEREST | MATURITY | EARLY_CLOSE
        dueDate: date(false),
        periodFrom: date(),
        periodTo: date(),
        days: int(0),
        interest: money('interest'), // gross interest for the period (an early closing may be negative: interest overpaid recovered)
        wht: money('wht'),
        principal: money('principal'), // principal returned with this payment
        net: money('net'), // what the investor receives
        status: str(12, false, { defaultValue: 'SCHEDULED' }), // SCHEDULED | DUE | PAID | ROLLED | CANCELLED
        paidDate: date(),
        method: str(20), // CASH | BANK_TRANSFER | CHEQUE | MOBILE_MONEY
        bankAccountId: fk('CompanyBankAccounts', true),
        reference: str(100),
        adviceNo: str(20), // payment advice (IP...)
        paidBy: fk('Users', true),
        paidAt: ts(),
      },
      indexes: [{ fields: ['investmentId', 'seq'], name: 'ix_investment_payments_inv' }, { fields: ['status', 'dueDate'], name: 'ix_investment_payments_due' }],
    },
    {
      // v41: a request sent with an Idempotency-Key (every save from the web app): the first one is done, a repeat
      // (double click, slow network, retry) gets the same answer and changes nothing. Kept for 2 days.
      model: 'IdempotencyKey',
      table: 'IdempotencyKeys',
      addedIn: 41,
      attributes: {
        id,
        userId: fk('Users'),
        idemKey: str(80, false),
        method: str(8, false),
        path: str(300, false),
        bodyHash: str(64, false),
        statusCode: { ...int(null, true) }, // null while the first request is still being done
        response: text(), // the JSON answer to replay
      },
      indexes: [{ unique: true, fields: ['userId', 'idemKey'], name: 'ux_idempotency_user_key' }, { fields: ['createdAt'], name: 'ix_idempotency_created' }],
    },
    {
      // v42: four eyes on reversals, restructures and write-offs. One person asks (with the reason); someone else
      // who may do the same thing approves, and only then is it done, in the approver's name. See modules/requests.
      model: 'ApprovalRequest',
      table: 'ApprovalRequests',
      addedIn: 42,
      attributes: {
        id,
        kind: str(30, false), // REPAYMENT_REVERSAL | GROUP_REPAYMENT_REVERSAL | PRIOR_PAYMENT_REVERSAL | COLLATERAL_REVERSAL | RESTRUCTURE | WRITE_OFF
        status: str(12, false, { defaultValue: 'PENDING' }), // PENDING | APPROVED | REJECTED | CANCELLED
        loanId: fk('Loans', true),
        groupLoanId: fk('GroupLoans', true),
        branchId: fk('Branches', true),
        officerId: fk('Users', true),
        target: str(40, false), // what it acts on: repayment id, group repayment id, prior payment id, receipt no or loan id
        summary: str(300, false), // e.g. "Reverse receipt RC0000012 (GH¢200.00) on LN0000004"
        amount: money('amount', { allowNull: true, defaultValue: null }),
        reason: str(500, false),
        payload: json('payload'), // the rest of what was asked (restructure terms)
        requestedBy: fk('Users'),
        decidedBy: fk('Users', true),
        decidedAt: ts(),
        decisionNotes: str(500),
      },
      indexes: [{ fields: ['status'], name: 'ix_approval_requests_status' }, { fields: ['loanId'], name: 'ix_approval_requests_loan' }, { fields: ['groupLoanId'], name: 'ix_approval_requests_group_loan' }],
    },
    {
      // v43: periodic KYC reviews (BoG customer due diligence): who looked again at the customer, what they found,
      // and when the next review is due (by risk rating, Compliance settings).
      model: 'KycReview',
      table: 'KycReviews',
      addedIn: 43,
      attributes: {
        id,
        customerId: fk('Customers'),
        outcome: str(12, false), // CONFIRMED (no change) | UPDATED (details or risk changed) | REJECTED (KYC rejected)
        riskRating: str(10, false),
        idExpiryDate: date(),
        nextReviewDate: date(),
        notes: str(1000),
        reviewedBy: fk('Users'),
      },
      indexes: [{ fields: ['customerId'], name: 'ix_kyc_reviews_customer' }],
    },
    {
      // v43: the customer's consents and declarations (Data Protection Act 843; credit bureau), given or withdrawn.
      // Every change is a new row: the latest row per kind is the customer's current choice.
      model: 'CustomerConsent',
      table: 'CustomerConsents',
      addedIn: 43,
      attributes: {
        id,
        customerId: fk('Customers'),
        kind: str(20, false), // CONSENT_KINDS
        given: bool(true), // false = withdrawn
        method: str(20, false), // SIGNED_FORM | THUMBPRINT | VERBAL | ELECTRONIC
        documentId: fk('CustomerDocuments', true), // the signed form, when uploaded
        notes: str(300),
        recordedBy: fk('Users'),
      },
      indexes: [{ fields: ['customerId', 'kind'], name: 'ix_customer_consents_customer' }],
    },
    {
      // v44: cases register — customer complaints, credit bureau disputes and corrections, data protection requests
      // (access, correction ...) and the data breach log. Each has an owner, a deadline (Compliance settings) and
      // a resolution, with when and how the customer was told. See modules/cases.
      model: 'Case',
      table: 'Cases',
      addedIn: 44,
      attributes: {
        id,
        caseNo: str(20, false),
        kind: str(20, false), // CASE_KINDS
        category: str(40, false),
        channel: str(20, false), // CASE_CHANNELS
        subject: str(200, false),
        details: str(2000, false),
        customerId: fk('Customers', true),
        loanId: fk('Loans', true),
        branchId: fk('Branches'),
        officerId: fk('Users', true), // the customer's loan officer (or whoever logged it), for reach
        receivedDate: date(false),
        dueDate: date(false),
        assignedTo: fk('Users', true),
        status: str(12, false, { defaultValue: 'OPEN' }), // OPEN | IN_PROGRESS | RESOLVED | CLOSED
        resolution: str(2000),
        resolvedAt: ts(),
        resolvedBy: fk('Users', true),
        customerInformedAt: date(),
        customerInformedHow: str(20),
        extra: json('extra'), // by kind: bureau, bureauReference, bureauUpdatedAt; recordsAffected, reportedToDpcAt, peopleNotifiedAt
        createdBy: fk('Users'),
      },
      indexes: [{ unique: true, fields: ['caseNo'], name: 'ux_cases_no' }, { fields: ['kind', 'status'], name: 'ix_cases_kind_status' }, { fields: ['customerId'], name: 'ix_cases_customer' }],
    },
    {
      // v44: what was done on a case, in order (notes, assignment, status changes).
      model: 'CaseNote',
      table: 'CaseNotes',
      addedIn: 44,
      attributes: {
        id,
        caseId: fk('Cases'),
        action: str(20, false), // NOTE | ASSIGNED | STARTED | RESOLVED | CLOSED | REOPENED
        note: str(2000),
        createdBy: fk('Users'),
      },
      indexes: [{ fields: ['caseId'], name: 'ix_case_notes_case' }],
    },
    {
      // v46: a disclosure document exactly as issued to the customer (key facts, offer letter, agreement): the PDF is
      // kept, with its SHA-256 and the terms it showed, so what the customer saw and accepted can be proved later.
      model: 'LoanDocument',
      table: 'LoanDocuments',
      addedIn: 46,
      attributes: {
        id,
        loanId: fk('Loans'),
        docType: str(20, false), // KEY_FACTS | OFFER | AGREEMENT
        storedName: str(255, false),
        sha256: str(64, false),
        size: int(0),
        terms: json('terms'), // { principal, ratePct, rateBasis, interestMethod, instalments, frequency, productId, apr, totalCostOfCredit, totalRepayable }
        issuedBy: fk('Users'),
      },
      indexes: [{ fields: ['loanId'], name: 'ix_loan_documents_loan' }],
    },
    {
      // v47: each monthly loan data file sent to a credit bureau: when, how many records, the bureau's
      // acknowledgement, records it rejected and why, and the resubmission that fixed them.
      model: 'BureauSubmission',
      table: 'BureauSubmissions',
      addedIn: 47,
      attributes: {
        id,
        month: str(7, false), // YYYY-MM the data is for
        bureau: str(20, false), // BUREAUS
        sentDate: date(false),
        records: int(0),
        fileName: str(150),
        status: str(20, false, { defaultValue: 'SENT' }), // SENT | ACCEPTED | PARTLY_REJECTED | REJECTED
        acknowledgedDate: date(),
        acknowledgementRef: str(80),
        rejectedRecords: int(0),
        errors: str(2000),
        resubmissionOfId: fk('BureauSubmissions', true),
        notes: str(500),
        recordedBy: fk('Users'),
      },
      indexes: [{ fields: ['month', 'bureau'], name: 'ix_bureau_submissions_month' }],
    },
    {
      // v48: transaction monitoring (AML): patterns found by the monitoring rules, for compliance to clear or
      // escalate to a suspicious transaction report. `key` stops the same finding being raised twice.
      model: 'MonitoringAlert',
      table: 'MonitoringAlerts',
      addedIn: 48,
      attributes: {
        id,
        rule: str(30, false), // MONITORING_RULES
        key: str(150, false),
        customerId: fk('Customers', true),
        loanId: fk('Loans', true),
        staffId: fk('Users', true), // FREQUENT_REVERSALS: the staff member
        branchId: fk('Branches', true),
        alertDate: date(false),
        amount: money('amount', { allowNull: true, defaultValue: null }),
        details: str(1000, false),
        related: json('related'), // the customers, receipts or loans behind it
        status: str(12, false, { defaultValue: 'OPEN' }), // OPEN | CLEARED | ESCALATED
        reviewedBy: fk('Users', true),
        reviewedAt: ts(),
        reviewNotes: str(1000),
        suspiciousReportId: fk('SuspiciousReports', true),
      },
      indexes: [{ fields: ['status'], name: 'ix_monitoring_alerts_status' }, { fields: ['key'], name: 'ix_monitoring_alerts_key' }],
    },
    {
      // Each version of a credit product's terms, from the date it took (or takes) effect. A change dated later is
      // SCHEDULED and applied on its date; loans keep the version they were applied for under.
      model: 'ProductVersion',
      table: 'ProductVersions',
      addedIn: 52,
      attributes: {
        id,
        productId: fk('CreditProducts'),
        versionNo: int(1),
        effectiveFrom: date(false),
        status: str(12, false, { defaultValue: 'APPLIED' }), // APPLIED | SCHEDULED | CANCELLED
        terms: json('terms'), // the product's terms in this version (as the product form sends them)
        changes: json('changes'), // what changed from the version before: [{ field, from, to }]
        reason: str(500),
        createdBy: fk('Users', true),
        appliedAt: ts(),
      },
      indexes: [{ fields: ['productId'], name: 'ix_product_versions_product' }],
    },
    {
      // Money received beyond what the customer owed (a MoMo payment larger than the balance, extra cash taken at
      // the counter), held as a liability until refunded or moved to the customer's savings.
      model: 'Overpayment',
      table: 'Overpayments',
      addedIn: 53,
      attributes: {
        id,
        overpaymentNo: str(20, false),
        customerId: fk('Customers'),
        loanId: fk('Loans', true),
        branchId: fk('Branches', true),
        amount: money('amount'),
        receivedDate: date(false),
        method: str(20, false), // how it was received (PAYMENT_METHODS)
        bankAccountId: fk('CompanyBankAccounts', true),
        reference: str(100),
        source: str(12, false), // MOMO | COUNTER | OTHER
        repaymentId: fk('Repayments', true), // the repayment it came with, if any
        notes: str(500),
        status: str(12, false, { defaultValue: 'HELD' }), // HELD | REFUNDED | TO_SAVINGS
        settledAt: ts(),
        settledBy: fk('Users', true),
        settleMethod: str(20),
        settleBankAccountId: fk('CompanyBankAccounts', true),
        settleReference: str(100),
        savingsAccountId: fk('Accounts', true),
        settleNotes: str(500),
        createdBy: fk('Users', true),
      },
      indexes: [{ fields: ['customerId'], name: 'ix_overpayments_customer' }, { fields: ['status'], name: 'ix_overpayments_status' }],
    },
    {
      // v57 each signed-in session (one per sign-in on a device): listed for the user and administrators, who can
      // end any of them; one left unused for the idle timeout ends by itself.
      model: 'UserSession',
      table: 'UserSessions',
      addedIn: 57,
      attributes: {
        id,
        sid: str(36, false), // random id carried in the token
        userId: fk('Users'),
        sv: int(0), // the user's session version when it began: bumping it ends every session
        device: str(160),
        userAgent: str(400),
        ip: str(64),
        lastSeenAt: ts(false),
        endedAt: ts(),
        endedReason: str(20), // SIGNED_OUT | REVOKED | IDLE | SIGNED_OUT_ALL
        endedBy: fk('Users', true),
      },
      indexes: [{ unique: true, fields: ['sid'], name: 'ux_user_sessions_sid' }, { fields: ['userId'], name: 'ix_user_sessions_user' }],
    },
    {
      // v57 a restore of a backup onto a test server, to prove the backups can be used (BoG business continuity).
      model: 'RestoreTest',
      table: 'RestoreTests',
      addedIn: 57,
      attributes: {
        id,
        backupId: fk('Backups', true),
        backupStamp: str(20), // when the backup tested was taken, if not one listed
        testedOn: date(false),
        result: str(10, false), // PASSED | FAILED
        environment: str(150), // where it was restored
        minutes: int(null, true), // how long the restore took
        checks: str(1000), // what was compared (record counts, trial balance, a sample of documents)
        notes: str(1000),
        recordedBy: fk('Users'),
      },
      indexes: [{ fields: ['testedOn'], name: 'ix_restore_tests_date' }],
    },
    {
      // v60: receipt numbers for paying the software vendor, issued by the system each month. A payment recorded
      // takes the next unused one of its month; the vendor checks it (the register, or the link in its text) and
      // confirms or refuses. A number is never used twice.
      model: 'VendorReceipt',
      table: 'VendorReceipts',
      addedIn: 60,
      attributes: {
        id,
        receiptNo: str(20, false), // VXR-YYMM-XXXXXX
        period: str(7, false), // the month it was issued for (YYYY-MM)
        status: str(10, false, { defaultValue: 'UNUSED' }), // UNUSED | ASSIGNED | CONFIRMED | REFUSED
        invoiceId: fk('VendorInvoices', true),
        amount: money('amount'),
        momoReference: str(80),
        paidDate: date(),
        assignedAt: ts(),
        assignedBy: fk('Users', true),
        checkTokenHash: str(64), // SHA-256 of the code in the vendor's link (the code itself is only in the text)
        checkExpiresAt: ts(),
        decidedAt: ts(),
        decidedVia: str(10), // LINK | KEY (the vendor console)
        refusedReason: str(300),
      },
      indexes: [{ unique: true, fields: ['receiptNo'], name: 'ux_vendor_receipts_no' }, { fields: ['period', 'status'], name: 'ix_vendor_receipts_period' }, { fields: ['checkTokenHash'], name: 'ix_vendor_receipts_token' }],
    },
    {
      // v61: paying the software vendor through Paystack. Each try at paying a bill; the bill counts as paid only once
      // Paystack's verify call says the payment succeeded for this reference, in cedis, for the amount asked.
      model: 'VendorPayment',
      table: 'VendorPayments',
      addedIn: 61,
      attributes: {
        id,
        invoiceId: fk('VendorInvoices'),
        reference: str(60, false), // ours, sent to Paystack: VXP-<invoice>-<random>
        status: str(10, false, { defaultValue: 'STARTED' }), // STARTED | SUCCESS | FAILED | ABANDONED
        billAmount: money('billAmount'), // the bill (with any late charge) when the payment was started
        penalty: money('penalty'),
        charge: money('charge'), // Paystack's charge added so the vendor receives the whole bill
        amount: money('amount'), // what the company is asked to pay (bill + charge)
        fees: int(null, true), // what Paystack actually kept (pesewas), from its verify call
        channel: str(20), // mobile_money | card | ...
        paystackId: str(30),
        gatewayResponse: str(200),
        paidAt: ts(),
        startedBy: fk('Users', true),
        verifiedAt: ts(),
        duplicate: bool(false), // paid after the bill was already paid: Variable-X refunds it
      },
      indexes: [{ unique: true, fields: ['reference'], name: 'ux_vendor_payments_ref' }, { fields: ['invoiceId'], name: 'ix_vendor_payments_invoice' }, { fields: ['status'], name: 'ix_vendor_payments_status' }],
    },
    {
      // v62: a daily account that came out short becomes money the officer owes, until it is paid back (cash, MoMo,
      // bank or from their pay) or written off with a reason. The shortage itself is booked by the cash count;
      // money paid back reduces Cash shortages and overages.
      model: 'OfficerShortage',
      table: 'OfficerShortages',
      addedIn: 62,
      attributes: {
        id,
        officerId: fk('Users'),
        branchId: fk('Branches', true),
        accountId: fk('CollectionAccounts'), // the daily account that was short
        date: date(false),
        amount: money('amount'),
        recovered: money('recovered'), // paid back
        waived: money('waived'), // written off
        status: str(12, false, { defaultValue: 'OPEN' }), // OPEN | IN_PAYROLL | CLEARED | WAIVED | CANCELLED
        fromPay: bool(false), // take what is owed from the next payroll
        payrollRunId: fk('PayrollRuns', true), // the draft payroll it is being deducted in
        closedAt: ts(),
      },
      indexes: [{ unique: true, fields: ['accountId'], name: 'ux_officer_shortages_account' }, { fields: ['officerId', 'status'], name: 'ix_officer_shortages_officer' }, { fields: ['status'], name: 'ix_officer_shortages_status' }],
    },
    {
      model: 'ShortageRecovery',
      table: 'ShortageRecoveries',
      addedIn: 62,
      attributes: {
        id,
        shortageId: fk('OfficerShortages'),
        date: date(false),
        amount: money('amount'),
        method: str(15, false), // CASH | MOBILE_MONEY | BANK_TRANSFER | PAYROLL | WAIVER
        reference: str(100),
        bankAccountId: fk('CompanyBankAccounts', true),
        journalId: fk('Journals', true),
        payrollRunId: fk('PayrollRuns', true),
        notes: str(500),
        recordedBy: fk('Users', true),
      },
      indexes: [{ fields: ['shortageId'], name: 'ix_shortage_recoveries_shortage' }],
    },
    {
      // v63: more handed over than recorded. Usually a payment never entered: it stays open until the account is taken
      // again after the payment is posted, the money is refunded, or (approved by a second person) kept as income.
      model: 'OfficerOverage',
      table: 'OfficerOverages',
      addedIn: 63,
      attributes: {
        id,
        officerId: fk('Users'),
        branchId: fk('Branches', true),
        accountId: fk('CollectionAccounts'),
        date: date(false),
        amount: money('amount'),
        refunded: money('refunded'),
        kept: money('kept'), // kept as income
        status: str(15, false, { defaultValue: 'OPEN' }), // OPEN | KEEP_PENDING | CLEARED | REFUNDED | KEPT | CANCELLED
        keepReason: str(500),
        keepRequestedBy: fk('Users', true),
        history: json('history'), // [{ type: REFUND | KEEP_REQUEST | KEEP | REJECT, amount, method, date, reference, notes, journalId, by, byName, at }]
        closedAt: ts(),
      },
      indexes: [{ unique: true, fields: ['accountId'], name: 'ux_officer_overages_account' }, { fields: ['officerId', 'status'], name: 'ix_officer_overages_officer' }, { fields: ['status'], name: 'ix_officer_overages_status' }],
    },
  ];
}
