const mongoose = require("mongoose");

const requiredNumber = {
    type: Number,
    required: true
};

const number = {
    type: Number,
    default: 0
};

const deduction = {
    type: Number,
    default: 0,
    min: 0
};

const PayrollSchema = new mongoose.Schema(
    {
        // EMPLOYEE DETAILS

        empId: {
            type: String,
            required: true,
            index: true
        },

        month: {
            type: String,
            required: true,
            index: true
        },

        // SALARY DETAILS

        salary: requiredNumber,
        daysInMonth: requiredNumber,
        dailySalary: requiredNumber,
        hourlyRate: requiredNumber,
        totalOfficeDays: requiredNumber,

        // ATTENDANCE DETAILS

        presentDays: number,
        leaveDays: number,
        halfDay: number,
        absentDays: number,
        holidayDays: number,
        sundayDays: number,
        payableDays: number,
        workingDays: number,
        nonWorkingPaidDays: number,

        // EARNINGS

        attendanceSalary: number,
        sundayHolidaySalary: number,
        overtimeHours: number,
        overtimeAmount: number,
        food: number,
        stay: number,
        grossSalary: number,

        // ADVANCE

        advance: number,

        // EMPLOYEE STATUTORY DEDUCTIONS

        pf: deduction,
        esi: deduction,
        tds: deduction,

        // EMPLOYER CONTRIBUTION

        employerPf: deduction,
        employerEsi: deduction,

        // ELIGIBLE WAGES

        pfWages: deduction,
        esiWages: deduction,

        // FINAL SALARY

        totalDeductions: deduction,
        netPayable: number,

        // BANK DETAILS

        bankName: String,
        accountNumber: String,
        ifscCode: String,
        designation: String,
        companyName: String,

        generatedDate: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

// PREVENT DUPLICATE MONTHLY PAYROLL

PayrollSchema.index(
    {
        empId: 1,
        month: 1
    },
    {
        unique: true
    }
);

module.exports = mongoose.model(
    "Payroll",
    PayrollSchema
);