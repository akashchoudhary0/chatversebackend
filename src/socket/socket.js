const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const User = require("../models/User");
const Message = require("../models/Message");
const Conversation = require("../models/Conversation");

const initializeSocket = (server) => {
  const io = new Server(server, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });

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
        process.env.JWT_SECRET
      );

      socket.userId = decoded.userId;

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
  // CONNECTION
  // ============================================

  io.on("connection", async (socket) => {
    console.log(
      `🟢 User connected: ${socket.userId} | Socket: ${socket.id}`
    );

    // ==========================================
    // MARK USER ONLINE
    // ==========================================

    try {
      await User.findByIdAndUpdate(
        socket.userId,
        {
          isOnline: true,
          lastSeen: null,
        }
      );

      socket.broadcast.emit(
        "user:online",
        {
          userId: socket.userId,
        }
      );
    } catch (error) {
      console.error(
        "Online status update error:",
        error.message
      );
    }

    // ==========================================
    // JOIN CONVERSATION
    // ==========================================

    socket.on(
      "join:conversation",
      (conversationId) => {
        socket.join(conversationId);

        console.log(
          `User ${socket.userId} joined conversation ${conversationId}`
        );
      }
    );

    // ==========================================
    // SEND MESSAGE
    // ==========================================

    socket.on(
      "send:message",
      async (data) => {
        try {
          const {
            conversationId,
            text,
          } = data;

          if (
            !conversationId ||
            !text?.trim()
          ) {
            return;
          }

          // Find conversation
          const conversation =
            await Conversation.findById(
              conversationId
            );

          if (!conversation) {
            socket.emit(
              "message:error",
              {
                message:
                  "Conversation not found",
              }
            );

            return;
          }

          // Check participant
          const isParticipant =
            conversation.participants.some(
              (participant) =>
                participant.toString() ===
                socket.userId.toString()
            );

          if (!isParticipant) {
            socket.emit(
              "message:error",
              {
                message:
                  "You are not a participant in this conversation",
              }
            );

            return;
          }

          // Create message
          const message =
            await Message.create({
              conversation:
                conversationId,

              sender:
                socket.userId,

              text: text.trim(),

              messageType: "text",
            });

          // Update last message
          conversation.lastMessage =
            message._id;

          await conversation.save();

          // Populate sender
          const populatedMessage =
            await message.populate(
              "sender",
              "name email profilePicture"
            );

          // Send to everyone in room
          io.to(conversationId).emit(
            "receive:message",
            populatedMessage
          );

          console.log(
            `📤 Message sent by ${socket.userId} in ${conversationId}`
          );
        } catch (error) {
          console.error(
            "Socket message error:",
            error.message
          );

          socket.emit(
            "message:error",
            {
              message:
                "Failed to send message",
            }
          );
        }
      }
    );

    // ==========================================
    // DISCONNECT
    // ==========================================

    socket.on(
      "disconnect",
      async () => {
        console.log(
          `🔴 User disconnected: ${socket.userId}`
        );

        try {
          const lastSeen =
            new Date();

          await User.findByIdAndUpdate(
            socket.userId,
            {
              isOnline: false,
              lastSeen,
            }
          );

          socket.broadcast.emit(
            "user:offline",
            {
              userId:
                socket.userId,

              lastSeen,
            }
          );
        } catch (error) {
          console.error(
            "Offline status update error:",
            error.message
          );
        }
      }
    );
  });

  return io;
};

module.exports = initializeSocket;