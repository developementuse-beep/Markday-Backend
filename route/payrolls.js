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

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const fix = (n) => Number(Number(n).toFixed(2));

function deductionAmount(value, field) {

    if (
        value === undefined ||
        value === null ||
        value === ""
    ) {
        return 0;
    }

    if (
        (typeof value !== "number" &&
         typeof value !== "string") ||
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

// ==========================================
// GET EMPLOYEE PROFILE
// ==========================================

async function getProfileByEmpId(empId) {

    try {

        const employee = await Employee.findOne({
            empId
        }).select("_id").lean();

        if (!employee) {
            return null;
        }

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

        const payrolls = await Payroll.find()
            .sort({ createdAt: -1 })
            .lean();

        const employees = await Employee.find()
            .select("empId name")
            .lean();

        const employeeMap = new Map(
            employees.map(emp => [
                emp.empId,
                emp.name
            ])
        );

        const data = payrolls.map(p => ({

            _id: p._id,

            empId: p.empId,

            name:
                employeeMap.get(p.empId) ||
                "Unknown",

            month: p.month,

            totalOfficeDays:
                p.totalOfficeDays ?? 0,

            presentDays:
                p.presentDays ?? 0,

            leaveDays:
                p.leaveDays ?? 0,

            absentDays:
                p.absentDays ?? 0,

            holidayDays:
                p.holidayDays ??
                p.restDays ??
                p.weekOffDays ??
                0,

            sundayDays:
                p.sundayDays ?? 0,

            salary:
                p.salary ?? 0,

            dailySalary:
                p.dailySalary ?? 0,

            perDayCost:
                p.perDayCost ??
                p.dailySalary ??
                0,

            hourlyRate:
                p.hourlyRate ?? 0,

            payableDays:
                p.payableDays ??
                (
                    (p.presentDays || 0) +
                    (p.leaveDays || 0) +
                    (p.holidayDays || 0) +
                    (p.sundayDays || 0)
                ),

            overtimeHours:
                p.overtimeHours ??
                p.otHours ??
                0,

            overtimeAmount:
                p.overtimeAmount ??
                p.otAmount ??
                0,

            // EMPLOYEE DEDUCTIONS

            pf: p.pf ?? 0,

            esi: p.esi ?? 0,

            tds: p.tds ?? 0,

            // EMPLOYER CONTRIBUTIONS

            employerPf:
                p.employerPf ?? 0,

            employerEsi:
                p.employerEsi ?? 0,

            pfWages:
                p.pfWages ?? 0,

            esiWages:
                p.esiWages ?? 0,

            grossSalary:
                p.grossSalary ??
                p.gross ??
                0,

            advance:
                p.advance ?? 0,

            food:
                p.food ?? 0,

            stay:
                p.stay ?? 0,

            totalDeductions:
                p.totalDeductions ??
                fix(
                    (p.grossSalary ?? p.gross ?? 0) -
                    (p.netPayable ?? p.netPay ?? 0)
                ),

            netPayable:
                p.netPayable ??
                p.netPay ??
                0,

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

        if (
            !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Month format must be YYYY-MM"

            });
        }

        const [year, m] = month.split("-");

        const formattedMonth =
            `${monthNames[Number(m) - 1]}-${year}`;

        const payrolls = await Payroll.find({
            month
        }).lean();

        const employees = await Employee.find()
            .select("empId name")
            .lean();

        const payrollMap = new Map(
            payrolls.map(p => [p.empId, p])
        );

        const workbook = new ExcelJS.Workbook();

        const worksheet = workbook.addWorksheet(
            `Payroll-${formattedMonth}`
        );

        worksheet.columns = [

            {
                header: "Employee ID",
                key: "empId",
                width: 15
            },

            {
                header: "Employee Name",
                key: "name",
                width: 25
            },

            {
                header: "Designation",
                key: "designation",
                width: 20
            },

            {
                header: "Company",
                key: "company",
                width: 20
            },

            {
                header: "Bank Name",
                key: "bankName",
                width: 20
            },

            {
                header: "Account Number",
                key: "accountNumber",
                width: 25
            },

            {
                header: "IFSC Code",
                key: "ifsc",
                width: 15
            },

            {
                header: "Monthly Salary",
                key: "salary",
                width: 18
            },

            {
                header: "Per Day",
                key: "dailySalary",
                width: 15
            },

            {
                header: "Per Hour",
                key: "hourlyRate",
                width: 15
            },

            {
                header: "Days In Month",
                key: "daysInMonth",
                width: 15
            },

            {
                header: "Working Days",
                key: "workingDays",
                width: 15
            },

            {
                header: "Non Working Paid",
                key: "nonWorkingPaidDays",
                width: 20
            },

            {
                header: "Payable Days",
                key: "payableDays",
                width: 15
            },

            {
                header: "Present",
                key: "presentDays",
                width: 12
            },

            {
                header: "Leave",
                key: "leaveDays",
                width: 12
            },

            {
                header: "Absent",
                key: "absentDays",
                width: 12
            },

            {
                header: "Sunday",
                key: "sundayDays",
                width: 12
            },

            {
                header: "Holiday",
                key: "holidayDays",
                width: 12
            },

            {
                header: "Attendance Salary",
                key: "attendanceSalary",
                width: 20
            },

            {
                header: "Food",
                key: "food",
                width: 15
            },

            {
                header: "Stay",
                key: "stay",
                width: 15
            },

            {
                header: "Overtime",
                key: "overtimeAmount",
                width: 15
            },

            {
                header: "Gross Salary",
                key: "grossSalary",
                width: 18
            },

            {
                header: "Advance",
                key: "advance",
                width: 15
            },

            {
                header: "Employee PF",
                key: "pf",
                width: 15
            },

            {
                header: "Employee ESI",
                key: "esi",
                width: 15
            },

            {
                header: "TDS",
                key: "tds",
                width: 15
            },

            {
                header: "Employer PF",
                key: "employerPf",
                width: 15
            },

            {
                header: "Employer ESI",
                key: "employerEsi",
                width: 15
            },

            {
                header: "Total Deductions",
                key: "totalDeductions",
                width: 20
            },

            {
                header: "Net Payable",
                key: "netPayable",
                width: 18
            }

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

            const p =
                payrollMap.get(emp.empId) || {};

            const presentDays =
                Number(p.presentDays || 0);

            const leaveDays =
                Number(p.leaveDays || 0);

            const absentDays =
                Number(p.absentDays || 0);

            const sundayDays =
                Number(p.sundayDays || 0);

            const holidayDays =
                Number(p.holidayDays || 0);

            const grossSalary =
                Number(p.grossSalary || 0);

            const netPayable =
                Number(p.netPayable || 0);

            const row = {

                empId: emp.empId,

                name: emp.name,

                designation:
                    p.designation || "",

                company:
                    p.companyName || "",

                bankName:
                    p.bankName || "",

                accountNumber:
                    p.accountNumber || "",

                ifsc:
                    p.ifscCode || "",

                salary:
                    Number(p.salary || 0),

                dailySalary:
                    Number(p.dailySalary || 0),

                hourlyRate:
                    Number(p.hourlyRate || 0),

                daysInMonth:
                    Number(p.daysInMonth || 0),

                workingDays:
                    presentDays + leaveDays,

                nonWorkingPaidDays:
                    sundayDays + holidayDays,

                payableDays:
                    p.payableDays ??
                    (
                        presentDays +
                        leaveDays +
                        sundayDays +
                        holidayDays
                    ),

                presentDays,

                leaveDays,

                absentDays,

                sundayDays,

                holidayDays,

                attendanceSalary:
                    Number(p.attendanceSalary || 0),

                food:
                    Number(p.food || 0),

                stay:
                    Number(p.stay || 0),

                overtimeAmount:
                    Number(p.overtimeAmount || 0),

                grossSalary,

                advance:
                    Number(p.advance || 0),

                pf:
                    Number(p.pf || 0),

                esi:
                    Number(p.esi || 0),

                tds:
                    Number(p.tds || 0),

                employerPf:
                    Number(p.employerPf || 0),

                employerEsi:
                    Number(p.employerEsi || 0),

                totalDeductions:
                    p.totalDeductions ??
                    fix(grossSalary - netPayable),

                netPayable

            };

            for (const key of Object.keys(totals)) {

                totals[key] += Number(
                    row[key] || 0
                );
            }

            worksheet.addRow(row);
        }

        const headerRow = worksheet.getRow(1);

        headerRow.font = {

            bold: true,

            color: {
                argb: "FFFFFFFF"
            }

        };

        headerRow.fill = {

            type: "pattern",

            pattern: "solid",

            fgColor: {
                argb: "FF1F4E78"
            }

        };

        headerRow.alignment = {

            vertical: "middle",

            horizontal: "center"

        };

        headerRow.height = 25;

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

        for (const key of Object.keys(totals)) {

            totals[key] = fix(totals[key]);

            worksheet.getColumn(key).numFmt =
                '#,##0.00';
        }

        const totalRow = worksheet.addRow({

            name: "TOTAL",

            ...totals

        });

        totalRow.font = {
            bold: true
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

        return res.end();

    } catch (error) {

        console.error(
            "Excel Download Error:",
            error.message
        );

        if (res.headersSent) {
            return res.end();
        }

        return res.status(500).json({

            success: false,

            message: "Failed to generate payroll"

        });
    }
});

// ==========================================
// CREATE AND PREVIEW PAYROLL
// ==========================================

async function createOrPreview(req, res) {

    try {

        const empId = String(
            req.params.empId || ""
        ).trim();

        // ==========================
        // EMPLOYEE VALIDATION
        // ==========================

        const employee = await Employee.findOne({
            empId
        }).select(
            "_id empId name designation"
        ).lean();

        if (!employee) {

            return res.status(400).json({

                success: false,

                message: "Employee not found"

            });
        }

        const profile =
            await getProfileByEmpId(empId);

        // ==========================
        // REQUEST BODY
        // ==========================

        const {

            month,

            presentDays,

            leaveDays,

            absentDays,

            salary: bodySalary,

            advance: bodyAdvance = 0,

            food = 0,

            stay = 0,

            overtimeHours: bodyOvertime = 0

        } = req.body;

        // ==========================
        // MONTH VALIDATION
        // ==========================

        if (

            typeof month !== "string" ||

            !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)

        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Valid payroll month is required"

            });
        }

        const [year, monthNumber] =
            month.split("-").map(Number);

        const prefix = month;

        // ==========================
        // SALARY VALIDATION
        // ==========================

        const salary = deductionAmount(

            bodySalary ??
            profile?.slry ??
            0,

            "Salary"

        );

        if (salary <= 0) {

            return res.status(400).json({

                success: false,

                message:
                    "Salary must be greater than zero"

            });
        }

        const advance = deductionAmount(

            bodyAdvance,

            "Advance"

        );

        const foodRate = deductionAmount(

            food,

            "Food"

        );

        const stayAmount = deductionAmount(

            stay,

            "Stay"

        );

        const overtimeHours = deductionAmount(

            bodyOvertime,

            "Overtime hours"

        );

        // ==========================
        // MONTH DAYS
        // ==========================

        const daysInMonth = new Date(

            year,

            monthNumber,

            0

        ).getDate();

        // ==========================
        // ATTENDANCE DAYS
        // ==========================

        let finalPresentDays = deductionAmount(

            presentDays,

            "Present days"

        );

        let finalAbsentDays = deductionAmount(

            absentDays,

            "Absent days"

        );

        let finalLeaveDays = deductionAmount(

            leaveDays,

            "Leave days"

        );

        // ==========================
        // FETCH MONTHLY SUMMARY
        // ==========================

        if (

            finalPresentDays === 0 &&

            finalAbsentDays === 0 &&

            finalLeaveDays === 0

        ) {

            const summary =
                await MonthlySummary.findOne({

                    empId,

                    month: prefix

                }).lean();

            if (summary) {

                finalPresentDays = deductionAmount(
                    summary.present,
                    "Present days"
                );

                finalAbsentDays = deductionAmount(
                    summary.absent,
                    "Absent days"
                );

                finalLeaveDays = deductionAmount(
                    summary.leave,
                    "Leave days"
                );
            }
        }

        if (

            finalPresentDays +

            finalAbsentDays +

            finalLeaveDays >

            daysInMonth

        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Attendance days exceed days in month"

            });
        }

        // ==========================
        // SUNDAY CALCULATION
        // ==========================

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

        // ==========================
        // HOLIDAYS FROM DATABASE
        // ==========================

        const holidayDays =
            await Holiday.countDocuments({

                month: prefix

            });

        // ==========================
        // DAYS CALCULATION
        // ==========================

        const workingDays =

            finalPresentDays +

            finalLeaveDays;

        const nonWorkingPaidDays =

            sundayDays +

            holidayDays;

        const payableDays =

            finalPresentDays +

            finalLeaveDays +

            sundayDays +

            holidayDays;

        const totalOfficeDays =

            daysInMonth -

            sundayDays -

            holidayDays;

        if (totalOfficeDays <= 0) {

            return res.status(400).json({

                success: false,

                message: "Invalid office days"

            });
        }

        // ==========================
        // EXISTING SALARY LOGIC
        // ==========================

        const dailySalary = fix(

            salary / daysInMonth

        );

        const hourlyRate = fix(

            dailySalary / 8

        );

        const attendanceSalary = fix(

            finalPresentDays *

            dailySalary

        );

        const sundayHolidaySalary = fix(

            (sundayDays + holidayDays) *

            dailySalary

        );

        const foodAmount = fix(

            foodRate *

            finalPresentDays

        );

        const overtimeAmount = fix(

            overtimeHours *

            hourlyRate

        );

        // ==========================
        // GROSS SALARY
        // ==========================

        const grossSalary = fix(

            attendanceSalary +

            sundayHolidaySalary +

            foodAmount +

            stayAmount +

            overtimeAmount

        );

        // ======================================
        // AUTOMATIC PF, ESI AND TDS ESTIMATION
        // NO STATUTORY CONFIG DATABASE REQUIRED
        // ======================================

        const statutory =
            await calculateStatutory({

                salary,

                base:
                    attendanceSalary +
                    sundayHolidaySalary,

                food: foodAmount,

                stay: stayAmount,

                overtime: overtimeAmount,

                payableDays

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

        // ==========================
        // TOTAL DEDUCTIONS
        // ==========================

        const totalDeductions = fix(

            advance +

            pf +

            esi +

            tds

        );

        if (

            !Number.isFinite(grossSalary) ||

            !Number.isFinite(totalDeductions) ||

            totalDeductions > grossSalary

        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Total deductions exceed gross salary"

            });
        }

        // ==========================
        // NET PAYABLE
        // ==========================

        const netPayable = fix(

            grossSalary -

            totalDeductions

        );

        // ==========================
        // PAYROLL PREVIEW
        // NO DATABASE SAVE
        // ==========================

        if (req.path.startsWith("/preview/")) {

            return res.status(200).json({

                success: true,

                calculationMode: "estimate",

                payroll: {

                    empId,

                    name: employee.name,

                    month: prefix,

                    salary,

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

        // ==========================
        // DUPLICATE PAYROLL CHECK
        // ==========================

        const existingPayroll =
            await Payroll.exists({

                empId,

                month: prefix

            });

        if (existingPayroll) {

            return res.status(409).json({

                success: false,

                message:
                    "Payroll already exists for this employee and month"

            });
        }

        // ==========================
        // BANK DETAILS
        // ==========================

        const bankName =

            profile?.userAccount?.bank_name ||

            "";

        const accountNumber =

            profile?.userAccount?.account_number ||

            "";

        const ifscCode =

            profile?.userAccount?.Ifsc_code ||

            "";

        // ==========================
        // SAVE PAYROLL
        // ==========================

        const payroll = new Payroll({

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

            // EMPLOYEE DEDUCTIONS

            pf,

            esi,

            tds,

            // EMPLOYER CONTRIBUTIONS

            employerPf,

            employerEsi,

            pfWages,

            esiWages,

            totalDeductions,

            netPayable,

            bankName,

            accountNumber,

            ifscCode,

            designation:
                employee.designation || ""

        });

        await payroll.save();

        return res.status(201).json({

            success: true,

            calculationMode: "estimate",

            message:
                "Payroll created successfully",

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

        if (

            error.status === 400 ||

            error.name === "ValidationError"

        ) {

            return res.status(400).json({

                success: false,

                message: error.message

            });
        }

        return res.status(500).json({

            success: false,

            message:
                "Failed to calculate payroll"

        });
    }
}

// ==========================================
// PREVIEW PAYROLL API
// ==========================================

router.post(

    "/preview/:empId",

    createOrPreview

);

// ==========================================
// CREATE PAYROLL API
// EXISTING ENDPOINT RETAINED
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

        const empId = String(
            req.params.empId
        ).trim();

        const payrolls = await Payroll.find({

            empId

        }).sort({

            month: -1

        }).lean();

        if (!payrolls.length) {

            return res.status(404).json({

                success: false,

                message:
                    `No payroll found for ${empId}`

            });
        }

        const totals = payrolls.reduce(

            (sum, item) => {

                sum.totalGrossSalary +=
                    Number(item.grossSalary || 0);

                sum.totalNetPayable +=
                    Number(item.netPayable || 0);

                sum.totalOvertime +=
                    Number(item.overtimeAmount || 0);

                sum.totalPF +=
                    Number(item.pf || 0);

                sum.totalESI +=
                    Number(item.esi || 0);

                sum.totalTDS +=
                    Number(item.tds || 0);

                sum.totalEmployerPF +=
                    Number(item.employerPf || 0);

                sum.totalEmployerESI +=
                    Number(item.employerEsi || 0);

                sum.totalDeductions +=
                    Number(
                        item.totalDeductions ??
                        (
                            Number(item.grossSalary || 0) -
                            Number(item.netPayable || 0)
                        )
                    );

                return sum;
            },

            {

                totalGrossSalary: 0,

                totalNetPayable: 0,

                totalOvertime: 0,

                totalPF: 0,

                totalESI: 0,

                totalTDS: 0,

                totalEmployerPF: 0,

                totalEmployerESI: 0,

                totalDeductions: 0

            }

        );

        for (const key of Object.keys(totals)) {

            totals[key] = fix(totals[key]);
        }

        return res.status(200).json({

            success: true,

            employee: empId,

            summary: {

                totalPayrolls: payrolls.length,

                ...totals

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

        const existing =
            await Payroll.findById(req.params.id);

        if (!existing) {

            return res.status(404).json({

                success: false,

                message: "Payroll not found"

            });
        }

        // ==========================
        // ALLOWED EDITABLE FIELDS
        // ==========================

        const allowed = [

            "totalOfficeDays",

            "presentDays",

            "absentDays",

            "leaveDays",

            "salary",

            "advance",

            "food"

        ];

        const changes = {};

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

        if (Number(merged.salary) <= 0) {

            return res.status(400).json({

                success: false,

                message:
                    "Salary must be greater than zero"

            });
        }

        // ==========================
        // CHECK EARNINGS CHANGES
        // ==========================

        const earningsChanged = [

            "salary",

            "totalOfficeDays",

            "presentDays",

            "leaveDays",

            "paidLeaveDays",

            "food"

        ].some(field =>

            Object.prototype.hasOwnProperty.call(

                req.body,

                field

            )

        );

        let grossSalary = Number(

            existing.grossSalary || 0

        );

        let foodDeduction = 0;

        let payableDays = Number(

            existing.payableDays || 0

        );

        // ==========================
        // RETAIN EXISTING UPDATE LOGIC
        // ==========================

        if (earningsChanged) {

            if (

                Number(merged.totalOfficeDays) <= 0

            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Total office days must be positive"

                });
            }

            const paidLeaveDays = deductionAmount(

                req.body.paidLeaveDays ??

                merged.leaveDays ??

                0,

                "Paid leave days"

            );

            payableDays =

                Number(merged.presentDays || 0) +

                paidLeaveDays;

            if (

                payableDays >

                Number(merged.totalOfficeDays)

            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Payable days exceed office days"

                });
            }

            grossSalary = fix(

                (

                    Number(merged.salary) /

                    Number(merged.totalOfficeDays)

                ) *

                payableDays

            );

            foodDeduction = Number(

                merged.food || 0

            );

        } else {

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

        // ======================================
        // AUTOMATIC PF, ESI AND TDS RECALCULATION
        // ======================================

        const statutory =
            await calculateStatutory({

                salary: Number(merged.salary),

                base: earningsChanged

                    ? grossSalary

                    : Math.max(

                        0,

                        grossSalary -

                        Number(existing.food || 0) -

                        Number(existing.stay || 0) -

                        Number(
                            existing.overtimeAmount || 0
                        )

                    ),

                food: earningsChanged

                    ? 0

                    : Number(existing.food || 0),

                stay: earningsChanged

                    ? 0

                    : Number(existing.stay || 0),

                overtime: earningsChanged

                    ? 0

                    : Number(
                        existing.overtimeAmount || 0
                    ),

                payableDays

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

        // ==========================
        // TOTAL DEDUCTIONS
        // ==========================

        const totalDeductions = fix(

            Number(merged.advance || 0) +

            foodDeduction +

            pf +

            esi +

            tds

        );

        if (

            !Number.isFinite(grossSalary) ||

            !Number.isFinite(totalDeductions) ||

            totalDeductions > grossSalary

        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Deductions exceed gross salary"

            });
        }

        const netPayable = fix(

            grossSalary -

            totalDeductions

        );

        // ==========================
        // UPDATE DATABASE
        // ==========================

        const updated =
            await Payroll.findByIdAndUpdate(

                req.params.id,

                {

                    ...changes,

                    grossSalary,

                    payableDays,

                    pf,

                    esi,

                    tds,

                    employerPf,

                    employerEsi,

                    pfWages,

                    esiWages,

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

            calculationMode: "estimate",

            message:
                "Payroll updated successfully",

            updated

        });

    } catch (error) {

        console.error(

            "Payroll Update Error:",

            error.message

        );

        if (

            error.status === 400 ||

            error.name === "ValidationError" ||

            error.name === "CastError"

        ) {

            return res.status(400).json({

                success: false,

                message: error.message

            });
        }

        return res.status(500).json({

            success: false,

            message: "Error updating payroll"

        });
    }
});

// ==========================================
// DELETE PAYROLL
// ==========================================

router.delete("/emp/:empId/:month", async (req, res) => {

    try {

        const empId = String(
            req.params.empId
        ).trim();

        const { month } = req.params;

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

            message:
                `Payroll for ${empId} (${month}) deleted`,

            deleted

        });

    } catch (error) {

        console.error(

            "Payroll Delete Error:",

            error.message

        );

        return res.status(500).json({

            success: false,

            message: "Error deleting payroll"

        });
    }
});

// ==========================================
// EXPORT ROUTER
// ==========================================

module.exports = router;
