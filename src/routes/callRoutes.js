const express = require("express");

const {
    getCallHistory,
    getMissedCalls,
    getConversationCalls,
} = require("../controllers/callController");

const protect = require("../middleware/authMiddleware");

const router = express.Router();

// Protect all call history endpoints
router.use(protect);

// Get all call history
router.get("/", getCallHistory);

// Get missed incoming calls
router.get("/missed", getMissedCalls);

// Get conversation-specific calls
router.get(
    "/conversation/:conversationId",
    getConversationCalls
);

module.exports = router;