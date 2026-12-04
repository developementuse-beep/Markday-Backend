
const express = require("express");
const router = express.Router();

const User = require("../model/user");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const Department = require("../model/Department");

const { protect } = require("../middleware/auth");

const checkEmployeeLimit = require(
  "../middleware/checkLimit"
);

const {
  loginLimiter,
  registerLimiter,
} = require("../middleware/rateLimiter");


// =====================================================
// ADMIN AUTHORIZATION
// =====================================================

function requireAdmin(req, res, next) {

  if (
    !req.user ||
    !["admin", "hr_admin"].includes(req.user.role) ||
    !req.user.companyId
  ) {

    return res.status(403).json({
      success: false,
      error: "Admin access required",
    });

  }

  next();

}


// =====================================================
// REMOVE PASSWORD FROM RESPONSE
// =====================================================

function safeUserResponse(user) {

  const data = user.toObject();

  delete data.password;

  return data;

}


// =====================================================
// ADMIN CREATE USER
// =====================================================

router.post(
  "/admin/create-user",

  registerLimiter,

  protect,

  requireAdmin,

  checkEmployeeLimit,

  async (req, res) => {

    try {

      const {
        empId,
        name,
        email,
        password,
        phone,
        hireDate,
        role,
        departmentId,
      } = req.body;


      // REQUIRED FIELD VALIDATION

      if (
        typeof empId !== "string" ||
        !empId.trim() ||
        !name ||
        !email ||
        !password ||
        !phone ||
        !hireDate ||
        !role ||
        !departmentId
      ) {

        return res.status(400).json({

          success: false,

          error: "All fields required",

        });

      }


      // MANUAL EMPLOYEE ID

      const employeeId = empId.trim();


      // VALIDATE ROLE

      const allowedRoles = [
        "employee",
        "manager",
        "hr_admin",
        "admin",
      ];

      if (!allowedRoles.includes(role)) {

        return res.status(400).json({

          error: "Invalid role",

        });

      }


      // HR ADMIN CANNOT CREATE HIGHER PRIVILEGED USERS

      if (
        req.user.role === "hr_admin" &&
        ["admin", "hr_admin"].includes(role)
      ) {

        return res.status(403).json({

          error: "You cannot assign this role",

        });

      }


      // VALIDATE DEPARTMENT

      const department = await Department.findOne({

        _id: departmentId,

        companyId: req.user.companyId,

        isActive: true,

      });

      if (!department) {

        return res.status(404).json({

          error: "Department not found",

        });

      }


      // CHECK DUPLICATE EMPLOYEE ID
      // Global check because login uses empId only

      const existingEmployeeId = await User.findOne({

        empId: employeeId,

      });

      if (existingEmployeeId) {

        return res.status(409).json({

          success: false,

          error: "Employee ID already exists",

        });

      }


      // CHECK EXISTING USER

      const existingUser = await User.findOne({

        $or: [

          {
            email: email.trim().toLowerCase(),
            companyId: req.user.companyId,
          },

          {
            phone: phone.trim(),
          },

        ],

      });

      if (existingUser) {

        return res.status(409).json({

          error: "User already exists",

        });

      }


      // HASH PASSWORD

      const hashedPassword = await bcrypt.hash(
        password,
        10
      );


      // CREATE NEW USER

      const newUser = new User({

        companyId: req.user.companyId,

        empId: employeeId,

        name: name.trim(),

        email: email.trim().toLowerCase(),

        phone: phone.trim(),

        hireDate: new Date(hireDate),

        password: hashedPassword,

        role,

        department: departmentId,

      });

      await newUser.save();


      // SUCCESS RESPONSE

      return res.status(201).json({

        success: true,

        message: `${role} created successfully`,

        empId: newUser.empId,

        user: safeUserResponse(newUser),

      });

    } catch (err) {

      console.error("Create User Error:", err);

      if (err.code === 11000) {

        return res.status(409).json({

          success: false,

          error: "Employee ID or user already exists",

        });

      }

      return res.status(500).json({

        success: false,

        error: "Error creating user",

      });

    }

  }
);


// =====================================================
// REGISTER EMPLOYEE FROM ADMIN REGISTRATION FORM
// =====================================================

router.post(

  "/register-form",

  registerLimiter,

  protect,

  requireAdmin,

  checkEmployeeLimit,

  async (req, res) => {

    try {


      // FRONTEND REGISTRATION FORM FIELDS ONLY

      const {

        empId,

        name,

        designation,

        phone,

        email,

        gender,

        hireDate,

        aadhaarNumber,

        panNumber,

        accountNumber,

        ifscCode,

        password,

        photo,

      } = req.body;


      // VALIDATE REQUIRED FIELDS

      const requiredFields = {

        empId,

        name,

        designation,

        phone,

        email,

        gender,

        hireDate,

        aadhaarNumber,

        panNumber,

        accountNumber,

        ifscCode,

        password,

        photo,

      };

      const missingFields = Object.entries(
        requiredFields
      )
        .filter(
          ([key, value]) =>
            typeof value !== "string" ||
            !value.trim()
        )
        .map(([key]) => key);

      if (missingFields.length > 0) {

        return res.status(400).json({

          success: false,

          error: "Please fill all required fields",

          missingFields,

        });

      }


      // MANUALLY ASSIGNED EMPLOYEE ID

      const employeeId = empId.trim();


      // GET COMPANY FROM LOGGED-IN ADMIN

      const companyId = req.user.companyId;


      // VALIDATE JOINING DATE

      const joiningDate = new Date(hireDate);

      if (Number.isNaN(joiningDate.getTime())) {

        return res.status(400).json({

          success: false,

          error: "Invalid joining date",

        });

      }


      // CHECK DUPLICATE EMPLOYEE ID

      const existingEmployeeId = await User.findOne({

        empId: employeeId,

      });

      if (existingEmployeeId) {

        return res.status(409).json({

          success: false,

          error: "Employee ID already exists",

        });

      }


      // CHECK DUPLICATE EMAIL OR PHONE

      const existingUser = await User.findOne({

        $or: [

          {

            email: email.trim().toLowerCase(),

            companyId,

          },

          {

            phone: phone.trim(),

          },

        ],

      });

      if (existingUser) {

        return res.status(409).json({

          success: false,

          error: "User already exists",

        });

      }


      // FIND DEPARTMENT
      // Department is required in existing User schema.
      // Since frontend has no department field,
      // automatically use it only if exactly one exists.

      const departments = await Department.find({

        companyId,

        isActive: true,

      })
        .select("_id")
        .limit(2);

      if (departments.length !== 1) {

        return res.status(400).json({

          success: false,

          error:
            "A single active department is required. Please configure a default department for registration.",

        });

      }

      const department = departments[0];


      // HASH PASSWORD

      const hashedPassword = await bcrypt.hash(

        password,

        10

      );


      // CREATE EMPLOYEE

      const newUser = new User({

        empId: employeeId,

        name: name.trim(),

        designation: designation.trim(),

        phone: phone.trim(),

        email: email.trim().toLowerCase(),

        gender: gender.trim(),

        hireDate: joiningDate,

        aadhaarNumber: aadhaarNumber.trim(),

        panNumber: panNumber.trim(),

        accountNumber: accountNumber.trim(),

        ifscCode: ifscCode.trim(),

        password: hashedPassword,

        photo,

        companyId,

        department: department._id,

        role: "employee",

      });


      // SAVE EMPLOYEE

      await newUser.save();


      // SUCCESS RESPONSE

      return res.status(201).json({

        success: true,

        message: "Registered successfully",

        empId: newUser.empId,

        user: {

          id: newUser._id,

          empId: newUser.empId,

          name: newUser.name,

          email: newUser.email,

          role: newUser.role,

          companyId: newUser.companyId,

        },

      });

    } catch (err) {

      console.error("Register error:", err);

      if (err.code === 11000) {

        return res.status(409).json({

          success: false,

          error: "Employee ID or user already exists",

        });

      }

      return res.status(500).json({

        success: false,

        error: "Server error during registration",

      });

    }

  }

);


// =====================================================
// LOGIN (JWT READY)
// =====================================================
/* =====================================================
   LOGIN - OPTIMIZED
===================================================== */

router.post("/login", loginLimiter, async (req, res) => {

  const { performance } = require("node:perf_hooks");

  const startTime = performance.now();

  const timings = {
    database: 0,
    bcrypt: 0,
    jwt: 0,
    total: 0
  };

  try {

    const { empId, password } = req.body || {};

    if (
      typeof empId !== "string" ||
      !empId.trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        error: "Please provide employee ID and password"
      });
    }

    // OPTIMIZED DATABASE QUERY

    const dbStart = performance.now();

    const user = await User.findOne({
      empId: empId.trim()
    })
      .select("_id empId name role companyId fcmToken password")
      .lean();

    timings.database = Math.round(
      performance.now() - dbStart
    );

    if (!user) {
      return res.status(401).json({
        success: false,
        error: "Invalid employee ID or password"
      });
    }

    // PASSWORD VERIFICATION

    const bcryptStart = performance.now();

    const isMatch = await bcrypt.compare(
      password,
      user.password
    );

    timings.bcrypt = Math.round(
      performance.now() - bcryptStart
    );

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: "Invalid employee ID or password"
      });
    }

    // JWT TOKEN GENERATION

    const jwtStart = performance.now();

    const accessToken = jwt.sign(
      { id: user._id },
      process.env.JWT_SECRET,
      { expiresIn: "15m" }
    );

    const refreshToken = jwt.sign(
      { id: user._id },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: "7d" }
    );

    timings.jwt = Math.round(
      performance.now() - jwtStart
    );

    return res.status(200).json({
      success: true,
      message: "Login successful",

      accessToken,
      refreshToken,

      user: {
        id: user._id,
        name: user.name,
        empId: user.empId,
        role: user.role,
        companyId: user.companyId,
        fcmToken: user.fcmToken
      }
    });

  } catch (err) {

    console.error("Login Error:", err.name);

    return res.status(500).json({
      success: false,
      error: "Unable to login. Please try again later."
    });

  } finally {

    timings.total = Math.round(
      performance.now() - startTime
    );

    console.log("LOGIN PERFORMANCE:", {
      database: `${timings.database} ms`,
      bcrypt: `${timings.bcrypt} ms`,
      jwt: `${timings.jwt} ms`,
      total: `${timings.total} ms`,
      statusCode: res.statusCode
    });

  }

});


// =====================================================
// SAVE FCM TOKEN
// =====================================================

router.post(

  "/save-fcm-token",

  protect,

  async (req, res) => {

    try {

      const { fcmToken } = req.body;


      if (!fcmToken) {

        return res.status(400).json({

          success: false,

          error: "FCM token is required",

        });

      }


      const user = await User.findByIdAndUpdate(

        req.user.id,

        {

          fcmToken,

        },

        {

          new: true,

        }

      );


      if (!user) {

        return res.status(404).json({

          success: false,

          error: "User not found",

        });

      }


      return res.json({

        success: true,

        message: "FCM token saved successfully",

      });

    } catch (err) {

      console.error("Save FCM Token Error:", err);

      return res.status(500).json({

        success: false,

        error: err.message,

      });

    }

  }

);


// =====================================================
// REFRESH ACCESS TOKEN
// =====================================================

router.post(

  "/refresh",

  async (req, res) => {

    try {

      const { refreshToken } = req.body;


      if (!refreshToken) {

        return res.status(401).json({

          success: false,

          message: "Refresh token missing",

        });

      }


      const decoded = jwt.verify(

        refreshToken,

        process.env.JWT_REFRESH_SECRET

      );


      const user = await User.findById(

        decoded.id

      ).select("-password");


      if (!user) {

        return res.status(401).json({

          success: false,

          message: "User not found",

        });

      }


      const accessToken = jwt.sign(

        {

          id: user._id,

        },

        process.env.JWT_SECRET,

        {

          expiresIn: "15m",

        }

      );


      return res.json({

        success: true,

        accessToken,

      });

    } catch (err) {

      return res.status(401).json({

        success: false,

        message: "Invalid or expired refresh token",

      });

    }

  }

);


// =====================================================
// EXPORT ROUTER
// =====================================================

module.exports = router;
