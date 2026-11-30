const mongoose = require("mongoose");

const callSchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      unique: true,
    },

    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },

    caller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    callType: {
      type: String,
      enum: ["audio", "video"],
      required: true,
    },

    status: {
      type: String,
      enum: [
        "ringing",
        "accepted",
        "connected",
        "completed",
        "missed",
        "rejected",
        "cancelled",
        "failed",
        "disconnected",
      ],
      default: "ringing",
    },

    startedAt: {
      type: Date,
      default: Date.now,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    connectedAt: {
      type: Date,
      default: null,
    },

    endedAt: {
      type: Date,
      default: null,
    },

    duration: {
      type: Number,
      default: 0,
      min: 0,
    },

    endReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Optimize caller history queries
callSchema.index({
  caller: 1,
  startedAt: -1,
});

// Optimize receiver history queries
callSchema.index({
  receiver: 1,
  startedAt: -1,
});

// Optimize conversation-specific call history
callSchema.index({
  conversation: 1,
  startedAt: -1,
});

module.exports = mongoose.model("Call", callSchema);