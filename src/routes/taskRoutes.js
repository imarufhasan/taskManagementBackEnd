const express = require("express");
const router = express.Router();
const protect = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/rbac");

const {
  createTask,
  getMyTasks,
  getTasksAssignedToMe,
  getTasksCreatedByMe,
  getTaskById,
  updateTask,
  deleteTask,
  updateTaskStatus,
  assignTask,
  statistics,
  getTeamAnalytics,
} = require("../controllers/taskController");

const {
  addComment,
  getTaskComments,
} = require("../controllers/commentController");

const {
  getTaskActivities,
} = require("../controllers/activityController");

// Require authentication for all task routes
router.use(protect);

// Creation
router.post("/create", createTask);
router.post("/", createTask);

// Queries & Analytics
router.get("/getMyTasks", getMyTasks);
router.get("/assigned-to-me", getTasksAssignedToMe);
router.get("/created-by-me", getTasksCreatedByMe);
router.get("/statistics", statistics);
router.get("/team-analytics", requireRole("admin"), getTeamAnalytics);

// Single task operations
router.get("/:id", getTaskById);
router.put("/:id", updateTask);
router.put("/:id/status", updateTaskStatus);
router.put("/:id/assign", assignTask);
router.delete("/:id", deleteTask);

// Task comments
router.get("/:taskId/comments", getTaskComments);
router.post("/:taskId/comments", addComment);

// Task audit activities
router.get("/:taskId/activity", getTaskActivities);

module.exports = router;
