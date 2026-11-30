const express = require("express");
const admin = require("firebase-admin");
const axios = require("axios");
require("dotenv").config();

const router = express.Router();

// Firebase Initialization
if (!admin.apps.length) {
  try {
    const serviceAccountRaw = JSON.parse(process.env.SERVICE_ACCOUNT_KEY);
    serviceAccountRaw.private_key = serviceAccountRaw.private_key.replace(/\\n/g, '\n');

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccountRaw)
    });
  } catch (err) {
    console.error("Firebase Admin Initialization Error:", err.message);
  }
}

const db = admin.firestore();
const OPENCAGE_KEY = process.env.OPENCAGE_API_KEY;

// OpenCage API se Address nikalne ka function
async function getAddress(latitude, longitude) {
  try {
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
// URL: POST /api/track-location/update
// =====================================================
router.post("/update", async (req, res) => {
  try {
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

    // Latest location update karein
    await docRef.set(
      {
        latest: locationEntry,
      },
      { merge: true }
    );

    // History maintain karein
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
    return res.status(500).json({ error: "Failed to update location" });
  }
});

// =====================================================
// 2. GET ALL EMPLOYEES LOCATION API
// URL: GET /api/track-location
// =====================================================
router.get("/", async (req, res) => {
  try {
    const snapshot = await db.collection("locations").get();
    const locations = [];
    snapshot.forEach(doc => {
      locations.push({ empId: doc.id, ...doc.data().latest });
    });
    res.json({ locations });
  } catch (err) {
    console.error("Fetch locations error:", err.stack || err);
    res.status(500).json({ message: "Error fetching locations" });
  }
});

// =====================================================
// 3. GET SPECIFIC EMPLOYEE LOCATION API
// URL: GET /api/track-location/:empId
// =====================================================
router.get("/:empId", async (req, res) => {
  try {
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
    console.error("Fetch employee location error:", err.stack || err);
    res.status(500).json({ message: "Error fetching employee location" });
  }
});

module.exports = router;
