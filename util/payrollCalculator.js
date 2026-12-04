const Config = require(
    "../model/PayrollStatutoryConfig"
);

const Payroll = require("../model/payroll");

// ROUND AMOUNT

const round = (n) =>
    Math.round((n + Number.EPSILON) * 100) / 100;

// VALIDATION ERROR

function fail(message) {
    const error = new Error(message);
    error.status = 400;
    throw error;
}

// AUTOMATIC STATUTORY CALCULATION

async function calculateStatutory({
    empId,
    month,
    base,
    food,
    stay,
    overtime,
    excludeId
}) {

    // FETCH EMPLOYEE STATUTORY CONFIGURATION

    const config = await Config.findOne({
        empId,
        month
    });

    if (!config) {
        fail(
            "Statutory configuration missing for this employee and month. Contact payroll admin."
        );
    }

    await config.validate();

    // VALIDATE EARNED WAGES

    if (
        ![base, food, stay, overtime].every(
            (n) => Number.isFinite(n) && n >= 0
        )
    ) {
        fail("Invalid earned wages");
    }

    // ==================================
    // PF ELIGIBLE WAGES
    // ==================================

    const pfWages = round(
        base * config.pfBaseFraction +
        (config.pfFood ? food : 0) +
        (config.pfStay ? stay : 0)
    );

    const pfBase =
        config.pfWageCeiling > 0
            ? Math.min(
                pfWages,
                config.pfWageCeiling
            )
            : pfWages;

    // EMPLOYEE PF

    const pf = config.pfApplicable
        ? Math.round(
            pfBase * config.pfEmployeeRate
        )
        : 0;

    // EMPLOYER PF

    const employerPf = config.pfApplicable
        ? Math.round(
            pfBase * config.pfEmployerRate
        )
        : 0;

    // ==================================
    // ESI ELIGIBLE WAGES
    // ==================================

    const esiWages = round(
        base * config.esiBaseFraction +
        (config.esiFood ? food : 0) +
        (config.esiStay ? stay : 0) +
        overtime
    );

    // EMPLOYEE ESI

    const esi =
        config.esiApplicable &&
        !config.esiEmployeeExempt

            ? Math.ceil(
                esiWages * config.esiEmployeeRate
            )

            : 0;

    // EMPLOYER ESI

    const employerEsi = config.esiApplicable

        ? Math.ceil(
            esiWages * config.esiEmployerRate
        )

        : 0;

    // ==================================
    // AUTOMATIC MONTHLY TDS
    // ==================================

    const [year, monthNumber] =
        month.split("-").map(Number);

    // FINANCIAL YEAR START

    const financialYearStart =
        `${monthNumber >= 4 ? year : year - 1}-04`;

    // REMAINING PAYROLL MONTHS

    const remainingMonths =
        monthNumber >= 4
            ? 16 - monthNumber
            : 4 - monthNumber;

    // PREVIOUS PAYROLL RECORDS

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

    // PREVIOUSLY DEDUCTED TDS

    const alreadyDeductedTds =
        previousPayrolls.reduce(
            (sum, payroll) =>
                sum + Number(payroll.tds || 0),

            config.priorExternalTds
        );

    // MONTHLY TDS CALCULATION

    const tds = round(
        Math.max(
            0,
            config.annualTaxLiability -
            alreadyDeductedTds
        ) / remainingMonths
    );

    // RETURN AUTOMATIC DEDUCTIONS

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

module.exports = {
    calculateStatutory
};