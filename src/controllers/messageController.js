const Message = require("../models/Message");
const Conversation = require("../models/Conversation");

const sendMessage = async (req, res) => {
  try {
    const { conversationId, text } = req.body;

    const senderId = req.userId;

    if (!conversationId || !text) {
      return res.status(400).json({
        success: false,
        message: "Conversation ID and text are required",
      });
    }

    // Check conversation
    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    // Check whether user belongs to conversation
    const isParticipant = conversation.participants.some(
      (participant) =>
        participant.toString() === senderId.toString()
    );

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: "You are not a participant in this conversation",
      });
    }

    // Create message
    const message = await Message.create({
      conversation: conversationId,
      sender: senderId,
      text,
    });

    // Update last message
    conversation.lastMessage = message._id;
    await conversation.save();

    // Populate sender
    const populatedMessage = await message.populate(
      "sender",
      "name email profilePicture"
    );

    res.status(201).json({
      success: true,
      message: "Message sent successfully",
      data: populatedMessage,
    });
  } catch (error) {
    console.error("Send message error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;

    const userId = req.userId;

    // Check conversation
    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    // Check if user belongs to conversation
    const isParticipant = conversation.participants.some(
      (participant) =>
        participant.toString() === userId.toString()
    );

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: "You are not a participant in this conversation",
      });
    }

    // Get messages
    const messages = await Message.find({
      conversation: conversationId,
    })
      .populate("sender", "name email profilePicture")
      .sort({ createdAt: 1 });

    res.status(200).json({
      success: true,
      count: messages.length,
      messages,
    });
  } catch (error) {
    console.error("Get messages error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
module.exports = {
  sendMessage,
  getMessages,
};