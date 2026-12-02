
const express = require('express');
const router = express.Router();
const axios = require('axios');
const Attendance = require('../model/Attendance');
const MonthlySummary = require("../model/recodattendance");
const Holiday = require("../model/holidays");
const User = require("../model/user");

require('dotenv').config();

// IMPORTANT SECURITY:
// Mount routes behind verified authentication and authorization.
// Attendance currently has no companyId.
// Restrict global reads and maintenance routes to authorized operators.
// Verify employee identity before allowing attendance marking.


// ==========================================
// CONVERT TIME INTO 24 HOUR FORMAT
// ==========================================

function convertTo24Hour(timeStr) {

    const match = String(timeStr || '')
        .trim()
        .match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);

    if (!match) return null;

    let hours = Number(match[1]);

    const minutes = Number(match[2]);
    const seconds = Number(match[3] || 0);

    if (
        hours < 1 ||
        hours > 12 ||
        minutes > 59 ||
        seconds > 59
    ) {
        return null;
    }

    hours = hours % 12 +
        (match[4].toUpperCase() === 'PM' ? 12 : 0);

    return [hours, minutes, seconds]
        .map(n => String(n).padStart(2, '0'))
        .join(':');
}


// ==========================================
// GET ADDRESS FROM COORDINATES
// ==========================================

async function getAddressFromCoords(coords) {

    try {

        const [lat, lng] = coords
            .split(',')
            .map(s => s.trim());

        if (!lat || !lng) {
            return coords;
        }

        const response = await axios.get(
            "https://us1.locationiq.com/v1/reverse",
            {
                params: {
                    key: process.env.LOCATIONIQ_API_KEY,
                    lat: lat,
                    lon: lng,
                    format: "json",
                    addressdetails: 1,
                },
            }
        );

        const formatted =
            response.data?.display_name || coords;

        return formatted;

    } catch (error) {

        console.error(
            "LocationIQ Geocoding Error:",
            error.response?.data || error.message
        );

        // LocationIQ fail hone par coordinates return honge.
        // Attendance phir bhi mark ho jayegi.

        return coords;
    }
}


// ==========================================
// UPDATED ATTENDANCE STATUS LOGIC
// ==========================================

function determineStatus(inTime, outTime) {

    const time = convertTo24Hour(inTime);

    // No check-in = Absent

    if (!time) {
        return "absent";
    }

    // Check-in after 12 PM = Half Day

    if (time > "12:00:00") {
        return "halfday";
    }

    // Check-in before or at 12 PM = Present
    // Check-out is not mandatory

    return "present";
}


// ==========================================
// PRESERVE EXISTING LEAVE STATUS
// ==========================================

function effectiveStatus(att) {

    if (att.status === "leave") {
        return "leave";
    }

    return determineStatus(
        att.inTime,
        att.outTime
    );
}


// ==========================================
// DATE FORMAT VALIDATION
// ==========================================

function parseAttendanceDate(value) {

    if (typeof value !== 'string') {
        return null;
    }

    let y, m, d;

    // YYYY-MM-DD format

    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {

        [y, m, d] = value.split('-').map(Number);

    }

    // MM/DD/YYYY format

    else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value)) {

        [m, d, y] = value.split('/').map(Number);

    } else {

        return null;

    }

    const date = new Date(
        Date.UTC(y, m - 1, d)
    );

    if (
        date.getUTCFullYear() !== y ||
        date.getUTCMonth() !== m - 1 ||
        date.getUTCDate() !== d
    ) {
        return null;
    }

    return date;
}


// ==========================================
// CONVERT DATE TO EXISTING DATABASE FORMAT
// ==========================================

function dateKey(date) {

    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`;

}


// ==========================================
// GET CURRENT INDIA DATE
// ==========================================

function todayIST() {

    return new Date().toLocaleDateString(
        'en-US',
        {
            timeZone: 'Asia/Kolkata'
        }
    );

}


// ==========================================
// UPDATE MONTHLY ATTENDANCE SUMMARY
// ==========================================

async function updateMonthlySummary(empId, dateStr) {

    const date = parseAttendanceDate(dateStr);

    if (!date) {
        throw new Error('Invalid attendance date');
    }

    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();

    const formattedMonth =
        `${year}-${String(month + 1).padStart(2, '0')}`;

    const start = new Date(
        Date.UTC(year, month, 1)
    );

    const end = new Date(
        Date.UTC(year, month + 1, 1)
    );

    const today = parseAttendanceDate(todayIST());

    const dates = [];

    // Exclude future dates

    for (
        let d = new Date(start);
        d < end && d <= today;
        d.setUTCDate(d.getUTCDate() + 1)
    ) {

        dates.push(dateKey(d));

    }

    // Fetch existing employee attendance

    const records = await Attendance.find({
        empId,
        date: {
            $in: dates
        }
    }).lean();

    const byDate = new Map();

    // One attendance status per employee per date

    for (const record of records) {

        byDate.set(
            record.date,
            effectiveStatus(record)
        );

    }

    // Fetch holidays

    const holidays = await Holiday.find({

        date: {
            $gte: start,
            $lt: end
        }

    }).lean();

    const holidayDates = new Set(

        holidays.map(
            h => dateKey(new Date(h.date))
        )

    );

    const summary = {

        present: 0,
        halfday: 0,
        leave: 0,
        absent: 0

    };

    for (const key of dates) {

        const d = parseAttendanceDate(key);

        // Exclude Sundays and holidays

        if (
            d.getUTCDay() === 0 ||
            holidayDates.has(key)
        ) {
            continue;
        }

        const status = byDate.get(key);

        if (status) {

            summary[status]++;

        } else if (d < today) {

            // Previous unmarked working days = Absent

            summary.absent++;

        }

    }

    // Recalculate instead of incrementing.
    // Prevent check-in/check-out double counting.

    await MonthlySummary.updateOne(

        {
            empId,
            month: formattedMonth
        },

        {
            $set: summary
        },

        {
            upsert: true
        }

    );

}


// ==========================================
// MARK ATTENDANCE FROM MOBILE APP
// POST /mark
// ==========================================

router.post('/mark', async (req, res) => {

    const {
        empId,
        name,
        type,
        location,
        photo
    } = req.body;

    if (!empId || !name || !type || !location) {

        return res.status(400).json({

            error: 'Missing required fields'

        });

    }

    if (!['in', 'out'].includes(type)) {

        return res.status(400).json({

            error: 'Invalid attendance type'

        });

    }

    const now = new Date();

    const time = now.toLocaleTimeString(
        "en-US",
        {
            timeZone: "Asia/Kolkata"
        }
    );

    const date = now.toLocaleDateString(
        "en-US",
        {
            timeZone: "Asia/Kolkata"
        }
    );

    try {

        const locationName =
            await getAddressFromCoords(location);

        let attendance = await Attendance.findOne({

            empId,
            date

        });

        // ==================================
        // UPDATE EXISTING ATTENDANCE
        // ==================================

        if (attendance) {

            if (
                type === 'in' &&
                attendance.inTime
            ) {

                return res.status(400).json({

                    error: 'In-Time already marked for today'

                });

            }

            if (
                type === 'out' &&
                attendance.outTime
            ) {

                return res.status(400).json({

                    error: 'Out-Time already marked for today'

                });

            }

            // Mark Check-In

            if (type === 'in') {

                attendance.inTime = time;

                attendance.inLocation = locationName;

                if (photo) {

                    attendance.photo = photo;

                }

            }

            // Mark Check-Out

            else if (type === 'out') {

                attendance.outTime = time;

                attendance.outLocation = locationName;

            }

            // Apply updated attendance logic

            attendance.status =
                effectiveStatus(attendance);

            await attendance.save();

            // Update monthly summary

            await updateMonthlySummary(
                empId,
                date
            );

            return res.json({

                message: `Attendance ${type === 'in' ? 'in-time' : 'out-time'} marked successfully`

            });

        }

        // ==================================
        // CREATE NEW ATTENDANCE RECORD
        // ==================================

        else {

            const newAttendance = new Attendance({

                empId,

                name,

                photo: photo || '',

                date,

                inTime:
                    type === 'in' ? time : '',

                outTime:
                    type === 'out' ? time : '',

                inLocation:
                    type === 'in' ? locationName : '',

                outLocation:
                    type === 'out' ? locationName : '',

            });

            // Calculate attendance status

            newAttendance.status = determineStatus(

                newAttendance.inTime,

                newAttendance.outTime

            );

            await newAttendance.save();

            // Update monthly summary

            await updateMonthlySummary(
                empId,
                date
            );

            return res.json({

                message: `Attendance ${type === 'in' ? 'in-time' : 'out-time'} marked successfully`

            });

        }

    } catch (err) {

        console.error(
            'Attendance Save Error:',
            err
        );

        return res.status(500).json({

            error: 'Failed to mark attendance'

        });

    }

});


// ==========================================
// TEST LOCATIONIQ API
// GET /test-location
// ==========================================

router.get('/test-location', async (req, res) => {

    try {

        const response = await axios.get(

            "https://us1.locationiq.com/v1/reverse",

            {

                params: {

                    key: process.env.LOCATIONIQ_API_KEY,

                    lat: 28.6139,

                    lon: 77.2090,

                    format: "json",

                    addressdetails: 1

                }

            }

        );

        return res.json({

            success: true,

            data: response.data

        });

    } catch (error) {

        console.error(

            "LocationIQ Test Error:",

            error.response?.data || error.message

        );

        return res.status(500).json({

            success: false,

            error: error.response?.data || error.message

        });

    }

});


// ==========================================
// FIX OLD ATTENDANCE STATUS
// GET /fix-attendance-status
// RESTRICT TO AUTHORIZED OPERATORS
// ==========================================

router.get("/fix-attendance-status", async (req, res) => {

    try {

        const attendances = await Attendance.find({});

        for (const att of attendances) {

            // Preserve leave and apply new 12 PM logic

            const status = effectiveStatus(att);

            if (att.status !== status) {

                await Attendance.updateOne(

                    {
                        _id: att._id
                    },

                    {
                        $set: {
                            status
                        }
                    }

                );

            }

        }

        return res.json({

            message: "Attendance statuses fixed"

        });

    } catch (error) {

        console.error(
            "Fix status error:",
            error
        );

        return res.status(500).json({

            error: "Failed to fix attendance statuses",

            details: error.message

        });

    }

});


// ==========================================
// REBUILD MONTHLY ATTENDANCE SUMMARY
// GET /rebuild-monthly-summary
// RESTRICT TO AUTHORIZED OPERATORS
// ==========================================

router.get("/rebuild-monthly-summary", async (req, res) => {

    try {

        const all = await Attendance.find({})
            .select('empId date')
            .lean();

        const groups = new Map();

        for (const att of all) {

            const date =
                parseAttendanceDate(att.date);

            if (!date || !att.empId) {
                continue;
            }

            const key = JSON.stringify([

                att.empId,

                date.getUTCFullYear(),

                date.getUTCMonth()

            ]);

            groups.set(key, att);

        }

        for (const att of groups.values()) {

            await updateMonthlySummary(

                att.empId,

                att.date

            );

        }

        return res.json({

            message: "Monthly summaries rebuilt (Sundays & DB holidays excluded)"

        });

    } catch (error) {

        console.error(
            "Rebuild summary error:",
            error
        );

        return res.status(500).json({

            error: "Failed to rebuild monthly summary",

            details: error.message

        });

    }

});


// ==========================================
// GET ATTENDANCE DATA FROM MOBILE APP
// HR ADMIN DASHBOARD
// GET /all
// ==========================================

router.get("/all", async (req, res) => {

    try {

        const {
            date,
            empId
        } = req.query;

        const filter = {};

        // Validate selected date

        const selectedDate = parseAttendanceDate(

            date === undefined
                ? todayIST()
                : date

        );

        if (
            !selectedDate ||
            (
                empId !== undefined &&
                typeof empId !== 'string'
            )
        ) {

            return res.status(400).json({

                success: false,

                error: "Invalid date or employee ID"

            });

        }

        // Match existing MongoDB date format

        filter.date = dateKey(selectedDate);

        // Employee wise attendance

        if (empId) {

            filter.empId = empId;

        }

        // Fetch existing mobile app attendance data

        const records = await Attendance.find(filter)

            .select("empId name date status inTime outTime")

            .sort({
                name: 1
            })

            .lean();

        // Calculate attendance status using updated logic
        // Also handles old records with missing status

        const attendances = records.map(att => ({

            ...att,

            status: effectiveStatus(att)

        }));


        // ==================================
        // DASHBOARD CARDS CALCULATION
        // ==================================

        // Present + Half Day employees

        const present = attendances.filter(

            att =>
                att.status === "present" ||
                att.status === "halfday"

        ).length;


        // Absent employees

        const absent = attendances.filter(

            att => att.status === "absent"

        ).length;


        // On Leave employees

        const leave = attendances.filter(

            att => att.status === "leave"

        ).length;


        // Half Day employees

        const halfday = attendances.filter(

            att => att.status === "halfday"

        ).length;


        // Total attendance records

        const total = attendances.length;


        // Attendance rate
        // Half Day is already included in Present

        const attendanceRate = total > 0

            ? Number(

                ((present / total) * 100)

                    .toFixed(2)

            )

            : 0;


        // ==================================
        // FINAL API RESPONSE
        // ==================================

        return res.status(200).json({

            success: true,

            message: "Attendance fetched successfully",

            date: filter.date,

            summary: {

                total,

                present,

                absent,

                leave,

                halfday,

                attendanceRate

            },

            data: attendances

        });

    } catch (error) {

        console.error(

            "Fetch Attendance Error:",

            error

        );

        return res.status(500).json({

            success: false,

            error: "Failed to fetch attendance"

        });

    }

});


// ==========================================
// EXPORT ROUTER
// ==========================================

module.exports = router;
