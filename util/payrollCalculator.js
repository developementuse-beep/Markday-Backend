const Config = require(
    "../model/PayrollStatutoryConfig"
);

const Payroll = require("../model/payroll");

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const round = (n) =>
    Math.round(
        (Number(n) + Number.EPSILON) * 100
    ) / 100;

function fail(message) {

    const error = new Error(message);

    error.status = 400;

    throw error;
}

// ==========================================
// FINANCIAL YEAR
// ==========================================

function getFinancialYear(month) {

    const [year, monthNumber] =
        month.split("-").map(Number);

    const startYear =
        monthNumber >= 4
            ? year
            : year - 1;

    return {
        financialYear:
            `${startYear}-${startYear + 1}`,

        financialYearStart:
            `${startYear}-04`,

        remainingMonths:
            monthNumber >= 4
                ? 16 - monthNumber
                : 4 - monthNumber
    };
}

// ==========================================
// GET EMPLOYEE CONFIGURATION
// ==========================================

async function getEmployeeConfig(empId, month) {

    // EXACT MONTH CONFIGURATION NOT REQUIRED

    const config = await Config.findOne({

        empId: empId.trim(),

        month: {
            $lte: month
        }

    }).sort({

        month: -1

    });

    if (!config) {

        fail(
            "Initial PF, ESI and TDS setup is required for this employee."
        );
    }

    await config.validate();

    return config;
}

// ==========================================
// AUTOMATIC PAYROLL CALCULATION
// ==========================================

async function calculateStatutory({

    empId,

    month,

    base,

    food = 0,

    stay = 0,

    overtime = 0,

    excludeId

}) {

    // ==========================
    // VALIDATE INPUT
    // ==========================

    if (
        typeof empId !== "string" ||
        !empId.trim()
    ) {
        fail("Employee ID is required");
    }

    if (
        typeof month !== "string" ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ) {
        fail("Invalid payroll month");
    }

    if (
        ![base, food, stay, overtime].every(
            n => Number.isFinite(n) && n >= 0
        )
    ) {
        fail("Invalid earned wages");
    }

    empId = empId.trim();

    // ==========================
    // GET LATEST CONFIGURATION
    // ==========================

    const config = await getEmployeeConfig(
        empId,
        month
    );

    // ======================================
    // PF ELIGIBLE WAGES
    // ======================================

    const pfWages = round(

        base * config.pfBaseFraction +

        (config.pfFood ? food : 0) +

        (config.pfStay ? stay : 0)

    );

    // APPLY APPROVED PF CEILING

    const pfBase =
        config.pfWageCeiling > 0

            ? Math.min(
                pfWages,
                config.pfWageCeiling
            )

            : pfWages;

    // ======================================
    // EMPLOYEE PF
    // ======================================

    const pf = config.pfApplicable

        ? Math.round(

            pfBase *
            config.pfEmployeeRate

        )

        : 0;

    // ======================================
    // EMPLOYER PF
    // ======================================

    const employerPf = config.pfApplicable

        ? Math.round(

            pfBase *
            config.pfEmployerRate

        )

        : 0;

    // ======================================
    // ESI ELIGIBLE WAGES
    // ======================================

    const esiWages = round(

        base * config.esiBaseFraction +

        (config.esiFood ? food : 0) +

        (config.esiStay ? stay : 0) +

        overtime

    );

    // ======================================
    // EMPLOYEE ESI
    // ======================================

    const esi =

        config.esiApplicable &&
        !config.esiEmployeeExempt

            ? Math.ceil(

                esiWages *
                config.esiEmployeeRate

            )

            : 0;

    // ======================================
    // EMPLOYER ESI
    // ======================================

    const employerEsi = config.esiApplicable

        ? Math.ceil(

            esiWages *
            config.esiEmployerRate

        )

        : 0;

    // ======================================
    // TDS FINANCIAL YEAR
    // ======================================

    const {

        financialYear,

        financialYearStart,

        remainingMonths

    } = getFinancialYear(month);

    // SUPPORT EXISTING CONFIGURATION RECORDS

    const configuredFinancialYear =

        config.taxFinancialYear ||

        getFinancialYear(
            config.month
        ).financialYear;

    // PREVENT OLD TAX LIABILITY REUSE

    if (
        configuredFinancialYear !== financialYear
    ) {

        fail(

            `Annual tax setup required for financial year ${financialYear}`

        );
    }

    // ======================================
    // PREVIOUS TDS RECORDS
    // ======================================

    const filter = {

        empId,

        month: {

            $gte: financialYearStart,

            $lt: month

        }

    };

    if (excludeId) {

        filter._id = {

            $ne: excludeId

        };
    }

    const previousPayrolls = await Payroll

        .find(filter)

        .select("tds")

        .lean();

    // ======================================
    // ALREADY DEDUCTED TDS
    // ======================================

    const alreadyDeductedTds = round(

        previousPayrolls.reduce(

            (sum, payroll) =>

                sum + Number(payroll.tds || 0),

            Number(config.priorExternalTds || 0)

        )

    );

    // ======================================
    // REMAINING ANNUAL TAX
    // ======================================

    const remainingTax = Math.max(

        0,

        Number(config.annualTaxLiability) -

        alreadyDeductedTds

    );

    // ======================================
    // MONTHLY TDS
    // ======================================

    const tds = round(

        remainingTax / remainingMonths

    );

    // ======================================
    // RETURN CALCULATED VALUES
    // ======================================

    return {

        pf,

        esi,

        tds,

        employerPf,

        employerEsi,

        pfWages,

        esiWages

    };
}

// ==========================================
// EXPORT
// ==========================================

module.exports = {

    calculateStatutory

};
