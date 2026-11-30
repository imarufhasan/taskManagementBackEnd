/**
 * Role-Based Access Control and Task Workflow Security
 */

const ALLOWED_STATUS_TRANSITIONS = {
  backlog: ["todo", "cancelled"],
  todo: ["in-progress", "blocked", "cancelled"],
  "in-progress": ["in-review", "blocked", "todo"],
  "in-review": ["changes-requested", "completed", "in-progress"],
  "changes-requested": ["in-progress", "blocked", "cancelled"],
  blocked: ["in-progress", "todo", "cancelled"],
  completed: ["in-progress", "todo"], // Reopen
  cancelled: ["todo", "backlog"],     // Reopen
  pending: ["todo", "in-progress"],   // Legacy migration
};

/**
 * Middleware: Restrict access to specific roles
 */
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        status: false,
        message: "Not authenticated",
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        status: false,
        message: `Access denied. Requires one of the following roles: ${roles.join(", ")}`,
      });
    }

    next();
  };
};

/**
 * Helper: Check if user has visibility to a task
 * True if user created the task, is assigned to the task, or is an admin.
 */
const canUserAccessTask = (task, user) => {
  if (!task || !user) return false;
  if (user.role === "admin") return true;

  const userIdStr = user._id.toString();
  const creatorIdStr = (task.createdBy || task.user)?.toString();
  const assigneeIdStr = task.assignedTo?.toString();

  return creatorIdStr === userIdStr || assigneeIdStr === userIdStr;
};

/**
 * Helper: Check if user can modify task details (title, description, dates, priority)
 * Admin and Creator can modify everything.
 * Assignee can modify description and add attachments/comments.
 */
const canUserEditTask = (task, user) => {
  if (!task || !user) return false;
  if (user.role === "admin") return true;

  const userIdStr = user._id.toString();
  const creatorIdStr = (task.createdBy || task.user)?.toString();

  return creatorIdStr === userIdStr;
};

/**
 * Helper: Check if user can delete a task
 * Only Admin or the task Creator can delete.
 */
const canUserDeleteTask = (task, user) => {
  if (!task || !user) return false;
  if (user.role === "admin") return true;

  const userIdStr = user._id.toString();
  const creatorIdStr = (task.createdBy || task.user)?.toString();

  return creatorIdStr === userIdStr;
};

/**
 * Workflow status transition validator
 */
const validateStatusTransition = ({ currentStatus, targetStatus, user, task }) => {
  if (currentStatus === targetStatus) {
    return { valid: true };
  }

  const userIdStr = user._id.toString();
  const isCreator = (task.createdBy || task.user)?.toString() === userIdStr;
  const isAssignee = task.assignedTo?.toString() === userIdStr;
  const isAdmin = user.role === "admin";

  // Admins have override privileges if needed, but still follow reasonable transitions
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(targetStatus) && !isAdmin) {
    return {
      valid: false,
      message: `Invalid status transition from '${currentStatus}' to '${targetStatus}'. Allowed: ${allowed.join(", ") || "none"}`,
    };
  }

  // Assignee-specific restrictions:
  // - Assignee cannot directly mark "completed" from "in-review" (must be reviewed and approved by Creator or Admin)
  if (isAssignee && !isCreator && !isAdmin) {
    if (currentStatus === "in-review" && targetStatus === "completed") {
      return {
        valid: false,
        message: "Only the task creator or an administrator can approve a task and mark it as completed.",
      };
    }

    if (targetStatus === "changes-requested") {
      return {
        valid: false,
        message: "Only the task creator or an administrator can request changes on a submitted task.",
      };
    }

    if (targetStatus === "cancelled") {
      return {
        valid: false,
        message: "Only the task creator or an administrator can cancel a task.",
      };
    }
  }

  return { valid: true };
};

module.exports = {
  requireRole,
  canUserAccessTask,
  canUserEditTask,
  canUserDeleteTask,
  validateStatusTransition,
  ALLOWED_STATUS_TRANSITIONS,
};
