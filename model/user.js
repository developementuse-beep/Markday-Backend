
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({

    // ==========================================
    // MANUAL EMPLOYEE ID
    // ==========================================

    empId: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },

    // ==========================================
    // PERSONAL DETAILS
    // ==========================================

    name: String,

    email: String,

    phone: {
        type: String,
        required: true,
        unique: true
    },

    gender: String,

    dob: String,

    photo: String,

    // ==========================================
    // EMPLOYMENT DETAILS
    // ==========================================

    designation: {
        type: String,
        trim: true
    },

    companyId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Company",
        required: true,
        index: true
    },

    permissions: {
        type: [String],
        default: []
    },

    department: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Department",
        required: true
    },

    hireDate: {
        type: Date,
        required: true
    },

    shift: String,

    // ==========================================
    // EMPLOYEE DOCUMENT DETAILS
    // ==========================================

    aadhaarNumber: {
        type: String,
        trim: true,
        select: false
    },

    panNumber: {
        type: String,
        trim: true,
        select: false
    },

    // ==========================================
    // BANK DETAILS
    // ==========================================

    accountNumber: {
        type: String,
        trim: true,
        select: false
    },

    ifscCode: {
        type: String,
        trim: true,
        select: false
    },

    // ==========================================
    // PASSWORD
    // ==========================================

    password: String,

    // ==========================================
    // PAID LEAVE
    // ==========================================

    paidLeave: {

        total: {
            type: Number,
            default: 14,
            min: 0
        },

        used: {
            type: Number,
            default: 0,
            min: 0
        }

    },

    // ==========================================
    // FIREBASE FCM TOKEN
    // ==========================================

    fcmToken: {
        type: String,
        default: null
    },

    // ==========================================
    // REPORTING MANAGER
    // ==========================================

    reportingManager: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },

    // ==========================================
    // USER ROLE
    // ==========================================

    role: {
        type: String,
        enum: [
            'employee',
            'manager',
            'admin',
            'hr_admin'
        ],
        default: 'employee'
    },

    // ==========================================
    // USER PROFILE
    // ==========================================

    profile: {
        type: mongoose.Schema.ObjectId,
        ref: 'Profile'
    }

});

module.exports = mongoose.model('User', userSchema);
