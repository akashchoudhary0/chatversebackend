const Conversation = require("../models/Conversation");

const createConversation = async (req, res) => {
  try {
    const { userId } = req.body;

    // Logged-in user comes from JWT middleware
    const currentUserId = req.userId;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    // Don't allow chatting with yourself
    if (currentUserId.toString() === userId.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot create a conversation with yourself",
      });
    }

    // Check if conversation already exists
    const existingConversation = await Conversation.findOne({
      participants: {
        $all: [currentUserId, userId],
      },
    }).populate("participants", "name email profilePicture status");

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

    // Get user information
    const populatedConversation = await conversation.populate(
      "participants",
      "name email profilePicture status"
    );

    res.status(201).json({
      success: true,
      message: "Conversation created successfully",
      conversation: populatedConversation,
    });
  } catch (error) {
    console.error("Create conversation error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const getMyConversations = async (req, res) => {
  try {
    const conversations = await Conversation.find({
      participants: req.userId,
    })
      .populate("participants", "name email profilePicture status isOnline")
      .sort({ updatedAt: -1 });

    res.status(200).json({
      success: true,
      count: conversations.length,
      conversations,
    });
  } catch (error) {
    console.error("Get conversations error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

module.exports = {
  createConversation,
  getMyConversations,
};