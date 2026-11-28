const Conversation = require("../models/Conversation");
const Message = require("../models/Message");

// ============================================
// 1. CREATE OR GET EXISTING CONVERSATION
// ============================================

const createConversation = async (req, res) => {
  try {
    const { userId } = req.body;

    const currentUserId = req.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    // Don't allow chatting with yourself
    if (String(currentUserId) === String(userId)) {
      return res.status(400).json({
        success: false,
        message: "You cannot create a conversation with yourself",
      });
    }

    // Check if conversation already exists
    const existingConversation = await Conversation.findOne({
      participants: {
        $all: [currentUserId, userId],
        $size: 2,
      },
    })
      .populate(
        "participants",
        "name email profilePicture status isOnline lastSeen"
      )
      .populate("lastMessage");

    if (existingConversation) {
      return res.status(200).json({
        success: true,
        message: "Conversation already exists",
        conversation: existingConversation,
      });
    }

    // Create new conversation
    const conversation = await Conversation.create({
      participants: [currentUserId, userId],
    });

    // Get participant information
    const populatedConversation = await conversation.populate(
      "participants",
      "name email profilePicture status isOnline lastSeen"
    );

    return res.status(201).json({
      success: true,
      message: "Conversation created successfully",
      conversation: populatedConversation,
    });

  } catch (error) {
    console.error(
      "Create conversation error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// ============================================
// 2. GET MY RECENT CONVERSATIONS
// ============================================

const getMyConversations = async (req, res) => {
  try {
    const currentUserId = req.userId;

    // Fetch all conversations of logged-in user
    const conversations = await Conversation.find({
      participants: currentUserId,
    })
      .populate(
        "participants",
        "name email profilePicture status isOnline lastSeen"
      )
      .populate({
        path: "lastMessage",
        select: "text sender messageType seen createdAt",
      })
      .sort({ updatedAt: -1 })
      .lean();

    // Calculate unread messages
    const conversationsWithUnreadCount = await Promise.all(
      conversations.map(async (conversation) => {

        const unreadCount = await Message.countDocuments({
          conversation: conversation._id,

          sender: {
            $ne: currentUserId,
          },

          seen: false,
        });

        return {
          ...conversation,
          unreadCount,
        };
      })
    );

    return res.status(200).json({
      success: true,
      count: conversationsWithUnreadCount.length,
      conversations: conversationsWithUnreadCount,
    });

  } catch (error) {
    console.error(
      "Get conversations error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

module.exports = {
  createConversation,
  getMyConversations,
};