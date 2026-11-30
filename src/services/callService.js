const Call = require("../models/Call");

// ==========================================
// SAVE FINISHED CALL
// ==========================================

const saveCallHistory = async (call, reason) => {
  const endedAt = Date.now();

  let status;

  switch (reason) {
    case "no_answer":
      status = "missed";
      break;

    case "rejected":
      status = "rejected";
      break;

    case "cancelled":
      status = "cancelled";
      break;

    case "disconnected":
    case "receiver_disconnected":
      status = "disconnected";
      break;

    case "connection_timeout":
    case "connection_failed":
      status = "failed";
      break;

    case "ended":
      status = call.connectedAt
        ? "completed"
        : "failed";
      break;

    default:
      status = "failed";
  }

  const duration = call.connectedAt
    ? Math.max(
        0,
        Math.floor(
          (endedAt - call.connectedAt) / 1000
        )
      )
    : 0;

  const record = await Call.findOneAndUpdate(
    {
      callId: call.callId,
    },
    {
      $setOnInsert: {
        callId: call.callId,
        conversation: call.conversationId,
        caller: call.callerId,
        receiver: call.receiverId,
        callType: call.callType,
        status,
        startedAt: new Date(call.createdAt),

        acceptedAt: call.acceptedAt
          ? new Date(call.acceptedAt)
          : null,

        connectedAt: call.connectedAt
          ? new Date(call.connectedAt)
          : null,

        endedAt: new Date(endedAt),
        duration,
        endReason: reason,
      },
    },
    {
      upsert: true,
      returnDocument: "after",
      runValidators: true,
    }
  );

  return record;
};

module.exports = {
  saveCallHistory,
};