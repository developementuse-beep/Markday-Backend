const express = require("express");
const admin = require("firebase-admin");
const axios = require("axios");
require("dotenv").config();

const router = express.Router();

let db = null;

// =====================================================
// FIREBASE INITIALIZATION WITH DEEP DEBUGGING
// =====================================================
try {
  if (!admin.apps.length) {
    console.log("⏳ Initializing Firebase Admin...");

    if (!process.env.SERVICE_ACCOUNT_KEY) {
      console.error("🚨 ERROR: SERVICE_ACCOUNT_KEY is missing in Environment Variables!");
    } else {
      // JSON parse karke check kar rahe hain
      const serviceAccountRaw = JSON.parse(process.env.SERVICE_ACCOUNT_KEY);
      
      // Private key me new lines (\n) fix kar rahe hain
      serviceAccountRaw.private_key = serviceAccountRaw.private_key.replace(/\\n/g, '\n');

      admin.initializeApp({
        credential: admin.credential.cert(serviceAccountRaw)
      });
      
      console.log("✅ Firebase Admin Initialized successfully for Project:", serviceAccountRaw.project_id);
    }
  }

  // Agar admin init ho gaya, toh DB assign karo
  if (admin.apps.length > 0) {
    db = admin.firestore();
    console.log("🔥 Firestore Database Connected. Database ID:", db.databaseId || "(default)");
  }
} catch (err) {
  console.error("🚨 FIREBASE INITIALIZATION FAILED:", err.message);
  console.error("Full Error Stack:", err.stack);
}

const OPENCAGE_KEY = process.env.OPENCAGE_API_KEY;
if (!OPENCAGE_KEY) {
  console.warn("⚠️ WARNING: OPENCAGE_API_KEY is missing! Location names will show as coordinates.");
}

// =====================================================
// HELPER: OpenCage API se Address nikalna
// =====================================================
async function getAddress(latitude, longitude) {
  if (!OPENCAGE_KEY) return `${latitude}, ${longitude}`;

  try {
    const response = await axios.get(
      `https://api.opencagedata.com/geocode/v1/json?q=${latitude},${longitude}&key=${OPENCAGE_KEY}`
    );
    if (response.data && response.data.results && response.data.results.length > 0) {
      return response.data.results[0].formatted;
    } else {
      return `${latitude}, ${longitude}`; 
    }
  } catch (err) {
    console.error("⚠️ OpenCage Geocoding API Error:", err.message);
    return `${latitude}, ${longitude}`;
  }
}

// =====================================================
// 1. UPDATE LOCATION API
// URL: POST /api/track-location/update
// =====================================================
router.post("/update", async (req, res) => {
  try {
    if (!db) {
      return res.status(500).json({ error: "Firebase Database is not initialized. Check server logs." });
    }

    const { empId, latitude, longitude } = req.body;

    if (!empId || !latitude || !longitude) {
      return res.status(400).json({ error: "empId, latitude, longitude required" });
    }

    const docRef = db.collection("locations").doc(empId);
    const locationName = await getAddress(latitude, longitude);

    const locationEntry = {
      latitude: Number(latitude),
      longitude: Number(longitude),
      locationName,
      updatedAt: new Date().toISOString(),
    };

    const dateKey = new Date().toISOString().split("T")[0];

    // Latest location update
    await docRef.set({ latest: locationEntry }, { merge: true });

    // History maintain karein
    const docSnap = await docRef.get();
    const existingData = docSnap.data() || {}; 
    const history = existingData.history || {};
    const todayHistory = history[dateKey] || [];

    todayHistory.push(locationEntry);

    await docRef.update({
      [`history.${dateKey}`]: todayHistory,
    });

    console.log(`✅ Location updated for ${empId}: ${locationName}`);
    return res.json({ message: "Location updated successfully", locationEntry });
  } catch (err) {
    console.error("🚨 Error updating location:", err);
    return res.status(500).json({ error: "Failed to update location", details: err.message });
  }
});

// =====================================================
// 2. GET ALL EMPLOYEES LOCATION API
// URL: GET /api/track-location
// =====================================================
router.get("/", async (req, res) => {
  try {
    if (!db) {
      return res.status(500).json({ message: "Firebase Database is not initialized." });
    }

    const snapshot = await db.collection("locations").get();
    const locations = [];
    snapshot.forEach(doc => {
      locations.push({ empId: doc.id, ...doc.data().latest });
    });
    
    console.log(`✅ Fetched ${locations.length} locations from DB.`);
    res.json({ locations });
  } catch (err) {
    console.error("🚨 Fetch locations error:", err);
    res.status(500).json({ message: "Error fetching locations", realError: err.message });
  }
});

// =====================================================
// 3. GET SPECIFIC EMPLOYEE LOCATION API
// URL: GET /api/track-location/:empId
// =====================================================
router.get("/:empId", async (req, res) => {
  try {
    if (!db) {
      return res.status(500).json({ message: "Firebase Database is not initialized. Check server logs." });
    }

    const { empId } = req.params;
    console.log(`🔍 Searching location for Employee ID: ${empId}`);

    const doc = await db.collection("locations").doc(empId).get();

    if (!doc.exists) {
      console.warn(`⚠️ No location found for Employee ID: ${empId}`);
      return res.status(404).json({ message: "No location found for this employee" });
    }

    const data = doc.data();
    console.log(`✅ Location found for Employee ID: ${empId}`);
    
    res.json({
      empId: doc.id,
      latest: data.latest || null,
      history: data.history || {}
    });
  } catch (err) {
    console.error(`🚨 FATAL ERROR fetching location for ${req.params.empId}:`, err);
    res.status(500).json({ 
      message: "Error fetching employee location", 
      realError: err.message,
      errorCode: err.code // Firebase error codes (jaise 5 = NOT_FOUND, 7 = PERMISSION_DENIED)
    });
  }
});

module.exports = router;
