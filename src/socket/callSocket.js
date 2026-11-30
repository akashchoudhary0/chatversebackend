const { randomUUID } = require("crypto");
const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const { saveCallHistory } = require("../services/callService");

const createCallSocket = (io) => {
    // Shared call state across all connected sockets
    const activeCalls = new Map();
    const userCalls = new Map();

    const RING_TIMEOUT = 30000;
const CONNECTION_TIMEOUT = 60000;

    const getUserRoom = (userId) => `user:${userId}`;

    const getCall = (callId) => activeCalls.get(callId);

    const isUserBusy = (userId) => userCalls.has(userId);

    // Verify that the socket belongs to an accepted call
    const getSignalingCall = (socket, callId) => {
        const call = activeCalls.get(callId);

        if (!call || call.status !== "accepted") {
            return null;
        }

        const isParticipant =
            call.callerSocketId === socket.id ||
            call.receiverSocketId === socket.id;

        if (!isParticipant) {
            return null;
        }

        return call;
    };

    // Find the other participating socket
    const getPeerSocketId = (call, socketId) => {
        return call.callerSocketId === socketId
            ? call.receiverSocketId
            : call.callerSocketId;
    };

    const publicCall = (call) => ({
    callId: call.callId,
    conversationId: call.conversationId,
    callerId: call.callerId,
    receiverId: call.receiverId,
    callType: call.callType,
    status: call.status,
    createdAt: call.createdAt,
    acceptedAt: call.acceptedAt,
    connectedAt: call.connectedAt,
});

    // ==========================================
    // CLEAN UP CALL
    // ==========================================

    const finishCall = (call, event, reason) => {
    if (!activeCalls.has(call.callId)) return;

    // Clear all call timers
    clearTimeout(call.timer);
    clearTimeout(call.connectionTimer);

    // Remove active call
    activeCalls.delete(call.callId);

    // Release both participants
    for (const userId of [
        call.callerId,
        call.receiverId,
    ]) {
        if (userCalls.get(userId) === call.callId) {
            userCalls.delete(userId);
        }
    }

    call.status = reason;

    // Notify both participants
    io.to([
        getUserRoom(call.callerId),
        getUserRoom(call.receiverId),
    ]).emit(event, {
        ...publicCall(call),
        reason,
    });

    console.log(
        `Call ${call.callId} finished: ${reason}`
    );

    // Save call history without blocking socket cleanup
    saveCallHistory(call, reason)
        .then(() => {
            console.log(
                `Call history saved: ${call.callId}`
            );

            io.to([
                getUserRoom(call.callerId),
                getUserRoom(call.receiverId),
            ]).emit("call:history-updated", {
                callId: call.callId,
            });
        })
        .catch((error) => {
            console.error(
                "Call history save error:",
                error.message
            );
        });
};

    // ==========================================
    // REGISTER SOCKET EVENTS
    // ==========================================

    return (socket) => {
        const userId = String(socket.userId);

        let lastInitiation = 0;
        let initiating = false;

        let signalingWindowStart = Date.now();
        let signalingEventCount = 0;

        const allowSignaling = () => {
            const now = Date.now();

            if (now - signalingWindowStart >= 10000) {
                signalingWindowStart = now;
                signalingEventCount = 0;
            }

            signalingEventCount++;

            return signalingEventCount <= 200;
        };

        const sendError = (message) => {
            socket.emit("call:error", { message });
        };

        // ========================================
        // INITIATE CALL
        // ========================================

        socket.on("call:initiate", async (data) => {
            if (initiating) return;

            if (Date.now() - lastInitiation < 2000) {
                return sendError("Please wait before calling again");
            }

            lastInitiation = Date.now();
            initiating = true;

            try {
                const { conversationId, callType } = data || {};

                if (
                    !mongoose.isObjectIdOrHexString(conversationId)
                ) {
                    return sendError("Invalid conversation");
                }

                if (!["audio", "video"].includes(callType)) {
                    return sendError("Invalid call type");
                }

                const conversation = await Conversation.findById(
                    conversationId
                ).select("participants");

                if (!socket.connected) return;

                if (
                    !conversation ||
                    conversation.participants.length !== 2
                ) {
                    return sendError("Invalid private conversation");
                }

                const participants =
                    conversation.participants.map(String);

                if (!participants.includes(userId)) {
                    return sendError("Unauthorized conversation");
                }

                const receiverId = participants.find(
                    (id) => id !== userId
                );

                if (!receiverId) {
                    return sendError("Invalid receiver");
                }

                // Check whether either participant is busy
                if (
                    isUserBusy(userId) ||
                    isUserBusy(receiverId)
                ) {
                    socket.emit("call:busy", {
                        conversationId,
                        receiverId,
                        message: "One of the users is already in a call",
                    });

                    return;
                }

                // Check actual connected sockets
                const receiverRoom = io.sockets.adapter.rooms.get(
                    getUserRoom(receiverId)
                );

                if (!receiverRoom || receiverRoom.size === 0) {
                    socket.emit("call:unavailable", {
                        receiverId,
                        conversationId,
                        message: "User is currently offline",
                    });

                    return;
                }

                const callId = randomUUID();

                const call = {
    callId,
    conversationId: String(conversationId),

    callerId: userId,
    receiverId,

    callerSocketId: socket.id,
    receiverSocketId: null,

    callType,
    status: "ringing",

    createdAt: Date.now(),
    acceptedAt: null,
    connectedAt: null,

    connectedSockets: new Set(),

    timer: null,
    connectionTimer: null,
};

                activeCalls.set(callId, call);

                userCalls.set(userId, callId);
                userCalls.set(receiverId, callId);

                // Automatically end unanswered calls
                call.timer = setTimeout(() => {
                    if (call.status === "ringing") {
                        finishCall(
                            call,
                            "call:missed",
                            "no_answer"
                        );
                    }
                }, RING_TIMEOUT);

                // Notify caller
                socket.emit("call:outgoing", publicCall(call));

                // Notify receiver on all connected tabs
                io.to(getUserRoom(receiverId)).emit(
                    "call:incoming",
                    publicCall(call)
                );

                console.log(
                    `${callType} call initiated: ${callId}`
                );

            } catch (error) {
                console.error(
                    "Call initiation error:",
                    error.message
                );

                sendError("Failed to initiate call");

            } finally {
                initiating = false;
            }
        });

        // ========================================
        // ACCEPT CALL
        // ========================================

        socket.on("call:accept", (data) => {
            const { callId } = data || {};
            const call = getCall(callId);

            if (!call || call.status !== "ringing") {
                return sendError("Call is no longer available");
            }

            if (call.receiverId !== userId) {
                return sendError("Unauthorized call action");
            }

            clearTimeout(call.timer);

            call.status = "accepted";
            call.receiverSocketId = socket.id;
            call.acceptedAt = Date.now();

            // Wait for both WebRTC clients to connect
call.connectionTimer = setTimeout(() => {
    if (
        activeCalls.has(call.callId) &&
        !call.connectedAt
    ) {
        finishCall(
            call,
            "call:ended",
            "connection_timeout"
        );
    }
}, CONNECTION_TIMEOUT);

            // Notify only the participating sockets
            io.to([
                call.callerSocketId,
                call.receiverSocketId,
            ]).emit("call:accepted", publicCall(call));

            // Dismiss incoming call on other receiver tabs
            socket.to(getUserRoom(userId)).emit(
                "call:dismissed",
                {
                    callId,
                    reason: "accepted_on_another_device",
                }
            );

            console.log(`Call accepted: ${callId}`);
        });

        // ========================================
        // REJECT CALL
        // ========================================

        socket.on("call:reject", (data) => {
            const { callId } = data || {};
            const call = getCall(callId);

            if (
                !call ||
                call.status !== "ringing" ||
                call.receiverId !== userId
            ) {
                return;
            }

            finishCall(
                call,
                "call:rejected",
                "rejected"
            );
        });

        // ========================================
        // CANCEL OUTGOING CALL
        // ========================================

        socket.on("call:cancel", (data) => {
    const { callId } = data || {};

    const call = getCall(callId);

    if (
        !call ||
        call.callerSocketId !== socket.id
    ) {
        return;
    }

    if (call.status === "ringing") {
        return finishCall(
            call,
            "call:cancelled",
            "cancelled"
        );
    }

    if (call.status === "accepted") {
        return finishCall(
            call,
            "call:ended",
            call.connectedAt
                ? "ended"
                : "cancelled"
        );
    }
});

        // ========================================
        // END ACCEPTED CALL
        // ========================================

        socket.on("call:end", (data) => {
            const { callId } = data || {};
            const call = getCall(callId);

            if (!call || call.status !== "accepted") {
                return;
            }

            const isParticipant =
                call.callerSocketId === socket.id ||
                call.receiverSocketId === socket.id;

            if (!isParticipant) return;

            finishCall(
                call,
                "call:ended",
                "ended"
            );
        });


        // ========================================
        // WEBRTC SDP OFFER
        // ========================================

        socket.on("call:offer", (data) => {
            if (!allowSignaling()) return;

            const { callId, offer } = data || {};

            const call = getSignalingCall(socket, callId);

            if (!call) {
                return sendError("Invalid or unauthorized call");
            }

            // Only the caller creates the initial offer
            if (call.callerSocketId !== socket.id) {
                return sendError("Unauthorized offer");
            }

            if (
                !offer ||
                offer.type !== "offer" ||
                typeof offer.sdp !== "string" ||
                !offer.sdp ||
                offer.sdp.length > 100000
            ) {
                return sendError("Invalid WebRTC offer");
            }

            const peerSocketId = getPeerSocketId(
                call,
                socket.id
            );

            io.to(peerSocketId).emit("call:offer", {
                callId,
                offer: {
                    type: offer.type,
                    sdp: offer.sdp,
                },
                from: userId,
            });

            console.log(`WebRTC offer forwarded: ${callId}`);
        });


        // ========================================
        // WEBRTC SDP ANSWER
        // ========================================

        socket.on("call:answer", (data) => {
            if (!allowSignaling()) return;

            const { callId, answer } = data || {};

            const call = getSignalingCall(socket, callId);

            if (!call) {
                return sendError("Invalid or unauthorized call");
            }

            // Only the receiver creates the initial answer
            if (call.receiverSocketId !== socket.id) {
                return sendError("Unauthorized answer");
            }

            if (
                !answer ||
                answer.type !== "answer" ||
                typeof answer.sdp !== "string" ||
                !answer.sdp ||
                answer.sdp.length > 100000
            ) {
                return sendError("Invalid WebRTC answer");
            }

            const peerSocketId = getPeerSocketId(
                call,
                socket.id
            );

            io.to(peerSocketId).emit("call:answer", {
                callId,
                answer: {
                    type: answer.type,
                    sdp: answer.sdp,
                },
                from: userId,
            });

            console.log(`WebRTC answer forwarded: ${callId}`);
        });


        // ========================================
        // WEBRTC ICE CANDIDATE
        // ========================================

        socket.on("call:ice-candidate", (data) => {
            if (!allowSignaling()) return;

            const { callId, candidate } = data || {};

            const call = getSignalingCall(socket, callId);

            if (!call) return;

            if (
                !candidate ||
                typeof candidate.candidate !== "string" ||
                candidate.candidate.length > 4096
            ) {
                return;
            }

            if (
                candidate.sdpMid != null &&
                (
                    typeof candidate.sdpMid !== "string" ||
                    candidate.sdpMid.length > 256
                )
            ) {
                return;
            }

            if (
                candidate.sdpMLineIndex != null &&
                (
                    !Number.isInteger(candidate.sdpMLineIndex) ||
                    candidate.sdpMLineIndex < 0 ||
                    candidate.sdpMLineIndex > 65535
                )
            ) {
                return;
            }

            if (
                candidate.usernameFragment != null &&
                (
                    typeof candidate.usernameFragment !== "string" ||
                    candidate.usernameFragment.length > 256
                )
            ) {
                return;
            }

            const peerSocketId = getPeerSocketId(
                call,
                socket.id
            );

            io.to(peerSocketId).emit("call:ice-candidate", {
                callId,
                candidate: {
                    candidate: candidate.candidate,
                    sdpMid: candidate.sdpMid ?? null,
                    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
                    usernameFragment:
                        candidate.usernameFragment ?? null,
                },
                from: userId,
            });
        });



        // ========================================
// WEBRTC CONNECTION ESTABLISHED
// ========================================

socket.on("call:connected", (data) => {
    const { callId } = data || {};

    const call = getSignalingCall(
        socket,
        callId
    );

    if (!call) return;

    if (call.connectedAt) return;

    // Record connected participant
    call.connectedSockets.add(socket.id);

    // Wait until both participants are connected
    if (call.connectedSockets.size === 2) {
        call.connectedAt = Date.now();

        clearTimeout(call.connectionTimer);

        io.to([
            call.callerSocketId,
            call.receiverSocketId,
        ]).emit(
            "call:connected",
            publicCall(call)
        );

        console.log(
            `WebRTC call connected: ${callId}`
        );
    }
});

        // ========================================
        // DISCONNECT CLEANUP
        // ========================================

        socket.on("disconnect", () => {
            const callId = userCalls.get(userId);

            if (!callId) return;

            const call = getCall(callId);

            if (!call) return;

            const isCallSocket =
                call.callerSocketId === socket.id ||
                call.receiverSocketId === socket.id;

            if (isCallSocket) {
                return finishCall(
                    call,
                    "call:ended",
                    "disconnected"
                );
            }

            // Receiver disconnected before accepting
            if (
                call.status === "ringing" &&
                call.receiverId === userId
            ) {
                const remainingSockets =
                    io.sockets.adapter.rooms.get(
                        getUserRoom(userId)
                    );

                if (
                    !remainingSockets ||
                    remainingSockets.size === 0
                ) {
                    finishCall(
                        call,
                        "call:ended",
                        "receiver_disconnected"
                    );
                }
            }
        });
    };
};

module.exports = createCallSocket;