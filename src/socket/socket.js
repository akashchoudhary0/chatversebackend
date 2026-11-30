
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const User = require("../models/User");
const Message = require("../models/Message");
const Conversation = require("../models/Conversation");
const createCallSocket = require("./callSocket");

const initializeSocket = (server) => {

  const allowedOrigins = [
    "http://localhost:3000",
    process.env.FRONTEND_URL,
  ].filter(Boolean);

  const io = new Server(server, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
    },

    allowRequest: (req, callback) => {
      const origin = req.headers.origin;

      const isAllowed =
        !origin || allowedOrigins.includes(origin);

      callback(null, isAllowed);
    },
  });

  const registerCallSocket = createCallSocket(io);

  // ============================================
  // HELPER: PERSONAL USER ROOM
  // ============================================

  const getUserRoom = (userId) => {
    return `user:${userId}`;
  };

  // ============================================
  // HELPER: NOTIFY CONVERSATION PARTICIPANTS
  // ============================================

  const notifyConversationUpdate = (conversation) => {
    conversation.participants.forEach((participant) => {
      const participantId =
        participant._id || participant;

      io.to(getUserRoom(participantId)).emit(
        "conversation:updated",
        {
          conversationId: String(conversation._id),
        }
      );
    });
  };

  // ============================================
  // HELPER: VERIFY CONVERSATION PARTICIPANT
  // ============================================

  const isConversationParticipant = (
    conversation,
    userId
  ) => {
    return conversation.participants.some(
      (participant) =>
        String(participant._id || participant) ===
        String(userId)
    );
  };

  // ============================================
  // SOCKET AUTHENTICATION
  // ============================================

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth.token;

      if (!token) {
        return next(
          new Error("Authentication required")
        );
      }

      const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET,
        {
          algorithms: ["HS256"],
        }
      );

      if (
        !decoded.userId ||
        !mongoose.isObjectIdOrHexString(decoded.userId)
      ) {
        return next(new Error("Invalid user"));
      }

      socket.userId = String(decoded.userId);

      next();

    } catch (error) {
      console.error(
        "Socket authentication failed:",
        error.message
      );

      next(
        new Error("Invalid or expired token")
      );
    }
  });

  // ============================================
  // SOCKET CONNECTION
  // ============================================

  io.on("connection", (socket) => {

    console.log(
      `🟢 User connected: ${socket.userId} | Socket: ${socket.id}`
    );

    // ==========================================
    // JOIN PERSONAL USER ROOM
    // ==========================================

    const userRoom = getUserRoom(socket.userId);
    socket.join(userRoom);

    registerCallSocket(socket);

    console.log(
      `👤 Joined personal room: ${userRoom}`
    );

    // ==========================================
    // MARK USER ONLINE
    // ==========================================

    const markUserOnline = async () => {
      try {
        await User.findByIdAndUpdate(
          socket.userId,
          {
            isOnline: true,
            lastSeen: null,
          }
        );

        socket.broadcast.emit("user:online", {
          userId: socket.userId,
        });

      } catch (error) {
        console.error(
          "Online status update error:",
          error.message
        );
      }
    };

    // ==========================================
    // JOIN CONVERSATION
    // ==========================================

    socket.on(
      "join:conversation",
      async (conversationId) => {
        try {
          if (!conversationId) return;

          const conversation =
            await Conversation.findById(
              conversationId
            );

          if (
            !conversation ||
            !isConversationParticipant(
              conversation,
              socket.userId
            )
          ) {
            socket.emit("message:error", {
              message: "Unauthorized conversation access",
            });

            return;
          }

          socket.join(String(conversationId));

          console.log(
            `User ${socket.userId} joined conversation ${conversationId}`
          );

        } catch (error) {
          console.error(
            "Join conversation error:",
            error.message
          );
        }
      }
    );

    // ==========================================
    // LEAVE CONVERSATION
    // ==========================================

    socket.on(
      "leave:conversation",
      (conversationId) => {
        if (!conversationId) return;

        socket.leave(String(conversationId));

        console.log(
          `User ${socket.userId} left conversation ${conversationId}`
        );
      }
    );

    // ==========================================
    // TYPING START
    // ==========================================

    socket.on(
      "typing:start",
      ({ conversationId } = {}) => {

        if (
          !conversationId ||
          !socket.rooms.has(String(conversationId))
        ) {
          return;
        }

        socket
          .to(String(conversationId))
          .emit("typing:start", {
            conversationId,
            userId: socket.userId,
          });
      }
    );

    // ==========================================
    // TYPING STOP
    // ==========================================

    socket.on(
      "typing:stop",
      ({ conversationId } = {}) => {

        if (
          !conversationId ||
          !socket.rooms.has(String(conversationId))
        ) {
          return;
        }

        socket
          .to(String(conversationId))
          .emit("typing:stop", {
            conversationId,
            userId: socket.userId,
          });
      }
    );

    // ==========================================
    // SEND MESSAGE
    // ==========================================

    socket.on(
      "send:message",
      async (data = {}) => {
        try {

          const {
            conversationId,
            text,
          } = data;

          if (
            !conversationId ||
            typeof text !== "string" ||
            !text.trim()
          ) {
            return;
          }

          // Find conversation
          const conversation =
            await Conversation.findById(
              conversationId
            );

          if (!conversation) {
            socket.emit("message:error", {
              message: "Conversation not found",
            });

            return;
          }

          // Verify participant
          if (
            !isConversationParticipant(
              conversation,
              socket.userId
            )
          ) {
            socket.emit("message:error", {
              message:
                "You are not a participant in this conversation",
            });

            return;
          }

          // Create message
          const message = await Message.create({
            conversation: conversationId,
            sender: socket.userId,
            text: text.trim(),
            messageType: "text",
          });

          // Update conversation
          conversation.lastMessage = message._id;

          await conversation.save();

          // Populate sender information
          const populatedMessage =
            await message.populate(
              "sender",
              "name email profilePicture"
            );

          // Send message to both participants
          // through their personal rooms
          const participantRooms =
            conversation.participants.map(
              (participant) =>
                getUserRoom(
                  participant._id || participant
                )
            );

          io.to(participantRooms).emit(
            "receive:message",
            populatedMessage
          );

          // Notify both participants to refresh sidebar
          notifyConversationUpdate(conversation);

          console.log(
            `📤 Message sent by ${socket.userId} in ${conversationId}`
          );

          console.log(
            `🔄 Conversation updated: ${conversationId}`
          );

        } catch (error) {
          console.error(
            "Socket message error:",
            error.message
          );

          socket.emit("message:error", {
            message: "Failed to send message",
          });
        }
      }
    );

    // ==========================================
    // MESSAGE READ RECEIPTS
    // ==========================================

    socket.on(
      "message:seen",
      async ({ conversationId } = {}) => {
        try {

          if (!conversationId) return;

          const conversation =
            await Conversation.findById(
              conversationId
            );

          if (!conversation) return;

          if (
            !isConversationParticipant(
              conversation,
              socket.userId
            )
          ) {
            return;
          }

          // Mark incoming messages as seen
          const result = await Message.updateMany(
            {
              conversation: conversationId,
              sender: {
                $ne: socket.userId,
              },
              seen: false,
            },
            {
              $set: {
                seen: true,
              },
            }
          );

          console.log(
            "Read receipt database result:",
            {
              matchedCount: result.matchedCount,
              modifiedCount: result.modifiedCount,
            }
          );

          // Send read receipts to both participants
          const participantRooms =
            conversation.participants.map(
              (participant) =>
                getUserRoom(
                  participant._id || participant
                )
            );

          io.to(participantRooms).emit(
            "messages:seen",
            {
              conversationId,
              userId: socket.userId,
            }
          );

          // Refresh sidebar if unread messages changed
          if (result.modifiedCount > 0) {
            notifyConversationUpdate(conversation);

            console.log(
              `✅ Unread messages cleared: ${conversationId}`
            );
          }

        } catch (error) {
          console.error(
            "Message seen error:",
            error.message
          );
        }
      }
    );

    // ==========================================
    // DISCONNECT
    // ==========================================

    socket.on("disconnect", async () => {
      try {

        console.log(
          `🔴 User disconnected: ${socket.userId}`
        );

        // Check if user has other active sockets
        const activeSockets = await io
          .in(userRoom)
          .fetchSockets();

        if (activeSockets.length > 0) {

          console.log(
            `User ${socket.userId} is still connected on another tab`
          );

          return;
        }

        const lastSeen = new Date();

        await User.findByIdAndUpdate(
          socket.userId,
          {
            isOnline: false,
            lastSeen,
          }
        );

        socket.broadcast.emit("user:offline", {
          userId: socket.userId,
          lastSeen,
        });

      } catch (error) {
        console.error(
          "Offline status update error:",
          error.message
        );
      }
    });

    // Update presence after registering socket listeners
    markUserOnline();

  });

  return io;
};

module.exports = initializeSocket;
