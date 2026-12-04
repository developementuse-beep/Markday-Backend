const mongoose = require("mongoose");

const amount = {
    type: Number,
    required: true,
    min: 0
};

const fraction = {
    type: Number,
    required: true,
    min: 0,
    max: 1
};

const PayrollStatutoryConfigSchema =
    new mongoose.Schema(
        {
            // EMPLOYEE DETAILS

            empId: {
                type: String,
                required: true,
                trim: true
            },

            // CONFIGURATION EFFECTIVE MONTH

            month: {
                type: String,
                required: true,
                match: /^\d{4}-(0[1-9]|1[0-2])$/
            },

            // ==========================
            // PF CONFIGURATION
            // ==========================

            pfApplicable: {
                type: Boolean,
                required: true
            },

            pfBaseFraction: fraction,

            pfFood: {
                type: Boolean,
                required: true
            },

            pfStay: {
                type: Boolean,
                required: true
            },

            pfEmployeeRate: {
                type: Number,
                default: 0.12,
                min: 0,
                max: 1
            },

            pfEmployerRate: {
                type: Number,
                default: 0.12,
                min: 0,
                max: 1
            },

            pfWageCeiling: amount,

            // ==========================
            // ESI CONFIGURATION
            // ==========================

            esiApplicable: {
                type: Boolean,
                required: true
            },

            esiEmployeeExempt: {
                type: Boolean,
                required: true
            },

            esiBaseFraction: fraction,

            esiFood: {
                type: Boolean,
                required: true
            },

            esiStay: {
                type: Boolean,
                required: true
            },

            esiEmployeeRate: {
                type: Number,
                default: 0.0075,
                min: 0,
                max: 1
            },

            esiEmployerRate: {
                type: Number,
                default: 0.0325,
                min: 0,
                max: 1
            },

            // ==========================
            // TDS CONFIGURATION
            // ==========================

            taxFinancialYear: {
                type: String,
                match: /^\d{4}-\d{4}$/
            },

            annualTaxLiability: amount,

            priorExternalTds: {
                type: Number,
                default: 0,
                min: 0
            }
        },
        {
            timestamps: true
        }
    );

// EMPLOYEE AND EFFECTIVE MONTH INDEX

PayrollStatutoryConfigSchema.index(
    {
        empId: 1,
        month: 1
    },
    {
        unique: true
    }
);

module.exports = mongoose.model(
    "PayrollStatutoryConfig",
    PayrollStatutoryConfigSchema
);
