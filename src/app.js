
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const {
  apiLimiter,
} = require("./middleware/rateLimitMiddleware");
const authRoutes = require("./routes/authRoutes");
const conversationRoutes = require("./routes/conversationRoutes");
const messageRoutes = require("./routes/messageRoutes");
const callRoutes = require("./routes/callRoutes");

const app = express();


// Security headers
app.use(helmet());

// ============================================
// CORS CONFIGURATION
// ============================================

const allowedOrigins = [
  "http://localhost:3000",
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
    ],
  })
);

// ============================================
// MIDDLEWARE
// ============================================

app.use(express.json({ limit: "1mb" }));

// General API rate limiting
app.use("/api", apiLimiter);

// ============================================
// API ROUTES
// ============================================

app.use("/api/auth", authRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/calls", callRoutes);

app.get("/api/test-calls", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Call API test working",
    });
});

// ============================================
// HEALTH CHECK
// ============================================

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "ChatVerse Backend is running 🚀",
  });
});

// ============================================
// INVALID ROUTES
// ============================================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

module.exports = app;