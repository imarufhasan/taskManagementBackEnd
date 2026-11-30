const Activity = require("../models/Activity");

/**
 * Log a task lifecycle activity
 */
const logActivity = async ({
  taskId,
  performedBy,
  action,
  previousValue = null,
  newValue = null,
  details = "",
}) => {
  try {
    return await Activity.create({
      taskId,
      performedBy,
      action,
      previousValue,
      newValue,
      details,
    });
  } catch (error) {
    console.error("Failed to log activity:", error.message);
    return null;
  }
};

module.exports = {
  logActivity,
};
