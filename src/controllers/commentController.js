const Comment = require("../models/Comment");
const Task = require("../models/Task");
const { logActivity } = require("../services/activityService");
const { sendNotification } = require("../services/notificationService");
const { canUserAccessTask } = require("../middleware/rbac");

const POPULATE_USER_FIELDS = "_id name email avatar department role";

/**
 * Add a comment to a task
 */
const addComment = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { content, attachments } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({
        status: false,
        message: "Comment content is required",
      });
    }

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
        message: "Access denied. You do not have permission to comment on this task.",
      });
    }

    const comment = await Comment.create({
      taskId: task._id,
      author: req.user._id,
      content: content.trim(),
      attachments: Array.isArray(attachments) ? attachments : [],
    });

    const populatedComment = await Comment.findById(comment._id).populate(
      "author",
      POPULATE_USER_FIELDS
    );

    // Audit Activity
    await logActivity({
      taskId: task._id,
      performedBy: req.user._id,
      action: "comment_added",
      details: `${req.user.name} added a comment`,
    });

    // Notify counterpart (Assignee notifies Creator, Creator notifies Assignee)
    const isAssignee = task.assignedTo.toString() === req.user._id.toString();
    const recipientId = isAssignee ? (task.createdBy || task.user) : task.assignedTo;

    if (recipientId && recipientId.toString() !== req.user._id.toString()) {
      await sendNotification({
        recipient: recipientId,
        sender: req.user._id,
        taskId: task._id,
        type: "comment_added",
        title: "New Comment on Task",
        message: `${req.user.name} commented on "${task.title}": "${content.slice(0, 60)}${content.length > 60 ? "..." : ""}"`,
      });
    }

    res.status(201).json({
      status: true,
      message: "Comment added successfully",
      comment: populatedComment,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Get all comments for a task
 */
const getTaskComments = async (req, res) => {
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

    const comments = await Comment.find({ taskId })
      .populate("author", POPULATE_USER_FIELDS)
      .sort({ createdAt: 1 });

    res.status(200).json({
      status: true,
      comments,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

module.exports = {
  addComment,
  getTaskComments,
};
