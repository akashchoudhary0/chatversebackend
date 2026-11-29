const express = require("express");

const {
  registerUser,
  loginUser,
  getUserById,
  getAllUsers,
  getMe,
} = require("../controllers/authController");

const protect = require("../middleware/authMiddleware");

const {
  loginLimiter,
  registerLimiter,
} = require("../middleware/rateLimitMiddleware");

const router = express.Router();

// ============================================
// PUBLIC ROUTES
// ============================================

router.post(
  "/register",
  registerLimiter,
  registerUser
);

router.post(
  "/login",
  loginLimiter,
  loginUser
);

// ============================================
// PROTECTED ROUTES
// ============================================

router.get("/me", protect, getMe);

router.get("/users", protect, getAllUsers);

router.get("/user/:id", protect, getUserById);

module.exports = router;