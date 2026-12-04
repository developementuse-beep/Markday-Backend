const express = require("express");
const router = express.Router();

const Payroll = require("../model/payroll");
const Employee = require("../model/user");
const MonthlySummary = require("../model/recodattendance");
const Profile = require("../model/empslry");
const Holiday = require("../model/holidays");
const ExcelJS = require("exceljs");

const {
    calculateStatutory
} = require("../util/payrollCalculator");

const {
    protect,
    authorize
} = require("../middleware/auth");

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const fix = (n) => Number(Number(n).toFixed(2));

const monthNames = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December"
];

function validMonth(month) {
    return typeof month === "string" &&
        /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

function deductionAmount(value, field) {

    if (
        value === undefined ||
        value === null ||
        value === ""
    ) {
        return 0;
    }

    if (
        !["number", "string"].includes(typeof value) ||
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
    ) {
        const error = new Error(
            `${field} must be a non-negative number`
        );

        error.status = 400;
        throw error;
    }

    return fix(value);
}

// ==========================================
// GET EMPLOYEE SALARY PROFILE
// ==========================================

async function getProfileByEmpId(empId) {

    try {

        const employee = await Employee
            .findOne({ empId })
            .select("_id empId")
            .lean();

        if (!employee) return null;

        let profile = await Profile.findOne({
            users: employee._id
        });

        if (!profile) {
            profile = await Profile.findOne({
                user: empId
            });
        }

        if (!profile) {
            profile = await Profile.findOne({
                user: employee._id
            });
        }

        return profile;

    } catch (error) {

        console.error(
            "Profile fetch error:",
            error.message
        );

        return null;
    }
}

// ==========================================
// GET ALL PAYROLL LIST
// ==========================================

router.get("/list", async (req, res) => {

    try {

        const payrolls = await Payroll
            .find()
            .sort({ createdAt: -1 })
            .lean();

        const employees = await Employee
            .find()
            .select("empId name")
            .lean();

        const employeeMap = employees.reduce(
            (acc, emp) => {

                acc[emp.empId] = emp.name;

                return acc;

            }, {}
        );

        const data = payrolls.map((p) => ({

            _id: p._id,

            empId: p.empId,

            name: employeeMap[p.empId] || "Unknown",

            month: p.month,

            totalOfficeDays: p.totalOfficeDays || 0,

            presentDays: p.presentDays || 0,

            leaveDays: p.leaveDays || 0,

            absentDays: p.absentDays || 0,

            holidayDays:
                p.holidayDays ||
                p.restDays ||
                p.weekOffDays ||
                0,

            sundayDays: p.sundayDays || 0,

            overtimeHours:
                p.overtimeHours || p.otHours || 0,

            overtimeAmount:
                p.overtimeAmount || p.otAmount || 0,

            salary: p.salary || 0,

            perDayCost:
                p.dailySalary || p.perDayCost || 0,

            payableDays: p.payableDays ?? (
                (p.presentDays || 0) +
                (p.leaveDays || 0) +
                (p.holidayDays || 0)
            ),

            grossSalary:
                p.grossSalary ?? p.gross ?? 0,

            advance: p.advance || 0,

            food: p.food || 0,

            stay: p.stay || 0,

            // EMPLOYEE DEDUCTIONS

            pf: p.pf ?? 0,

            esi: p.esi ?? 0,

            tds: p.tds ?? 0,

            // EMPLOYER CONTRIBUTIONS

            employerPf: p.employerPf ?? 0,

            employerEsi: p.employerEsi ?? 0,

            // ELIGIBLE WAGES

            pfWages: p.pfWages ?? 0,

            esiWages: p.esiWages ?? 0,

            // FINAL SALARY

            totalDeductions:
                p.totalDeductions ?? fix(
                    (p.grossSalary ?? p.gross ?? 0) -
                    (p.netPayable ?? p.netPay ?? 0)
                ),

            netPayable:
                p.netPayable ?? p.netPay ?? 0,

            createdAt: p.createdAt,

            updatedAt: p.updatedAt

        }));

        return res.status(200).json({

            success: true,

            count: data.length,

            payrolls: data

        });

    } catch (error) {

        console.error(
            "Payroll List Error:",
            error.message
        );

        return res.status(500).json({

            success: false,

            message: "Error fetching payroll list"

        });
    }
});

// ==========================================
// DOWNLOAD PAYROLL EXCEL
// ==========================================

router.get("/download/:month", async (req, res) => {

    try {

        const { month } = req.params;

        if (!validMonth(month)) {

            return res.status(400).json({

                success: false,

                message: "Month format must be YYYY-MM"

            });
        }

        const [year, m] = month.split("-");

        const formattedMonth =
            `${monthNames[Number(m) - 1]}-${year}`;

        const payrolls = await Payroll
            .find({ month })
            .lean();

        const employees = await Employee
            .find()
            .select("empId name designation")
            .lean();

        const payrollMap = new Map();

        payrolls.forEach((p) => {

            payrollMap.set(p.empId, p);

        });

        const workbook = new ExcelJS.Workbook();

        const worksheet = workbook.addWorksheet(
            `Payroll-${formattedMonth}`
        );

        worksheet.columns = [

            { header: "Employee ID", key: "empId", width: 15 },

            { header: "Employee Name", key: "name", width: 25 },

            { header: "Designation", key: "designation", width: 20 },

            { header: "Company", key: "company", width: 20 },

            { header: "Bank Name", key: "bankName", width: 20 },

            { header: "Account Number", key: "accountNumber", width: 25 },

            { header: "IFSC Code", key: "ifsc", width: 15 },

            { header: "Salary", key: "salary", width: 15 },

            { header: "Per Day", key: "perDayPayment", width: 15 },

            { header: "Per Hour", key: "perHourPayment", width: 15 },

            { header: "Days In Month", key: "daysInMonth", width: 15 },

            { header: "Working Days", key: "workingDays", width: 15 },

            { header: "Non Working Paid", key: "nonWorkingPaidDays", width: 20 },

            { header: "Payable Days", key: "payableDays", width: 15 },

            { header: "Present", key: "presentDays", width: 12 },

            { header: "Leave", key: "leaveDays", width: 12 },

            { header: "Absent", key: "absentDays", width: 12 },

            { header: "Sunday", key: "sundayDays", width: 12 },

            { header: "Holiday", key: "holidayDays", width: 12 },

            { header: "Attendance Salary", key: "attendanceSalary", width: 20 },

            { header: "Food", key: "food", width: 12 },

            { header: "Stay", key: "stay", width: 12 },

            { header: "OT", key: "ot", width: 12 },

            { header: "Gross Salary", key: "grossSalary", width: 18 },

            { header: "Advance", key: "advance", width: 12 },

            // STATUTORY DEDUCTIONS

            { header: "PF", key: "pf", width: 15 },

            { header: "ESI", key: "esi", width: 15 },

            { header: "TDS", key: "tds", width: 15 },

            // EMPLOYER CONTRIBUTIONS

            { header: "Employer PF", key: "employerPf", width: 18 },

            { header: "Employer ESI", key: "employerEsi", width: 18 },

            { header: "Total Deductions", key: "totalDeductions", width: 20 },

            { header: "Net Payable", key: "netPayable", width: 18 }

        ];

        const totals = {

            grossSalary: 0,

            advance: 0,

            pf: 0,

            esi: 0,

            tds: 0,

            employerPf: 0,

            employerEsi: 0,

            totalDeductions: 0,

            netPayable: 0

        };

        for (const emp of employees) {

            const payroll =
                payrollMap.get(emp.empId) || {};

            const present =
                Number(payroll.presentDays || 0);

            const leave =
                Number(payroll.leaveDays || 0);

            const absent =
                Number(payroll.absentDays || 0);

            const sunday =
                Number(payroll.sundayDays || 0);

            const holiday =
                Number(payroll.holidayDays || 0);

            const grossSalary =
                Number(payroll.grossSalary || 0);

            const netPayable =
                Number(payroll.netPayable || 0);

            const advance =
                Number(payroll.advance || 0);

            const pf = Number(payroll.pf || 0);

            const esi = Number(payroll.esi || 0);

            const tds = Number(payroll.tds || 0);

            const employerPf =
                Number(payroll.employerPf || 0);

            const employerEsi =
                Number(payroll.employerEsi || 0);

            const totalDeductions =
                payroll.totalDeductions ??
                fix(grossSalary - netPayable);

            totals.grossSalary += grossSalary;

            totals.advance += advance;

            totals.pf += pf;

            totals.esi += esi;

            totals.tds += tds;

            totals.employerPf += employerPf;

            totals.employerEsi += employerEsi;

            totals.totalDeductions += totalDeductions;

            totals.netPayable += netPayable;

            worksheet.addRow({

                empId: emp.empId,

                name: emp.name,

                designation:
                    payroll.designation ||
                    emp.designation ||
                    "",

                company: payroll.companyName || "",

                bankName: payroll.bankName || "",

                accountNumber:
                    payroll.accountNumber || "",

                ifsc: payroll.ifscCode || "",

                salary: payroll.salary || 0,

                perDayPayment:
                    payroll.dailySalary || 0,

                perHourPayment:
                    payroll.hourlyRate || 0,

                daysInMonth:
                    payroll.daysInMonth || 0,

                workingDays: present + leave,

                nonWorkingPaidDays: sunday + holiday,

                payableDays:
                    present + leave + sunday + holiday,

                presentDays: present,

                leaveDays: leave,

                absentDays: absent,

                sundayDays: sunday,

                holidayDays: holiday,

                attendanceSalary:
                    payroll.attendanceSalary || 0,

                food: payroll.food || 0,

                stay: payroll.stay || 0,

                ot: payroll.overtimeAmount || 0,

                grossSalary,

                advance,

                pf,

                esi,

                tds,

                employerPf,

                employerEsi,

                totalDeductions,

                netPayable

            });
        }

        // EXCEL STYLING

        const headerRow = worksheet.getRow(1);

        headerRow.font = {

            bold: true,

            color: { argb: "FFFFFFFF" }

        };

        headerRow.fill = {

            type: "pattern",

            pattern: "solid",

            fgColor: { argb: "FF1F4E78" }

        };

        headerRow.alignment = {

            vertical: "middle",

            horizontal: "center"

        };

        headerRow.height = 28;

        worksheet.views = [

            {
                state: "frozen",
                ySplit: 1
            }

        ];

        worksheet.autoFilter = {

            from: "A1",

            to: {
                row: 1,
                column: worksheet.columns.length
            }

        };

        const totalRow = worksheet.addRow({

            name: "TOTAL",

            ...Object.fromEntries(
                Object.entries(totals).map(
                    ([key, value]) => [key, fix(value)]
                )
            )

        });

        totalRow.font = { bold: true };

        totalRow.fill = {

            type: "pattern",

            pattern: "solid",

            fgColor: { argb: "FFE2E8F0" }

        };

        res.setHeader(

            "Content-Type",

            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

        );

        res.setHeader(

            "Content-Disposition",

            `attachment; filename=Payroll-${formattedMonth}.xlsx`

        );

        await workbook.xlsx.write(res);

        res.end();

    } catch (error) {

        console.error(
            "Excel Download Error:",
            error.message
        );

        if (!res.headersSent) {

            return res.status(500).json({

                success: false,

                message: "Failed to generate payroll"

            });
        }

        res.end();
    }
});

// ==========================================
// CREATE AND PREVIEW PAYROLL
// ==========================================

async function createOrPreview(req, res) {

    try {

        const empId = req.params.empId.trim();

        const employee = await Employee
            .findOne({ empId })
            .select("_id empId name designation")
            .lean();

        if (!employee) {

            return res.status(400).json({

                message: "Employee not found"

            });
        }

        const profile =
            await getProfileByEmpId(empId);

        let {

            month,

            presentDays,

            leaveDays,

            absentDays,

            salary: bodySalary,

            advance = 0,

            food = 0,

            stay = 0,

            overtimeHours = 0

        } = req.body;

        if (!validMonth(month)) {

            return res.status(400).json({

                message: "Month format must be YYYY-MM"

            });
        }

        const [year, monthNumber] =
            month.split("-").map(Number);

        const prefix =
            `${year}-${String(monthNumber).padStart(2, "0")}`;

        const salary = deductionAmount(
            bodySalary ?? profile?.slry ?? 0,
            "Salary"
        );

        if (salary <= 0) {

            return res.status(400).json({

                message: "Salary must be greater than zero"

            });
        }

        const daysInMonth =
            new Date(year, monthNumber, 0).getDate();

        let finalPresentDays =
            deductionAmount(presentDays, "Present days");

        let finalAbsentDays =
            deductionAmount(absentDays, "Absent days");

        let finalLeaveDays =
            deductionAmount(leaveDays, "Leave days");

        // ==========================================
        // FETCH ATTENDANCE SUMMARY
        // ==========================================

        if (

            finalPresentDays === 0 &&

            finalAbsentDays === 0 &&

            finalLeaveDays === 0

        ) {

            const summary =
                await MonthlySummary.findOne({

                    empId,

                    month: prefix

                });

            if (summary) {

                finalPresentDays =
                    Number(summary.present || 0);

                finalAbsentDays =
                    Number(summary.absent || 0);

                finalLeaveDays =
                    Number(summary.leave || 0);

            }
        }

        // ==========================================
        // SUNDAY CALCULATION
        // ==========================================

        let sundayDays = 0;

        for (let i = 1; i <= daysInMonth; i++) {

            const date = new Date(
                year,
                monthNumber - 1,
                i
            );

            if (date.getDay() === 0) {

                sundayDays++;

            }
        }

        // ==========================================
        // HOLIDAY CALCULATION
        // ==========================================

        const holidayDays =
            await Holiday.countDocuments({

                month: prefix

            });

        // ==========================================
        // DAYS CALCULATION
        // ==========================================

        const workingDays =
            finalPresentDays + finalLeaveDays;

        const nonWorkingPaidDays =
            sundayDays + holidayDays;

        const payableDays =
            finalPresentDays +
            finalLeaveDays +
            sundayDays +
            holidayDays;

        const totalOfficeDays =
            daysInMonth - sundayDays - holidayDays;

        if (
            ![
                finalPresentDays,
                finalAbsentDays,
                finalLeaveDays
            ].every(n => Number.isFinite(n) && n >= 0) ||
            totalOfficeDays < 0 ||
            finalPresentDays +
            finalAbsentDays +
            finalLeaveDays > totalOfficeDays
        ) {

            return res.status(400).json({

                message: "Invalid attendance day counts"

            });
        }

        // ==========================================
        // EXISTING SALARY CALCULATION
        // ==========================================

        const dailySalary = fix(
            salary / daysInMonth
        );

        const hourlyRate = fix(
            dailySalary / 8
        );

        const attendanceSalary = fix(
            finalPresentDays * dailySalary
        );

        const sundayHolidaySalary = fix(
            (sundayDays + holidayDays) *
            dailySalary
        );

        food = deductionAmount(food, "Food");

        stay = deductionAmount(stay, "Stay");

        overtimeHours = deductionAmount(
            overtimeHours,
            "Overtime hours"
        );

        advance = deductionAmount(
            advance,
            "Advance"
        );

        const foodAmount = fix(
            food * finalPresentDays
        );

        const stayAmount = fix(stay);

        const overtimeAmount = fix(
            overtimeHours * hourlyRate
        );

        // ==========================================
        // GROSS SALARY
        // ==========================================

        const grossSalary = fix(

            attendanceSalary +

            sundayHolidaySalary +

            foodAmount +

            stayAmount +

            overtimeAmount

        );

        // ==========================================
        // AUTOMATIC PF, ESI AND TDS
        // ==========================================

        const statutory =
            await calculateStatutory({

                empId,

                month: prefix,

                base:
                    attendanceSalary +
                    sundayHolidaySalary,

                food: foodAmount,

                stay: stayAmount,

                overtime: overtimeAmount

            });

        const {

            pf,

            esi,

            tds,

            employerPf,

            employerEsi,

            pfWages,

            esiWages

        } = statutory;

        // ==========================================
        // TOTAL DEDUCTIONS
        // ==========================================

        const totalDeductions = fix(

            advance +

            pf +

            esi +

            tds

        );

        if (

            !Number.isFinite(grossSalary) ||

            totalDeductions > grossSalary

        ) {

            return res.status(400).json({

                message:
                    "Invalid gross salary or deductions exceed gross salary"

            });
        }

        // ==========================================
        // FINAL NET PAYABLE
        // ==========================================

        const netPayable = fix(

            grossSalary - totalDeductions

        );

        // ==========================================
        // BANK DETAILS
        // ==========================================

        const bankName =
            profile?.userAccount?.bank_name || "";

        const accountNumber =
            profile?.userAccount?.account_number || "";

        const ifscCode =
            profile?.userAccount?.Ifsc_code || "";

        // ==========================================
        // PAYROLL DATA
        // ==========================================

        const payrollData = {

            empId,

            month: prefix,

            salary,

            daysInMonth,

            dailySalary,

            hourlyRate,

            totalOfficeDays,

            presentDays: finalPresentDays,

            absentDays: finalAbsentDays,

            leaveDays: finalLeaveDays,

            holidayDays,

            sundayDays,

            workingDays,

            nonWorkingPaidDays,

            payableDays,

            attendanceSalary,

            sundayHolidaySalary,

            food: foodAmount,

            stay: stayAmount,

            overtimeHours,

            overtimeAmount,

            advance,

            grossSalary,

            pf,

            esi,

            tds,

            employerPf,

            employerEsi,

            pfWages,

            esiWages,

            totalDeductions,

            netPayable,

            bankName,

            accountNumber,

            ifscCode,

            designation: employee.designation || ""

        };

        // ==========================================
        // PREVIEW WITHOUT DATABASE SAVE
        // ==========================================

        if (req.path.startsWith("/preview/")) {

            return res.status(200).json({

                success: true,

                message: "Payroll calculated successfully",

                payroll: {

                    grossSalary,

                    pf,

                    esi,

                    tds,

                    employerPf,

                    employerEsi,

                    pfWages,

                    esiWages,

                    advance,

                    totalDeductions,

                    netPayable

                }

            });
        }

        // ==========================================
        // SAVE PAYROLL
        // ==========================================

        const payroll = new Payroll(payrollData);

        await payroll.save();

        return res.status(201).json({

            success: true,

            message: "Payroll created successfully",

            payroll

        });

    } catch (error) {

        console.error(
            "Payroll Calculation Error:",
            error.message
        );

        if (error.code === 11000) {

            return res.status(409).json({

                success: false,

                message:
                    "Payroll already exists for this employee and month"

            });
        }

        if (error.status === 400) {

            return res.status(400).json({

                success: false,

                message: error.message

            });
        }

        return res.status(500).json({

            success: false,

            message: "Failed to calculate payroll"

        });
    }
}

// ==========================================
// PAYROLL PREVIEW API
// ==========================================

router.post(
    "/preview/:empId",
    createOrPreview
);

// ==========================================
// CREATE PAYROLL API
// ==========================================

router.post(
    "/create-aproll/:empId",
    createOrPreview
);

// ==========================================
// GET PAYROLL BY EMPLOYEE ID
// ==========================================

router.get("/payroll/:empId", async (req, res) => {

    try {

        const empId = req.params.empId.trim();

        const payrolls = await Payroll
            .find({ empId })
            .sort({ month: -1 })
            .lean();

        if (!payrolls.length) {

            return res.status(404).json({

                success: false,

                message: `No payroll found for ${empId}`

            });
        }

        const sum = (key) => fix(

            payrolls.reduce(

                (total, item) =>
                    total + Number(item[key] || 0),

                0

            )

        );

        return res.status(200).json({

            success: true,

            employee: empId,

            summary: {

                totalPayrolls: payrolls.length,

                totalGrossSalary: sum("grossSalary"),

                totalOvertime: sum("overtimeAmount"),

                totalPF: sum("pf"),

                totalESI: sum("esi"),

                totalTDS: sum("tds"),

                totalEmployerPF: sum("employerPf"),

                totalEmployerESI: sum("employerEsi"),

                totalDeductions: sum("totalDeductions"),

                totalNetPayable: sum("netPayable")

            },

            payrolls

        });

    } catch (error) {

        console.error(
            "Payroll Fetch Error:",
            error.message
        );

        return res.status(500).json({

            success: false,

            message: "Error fetching payroll"

        });
    }
});

// ==========================================
// UPDATE PAYROLL
// ==========================================

router.put("/:id/payroll", async (req, res) => {

    try {

        const existing = await Payroll.findById(
            req.params.id
        );

        if (!existing) {

            return res.status(404).json({

                message: "Payroll not found"

            });
        }

        const changes = {};

        const allowed = [

            "totalOfficeDays",

            "presentDays",

            "absentDays",

            "leaveDays",

            "salary",

            "advance",

            "food"

        ];

        for (const field of allowed) {

            if (

                Object.prototype.hasOwnProperty.call(
                    req.body,
                    field
                )

            ) {

                changes[field] = deductionAmount(

                    req.body[field],

                    field

                );
            }
        }

        const merged = {

            ...existing.toObject(),

            ...changes

        };

        const earningsChanged = [

            "salary",

            "totalOfficeDays",

            "presentDays",

            "leaveDays",

            "paidLeaveDays",

            "food"

        ].some(

            key => Object.prototype.hasOwnProperty.call(
                req.body,
                key
            )

        );

        let grossSalary =
            Number(existing.grossSalary || 0);

        let foodDeduction = 0;

        if (earningsChanged) {

            // EXISTING UPDATE SALARY LOGIC

            if (merged.totalOfficeDays <= 0) {

                return res.status(400).json({

                    message:
                        "Total office days must be positive"

                });
            }

            const paidLeaveDays = deductionAmount(

                req.body.paidLeaveDays ??
                merged.leaveDays,

                "Paid leave days"

            );

            grossSalary = fix(

                merged.salary /
                merged.totalOfficeDays *

                (merged.presentDays + paidLeaveDays)

            );

            foodDeduction =
                Number(merged.food || 0);

        } else {

            // RETAIN EXISTING NON-STATUTORY DEDUCTIONS

            foodDeduction = Math.max(

                0,

                fix(

                    grossSalary -

                    Number(existing.netPayable || 0) -

                    Number(existing.advance || 0) -

                    Number(existing.pf || 0) -

                    Number(existing.esi || 0) -

                    Number(existing.tds || 0)

                )

            );
        }

        // RECALCULATE STATUTORY DEDUCTIONS

        const statutory =
            await calculateStatutory({

                empId: existing.empId,

                month: existing.month,

                base: earningsChanged

                    ? grossSalary

                    : Math.max(

                        0,

                        grossSalary -

                        Number(existing.food || 0) -

                        Number(existing.stay || 0) -

                        Number(existing.overtimeAmount || 0)

                    ),

                food: earningsChanged

                    ? 0

                    : Number(existing.food || 0),

                stay: earningsChanged

                    ? 0

                    : Number(existing.stay || 0),

                overtime: earningsChanged

                    ? 0

                    : Number(existing.overtimeAmount || 0),

                excludeId: existing._id

            });

        const { pf, esi, tds } = statutory;

        const totalDeductions = fix(

            Number(merged.advance || 0) +

            foodDeduction +

            pf +

            esi +

            tds

        );

        if (

            !Number.isFinite(grossSalary) ||

            totalDeductions > grossSalary

        ) {

            return res.status(400).json({

                message:
                    "Invalid gross salary or deductions exceed gross salary"

            });
        }

        const netPayable = fix(

            grossSalary - totalDeductions

        );

        const updated =
            await Payroll.findByIdAndUpdate(

                req.params.id,

                {

                    ...changes,

                    grossSalary,

                    ...statutory,

                    totalDeductions,

                    netPayable

                },

                {

                    new: true,

                    runValidators: true

                }

            );

        return res.status(200).json({

            success: true,

            message: "Payroll updated successfully",

            updated

        });

    } catch (error) {

        console.error(
            "Payroll Update Error:",
            error.message
        );

        return res.status(
            error.status === 400 ? 400 : 500
        ).json({

            success: false,

            message: error.status === 400

                ? error.message

                : "Error updating payroll"

        });
    }
});

// ==========================================
// DELETE PAYROLL
// ==========================================

router.delete("/emp/:empId/:month", async (req, res) => {

    try {

        const { empId, month } = req.params;

        const deleted =
            await Payroll.findOneAndDelete({

                empId,

                month

            });

        if (!deleted) {

            return res.status(404).json({

                success: false,

                message:
                    `No payroll found for ${empId} in ${month}`

            });
        }

        return res.status(200).json({

            success: true,

            message: "Payroll deleted successfully",

            deleted

        });

    } catch (error) {

        return res.status(500).json({

            success: false,

            message: "Error deleting payroll"

        });
    }
});

module.exports = router;