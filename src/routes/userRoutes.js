const express = require("express");
const router = express.Router();
const protect = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/rbac");
const {
  listUsers,
  getCurrentUser,
  getUserById,
  updateUserRoleAndStatus,
} = require("../controllers/userController");

router.use(protect);

// Accessible by any authenticated active user
router.get("/", listUsers);
router.get("/me", getCurrentUser);
router.get("/:id", getUserById);

// Admin-only operations
router.put("/:id/role", requireRole("admin"), updateUserRoleAndStatus);

module.exports = router;
