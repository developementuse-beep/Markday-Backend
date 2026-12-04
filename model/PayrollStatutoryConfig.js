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
            empId: {
                type: String,
                required: true,
                trim: true
            },

            month: {
                type: String,
                required: true,
                match: /^\d{4}-(0[1-9]|1[0-2])$/
            },

            // PF ELIGIBILITY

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

            pfEmployeeRate: fraction,

            pfEmployerRate: fraction,

            // 0 = approved uncapped contribution

            pfWageCeiling: amount,

            // ESI ELIGIBILITY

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

            esiEmployeeRate: fraction,

            esiEmployerRate: fraction,

            // APPROVED ANNUAL TAX LIABILITY

            annualTaxLiability: amount,

            // TDS DEDUCTED OUTSIDE THIS SYSTEM

            priorExternalTds: amount
        },
        {
            timestamps: true
        }
    );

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