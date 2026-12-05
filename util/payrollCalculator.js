// ==========================================
// AUTOMATIC PAYROLL CALCULATOR
// ==========================================

// SALARY-BASED ESTIMATION SETTINGS
// Verify these assumptions before actual payroll payment.

const SETTINGS = {

    // ASSUMED BASIC SALARY

    BASIC_SALARY_PERCENTAGE: 0.50,

    // PF SETTINGS

    PF_EMPLOYEE_RATE: 0.12,

    PF_EMPLOYER_RATE: 0.12,

    PF_WAGE_LIMIT: 15000,

    // ESI SETTINGS

    ESI_SALARY_LIMIT: 21000,

    ESI_EMPLOYEE_RATE: 0.0075,

    ESI_EMPLOYER_RATE: 0.0325,

    ESI_DAILY_WAGE_EXEMPTION: 176,

    // TDS ESTIMATION SETTINGS

    STANDARD_DEDUCTION: 75000,

    TAX_REBATE_LIMIT: 1200000,

    CESS_RATE: 0.04

};

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const round = (value) =>
    Number(Number(value).toFixed(2));

function validateAmount(value, field) {

    const amount = Number(value ?? 0);

    if (
        !Number.isFinite(amount) ||
        amount < 0
    ) {

        const error = new Error(
            `${field} must be a valid non-negative number`
        );

        error.status = 400;

        throw error;
    }

    return amount;
}

// ==========================================
// PF CALCULATION
// ==========================================

function calculatePF(earnedBaseSalary) {

    // ASSUMED BASIC SALARY = 50% OF EARNED BASE

    const basicSalary = round(

        earnedBaseSalary *
        SETTINGS.BASIC_SALARY_PERCENTAGE

    );

    // ASSUMED PF WAGE CEILING

    const pfWages = Math.min(

        basicSalary,

        SETTINGS.PF_WAGE_LIMIT

    );

    // EMPLOYEE PF

    const pf = Math.round(

        pfWages *
        SETTINGS.PF_EMPLOYEE_RATE

    );

    // EMPLOYER PF

    const employerPf = Math.round(

        pfWages *
        SETTINGS.PF_EMPLOYER_RATE

    );

    return {

        basicSalary,

        pfWages,

        pf,

        employerPf

    };
}

// ==========================================
// ESI CALCULATION
// ==========================================

function calculateESI({

    monthlySalary,

    earnedWages,

    payableDays

}) {

    // ESTIMATED ESI ELIGIBILITY

    const esiApplicable =

        monthlySalary <= SETTINGS.ESI_SALARY_LIMIT;

    if (!esiApplicable) {

        return {

            esiApplicable: false,

            esiWages: 0,

            esi: 0,

            employerEsi: 0

        };
    }

    // ESTIMATED AVERAGE DAILY WAGES

    const averageDailyWages =

        payableDays > 0

            ? earnedWages / payableDays

            : null;

    // EMPLOYEE CONTRIBUTION EXEMPTION

    const employeeExempt =

        averageDailyWages !== null &&

        averageDailyWages <=
        SETTINGS.ESI_DAILY_WAGE_EXEMPTION;

    // EMPLOYEE ESI

    const esi = employeeExempt

        ? 0

        : Math.ceil(

            round(
                earnedWages *
                SETTINGS.ESI_EMPLOYEE_RATE
            )

        );

    // EMPLOYER ESI

    const employerEsi = Math.ceil(

        round(
            earnedWages *
            SETTINGS.ESI_EMPLOYER_RATE
        )

    );

    return {

        esiApplicable,

        esiWages: round(earnedWages),

        esi,

        employerEsi

    };
}

// ==========================================
// ANNUAL INCOME TAX ESTIMATION
// NEW TAX REGIME
// ==========================================

function calculateAnnualTax(taxableIncome) {

    const slabs = [

        {
            min: 0,
            max: 400000,
            rate: 0
        },

        {
            min: 400000,
            max: 800000,
            rate: 0.05
        },

        {
            min: 800000,
            max: 1200000,
            rate: 0.10
        },

        {
            min: 1200000,
            max: 1600000,
            rate: 0.15
        },

        {
            min: 1600000,
            max: 2000000,
            rate: 0.20
        },

        {
            min: 2000000,
            max: 2400000,
            rate: 0.25
        },

        {
            min: 2400000,
            max: Infinity,
            rate: 0.30
        }

    ];

    let tax = 0;

    for (const slab of slabs) {

        if (taxableIncome > slab.min) {

            const taxableAmount = Math.max(

                0,

                Math.min(
                    taxableIncome,
                    slab.max
                ) - slab.min

            );

            tax += taxableAmount * slab.rate;
        }
    }

    return tax;
}

// ==========================================
// TDS CALCULATION
// ==========================================

function calculateTDS(monthlySalary) {

    // PROJECTED ANNUAL SALARY

    const annualSalary = round(

        monthlySalary * 12

    );

    // STANDARD DEDUCTION

    const taxableIncome = Math.max(

        0,

        annualSalary -
        SETTINGS.STANDARD_DEDUCTION

    );

    // ESTIMATED TAX REBATE
    // Assumes eligible resident individual
    // with normal salary income.

    if (
        taxableIncome <=
        SETTINGS.TAX_REBATE_LIMIT
    ) {

        return {

            annualSalary,

            taxableIncome,

            annualTax: 0,

            tds: 0

        };
    }

    let tax = calculateAnnualTax(
        taxableIncome
    );

    // MARGINAL RELIEF NEAR REBATE LIMIT

    tax = Math.min(

        tax,

        taxableIncome -
        SETTINGS.TAX_REBATE_LIMIT

    );

    // ESTIMATED SURCHARGE

    let surchargeRate = 0;

    if (taxableIncome > 20000000) {

        surchargeRate = 0.25;

    } else if (taxableIncome > 10000000) {

        surchargeRate = 0.15;

    } else if (taxableIncome > 5000000) {

        surchargeRate = 0.10;
    }

    const surcharge = tax * surchargeRate;

    // HEALTH AND EDUCATION CESS

    const cess =

        (tax + surcharge) *
        SETTINGS.CESS_RATE;

    // TOTAL ANNUAL TAX

    const annualTax = round(

        tax + surcharge + cess

    );

    // ESTIMATED MONTHLY TDS

    const tds = round(

        annualTax / 12

    );

    return {

        annualSalary,

        taxableIncome,

        annualTax,

        tds

    };
}

// ==========================================
// MAIN STATUTORY CALCULATOR
// ==========================================

async function calculateStatutory({

    salary,

    base,

    food = 0,

    stay = 0,

    overtime = 0,

    payableDays = 0

}) {

    // VALIDATE INPUT VALUES

    const monthlySalary = validateAmount(

        salary,

        "Monthly salary"

    );

    const earnedBaseSalary = validateAmount(

        base,

        "Earned salary"

    );

    const foodAmount = validateAmount(

        food,

        "Food allowance"

    );

    const stayAmount = validateAmount(

        stay,

        "Stay allowance"

    );

    const overtimeAmount = validateAmount(

        overtime,

        "Overtime amount"

    );

    const paidDays = validateAmount(

        payableDays,

        "Payable days"

    );

    if (monthlySalary <= 0) {

        const error = new Error(

            "Monthly salary must be greater than zero"

        );

        error.status = 400;

        throw error;
    }

    // EARNED GROSS SALARY

    const grossSalary = round(

        earnedBaseSalary +

        foodAmount +

        stayAmount +

        overtimeAmount

    );

    // AUTOMATIC PF

    const pfResult = calculatePF(

        earnedBaseSalary

    );

    // AUTOMATIC ESI

    const esiResult = calculateESI({

        monthlySalary,

        earnedWages: grossSalary,

        payableDays: paidDays

    });

    // AUTOMATIC TDS

    const tdsResult = calculateTDS(

        monthlySalary

    );

    // RETURN ALL CALCULATED VALUES

    return {

        pf: pfResult.pf,

        esi: esiResult.esi,

        tds: tdsResult.tds,

        employerPf: pfResult.employerPf,

        employerEsi: esiResult.employerEsi,

        pfWages: pfResult.pfWages,

        esiWages: esiResult.esiWages

    };
}

// ==========================================
// EXPORT FUNCTIONS
// ==========================================

module.exports = {

    calculateStatutory,

    calculatePF,

    calculateESI,

    calculateTDS

};
