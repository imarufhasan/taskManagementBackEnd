const Activity = require("../models/Activity");
const Task = require("../models/Task");
const { canUserAccessTask } = require("../middleware/rbac");

const POPULATE_USER_FIELDS = "_id name email avatar department role";

/**
 * Get audit trail / activity log for a specific task
 */
const getTaskActivities = async (req, res) => {
  try {
    const { taskId } = req.params;

    const task = await Task.findById(taskId);
    if (!task) {
      return res.status(404).json({
        status: false,
        message: "Task not found",
      });
    }

    if (!canUserAccessTask(task, req.user)) {
      return res.status(403).json({
        status: false,
        message: "Access denied.",
      });
    }

    const activities = await Activity.find({ taskId })
      .populate("performedBy", POPULATE_USER_FIELDS)
      .sort({ createdAt: -1 });

    res.status(200).json({
      status: true,
      activities,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

module.exports = {
  getTaskActivities,
};
