const express = require("express");

const {
  registerUser,
  loginUser,
  getUserById,
  getAllUsers,
  getMe,
} = require("../controllers/authController");

const protect = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/register", registerUser);

router.post("/login", loginUser);

router.get("/users", getAllUsers);

router.get("/user/:id", getUserById);

router.get("/me", protect, getMe);

module.exports = router;