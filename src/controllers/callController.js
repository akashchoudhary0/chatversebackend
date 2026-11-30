const mongoose = require("mongoose");
const Call = require("../models/Call");

// ==========================================
// COMMON PAGINATION AND RESPONSE
// ==========================================

const fetchCallHistory = async (req, res, filter) => {
    const page = Math.min(
        10000,
        Math.max(1, parseInt(req.query.page, 10) || 1)
    );

    const limit = Math.min(
        100,
        Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const skip = (page - 1) * limit;

    const [calls, total] = await Promise.all([
        Call.find(filter)
            .populate(
                "caller",
                "name profilePicture"
            )
            .populate(
                "receiver",
                "name profilePicture"
            )
            .sort({
                startedAt: -1,
                _id: -1,
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Call.countDocuments(filter),
    ]);

    const formattedCalls = calls.map((call) => ({
        ...call,

        direction:
            String(call.caller?._id) ===
            String(req.userId)
                ? "outgoing"
                : "incoming",
    }));

    return res.status(200).json({
        success: true,
        count: formattedCalls.length,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        calls: formattedCalls,
    });
};

// ==========================================
// GET ALL CALL HISTORY
// ==========================================

const getCallHistory = async (req, res) => {
    try {
        const userId = req.userId;

        return await fetchCallHistory(req, res, {
            $or: [
                { caller: userId },
                { receiver: userId },
            ],
        });

    } catch (error) {
        console.error(
            "Get call history error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message: "Failed to fetch call history",
        });
    }
};

// ==========================================
// GET MISSED INCOMING CALLS
// ==========================================

const getMissedCalls = async (req, res) => {
    try {
        return await fetchCallHistory(req, res, {
            receiver: req.userId,
            status: "missed",
        });

    } catch (error) {
        console.error(
            "Get missed calls error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message: "Failed to fetch missed calls",
        });
    }
};

// ==========================================
// GET CONVERSATION CALL HISTORY
// ==========================================

const getConversationCalls = async (req, res) => {
    try {
        const { conversationId } = req.params;

        if (
            !mongoose.isObjectIdOrHexString(
                conversationId
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid conversation ID",
            });
        }

        return await fetchCallHistory(req, res, {
            conversation: conversationId,

            $or: [
                { caller: req.userId },
                { receiver: req.userId },
            ],
        });

    } catch (error) {
        console.error(
            "Get conversation calls error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message: "Failed to fetch conversation calls",
        });
    }
};

module.exports = {
    getCallHistory,
    getMissedCalls,
    getConversationCalls,
};