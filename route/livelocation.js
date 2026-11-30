const express = require("express");
const admin = require("firebase-admin");
const axios = require("axios");
require("dotenv").config();

const router = express.Router();

let db = null;

// 🟢 FIREBASE INITIALIZATION FIX
try {
  if (!admin.apps.length) {
    if (!process.env.SERVICE_ACCOUNT_KEY) {
      console.error("❌ SERVICE_ACCOUNT_KEY is missing in .env or Render variables!");
    } else {
      const serviceAccountRaw = JSON.parse(process.env.SERVICE_ACCOUNT_KEY);
      // Newlines fix kar rahe hain jo Render par gायब ho jati hain
      serviceAccountRaw.private_key = serviceAccountRaw.private_key.replace(/\\n/g, '\n');

      admin.initializeApp({
        credential: admin.credential.cert(serviceAccountRaw)
      });
      console.log("✅ Firebase Admin Initialized");
    }
  }
  
  if (admin.apps.length > 0) {
    db = admin.firestore();
  }
} catch (err) {
  console.error("❌ Firebase Initialization Error:", err.message);
}

const OPENCAGE_KEY = process.env.OPENCAGE_API_KEY;

async function getAddress(latitude, longitude) {
  try {
    if (!OPENCAGE_KEY) return `${latitude},${longitude}`;
    
    const response = await axios.get(
      `https://api.opencagedata.com/geocode/v1/json?q=${latitude},${longitude}&key=${OPENCAGE_KEY}`
    );
    if (response.data && response.data.results && response.data.results.length > 0) {
      return response.data.results[0].formatted;
    } else {
      return `${latitude},${longitude}`; 
    }
  } catch (err) {
    console.error("Geocoding error:", err.message);
    return `${latitude},${longitude}`;
  }
}

// =====================================================
// 1. UPDATE LOCATION API
// =====================================================
router.post("/update", async (req, res) => {
  try {
    if (!db) return res.status(500).json({ error: "Firebase not initialized" });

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

    await docRef.set(
      { latest: locationEntry },
      { merge: true }
    );

    const docSnap = await docRef.get();
    const existingData = docSnap.data() || {}; 
    const history = existingData.history || {};
    const todayHistory = history[dateKey] || [];

    todayHistory.push(locationEntry);

    await docRef.update({
      [`history.${dateKey}`]: todayHistory,
    });

    return res.json({ message: "Location updated successfully", locationEntry });
  } catch (err) {
    console.error("Error updating location:", err);
    return res.status(500).json({ error: "Failed to update location", details: err.message });
  }
});

// =====================================================
// 2. GET ALL EMPLOYEES LOCATION
// =====================================================
router.get("/", async (req, res) => {
  try {
    if (!db) return res.status(500).json({ message: "Firebase not initialized" });

    const snapshot = await db.collection("locations").get();
    const locations = [];
    snapshot.forEach(doc => {
      locations.push({ empId: doc.id, ...doc.data().latest });
    });
    res.json({ locations });
  } catch (err) {
    console.error("Fetch locations error:", err.stack || err);
    res.status(500).json({ message: "Error fetching locations", details: err.message });
  }
});

// =====================================================
// 3. GET SPECIFIC EMPLOYEE LOCATION
// =====================================================
router.get("/:empId", async (req, res) => {
  try {
    if (!db) return res.status(500).json({ message: "Firebase DB is not initialized. Check server logs." });

    const { empId } = req.params;
    const doc = await db.collection("locations").doc(empId).get();

    if (!doc.exists) {
      return res.status(404).json({ message: "No location found for this employee" });
    }

    const data = doc.data();
    res.json({
      empId: doc.id,
      latest: data.latest || null,
      history: data.history || {}
    });
  } catch (err) {
    // 🟢 AB YAHAN ASLI ERROR DIKHEGA
    console.error("Fetch employee location error:", err.stack || err);
    res.status(500).json({ 
      message: "Error fetching employee location", 
      realError: err.message // Isse aapko pata chalega ki Firebase me kya issue hai
    });
  }
});

module.exports = router;
