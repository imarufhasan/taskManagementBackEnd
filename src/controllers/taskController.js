const Task = require("../models/Task");
const User = require("../models/User");
const Activity = require("../models/Activity");
const Comment = require("../models/Comment");
const { logActivity } = require("../services/activityService");
const { sendNotification } = require("../services/notificationService");
const {
  canUserAccessTask,
  canUserEditTask,
  canUserDeleteTask,
  validateStatusTransition,
} = require("../middleware/rbac");

const POPULATE_USER_FIELDS = "_id name email avatar department role";

/**
 * Create a new task (Can be assigned to anyone: employees, admins, or self)
 */
const createTask = async (req, res) => {
  try {
    const {
      title,
      description,
      status,
      priority,
      startDate,
      dueDate,
      estimatedHours,
      category,
      tags,
      attachments,
      assignedTo,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({
        status: false,
        message: "Title is required",
      });
    }

    // Determine assignee (defaults to creator if not specified)
    let targetAssigneeId = req.user._id;
    if (assignedTo) {
      const assigneeUser = await User.findById(assignedTo);
      if (!assigneeUser) {
        return res.status(400).json({
          status: false,
          message: "Assignee not found",
        });
      }
      if (!assigneeUser.isActive) {
        return res.status(400).json({
          status: false,
          message: "Cannot assign task to a deactivated user",
        });
      }
      targetAssigneeId = assigneeUser._id;
    }

    const task = await Task.create({
      title: title.trim(),
      description: description ? description.trim() : "",
      status: status || "todo",
      priority: priority || "medium",
      startDate: startDate || null,
      dueDate: dueDate || null,
      estimatedHours: estimatedHours ? Number(estimatedHours) : 0,
      category: category ? category.trim() : "General",
      tags: Array.isArray(tags) ? tags : [],
      attachments: Array.isArray(attachments) ? attachments : [],
      createdBy: req.user._id,
      assignedTo: targetAssigneeId,
      user: req.user._id, // backward compatibility
    });

    // Populate creator and assignee
    const populatedTask = await Task.findById(task._id)
      .populate("createdBy", POPULATE_USER_FIELDS)
      .populate("assignedTo", POPULATE_USER_FIELDS);

    // Audit Activity
    await logActivity({
      taskId: task._id,
      performedBy: req.user._id,
      action: "created",
      newValue: {
        title: task.title,
        status: task.status,
        assignedTo: targetAssigneeId,
      },
      details: `Task created and assigned to ${populatedTask.assignedTo.name}`,
    });

    // Send notification if assigned to someone else
    if (targetAssigneeId.toString() !== req.user._id.toString()) {
      await sendNotification({
        recipient: targetAssigneeId,
        sender: req.user._id,
        taskId: task._id,
        type: "task_assigned",
        title: "New Task Assigned",
        message: `${req.user.name} assigned you the task: "${task.title}"`,
      });
    }

    res.status(201).json({
      status: true,
      message: "Task created successfully",
      task: populatedTask,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Get tasks with multi-tenant visibility, advanced filtering, and pagination
 */
const getMyTasks = async (req, res) => {
  try {
    const {
      search,
      status,
      priority,
      category,
      scope, // "assigned", "created", "all" (admin only)
      assignedTo,
      createdBy,
      startDate,
      endDate,
      overdue,
      sort,
      page = 1,
      limit = 10,
    } = req.query;

    const userId = req.user._id;
    const isAdmin = req.user.role === "admin";
    let query = {};

    // 1. Visibility Scope
    if (scope === "assigned") {
      query.assignedTo = userId;
    } else if (scope === "created") {
      query.$or = [{ createdBy: userId }, { user: userId }];
    } else if (scope === "all" && isAdmin) {
      // Admin viewing all tasks across organization
    } else {
      // Default: accessible tasks (created by user OR assigned to user OR user field matches)
      query.$or = [
        { createdBy: userId },
        { assignedTo: userId },
        { user: userId },
      ];
    }

    // 2. Specific filter overrides (within permitted visibility)
    if (assignedTo) {
      query.assignedTo = assignedTo;
    }
    if (createdBy) {
      query.createdBy = createdBy;
    }

    // 3. Search query
    if (search && search.trim()) {
      const searchRegex = { $regex: search.trim(), $options: "i" };
      const searchConditions = [
        { title: searchRegex },
        { description: searchRegex },
        { category: searchRegex },
        { tags: searchRegex },
      ];

      if (query.$or) {
        query = {
          $and: [{ $or: query.$or }, { $or: searchConditions }],
        };
      } else {
        query.$or = searchConditions;
      }
    }

    // 4. Status filter
    if (status) {
      if (status === "todo") {
        query.status = { $in: ["todo", "pending"] };
      } else {
        query.status = status;
      }
    }

    // 5. Priority filter
    if (priority) {
      query.priority = priority;
    }

    // 6. Category filter
    if (category) {
      query.category = category;
    }

    // 7. Date range filter
    if (startDate || endDate) {
      query.dueDate = query.dueDate || {};
      if (startDate) {
        query.dueDate.$gte = new Date(startDate);
      }
      if (endDate) {
        query.dueDate.$lte = new Date(endDate);
      }
    }

    // 8. Overdue filter
    if (overdue === "true") {
      query.dueDate = { $lt: new Date() };
      query.status = { $nin: ["completed", "cancelled"] };
    }

    // 9. Sort options
    let sortOption = { createdAt: -1 };
    switch (sort) {
      case "newest":
        sortOption = { createdAt: -1 };
        break;
      case "oldest":
        sortOption = { createdAt: 1 };
        break;
      case "dueDate":
        sortOption = { dueDate: 1, createdAt: -1 };
        break;
      case "title":
        sortOption = { title: 1 };
        break;
      case "priority":
        // Sort priority logic if needed, fallback to createdAt
        sortOption = { priority: 1, createdAt: -1 };
        break;
      default:
        sortOption = { createdAt: -1 };
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const pageLimit = Math.max(1, Number(limit) || 10);

    const [tasks, total] = await Promise.all([
      Task.find(query)
        .populate("createdBy", POPULATE_USER_FIELDS)
        .populate("assignedTo", POPULATE_USER_FIELDS)
        .sort(sortOption)
        .skip((currentPage - 1) * pageLimit)
        .limit(pageLimit),
      Task.countDocuments(query),
    ]);

    res.status(200).json({
      status: true,
      total,
      currentPage,
      pageLimit,
      totalPages: Math.ceil(total / pageLimit),
      tasks,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Get tasks assigned to the current user (convenience endpoint)
 */
const getTasksAssignedToMe = async (req, res) => {
  req.query.scope = "assigned";
  return getMyTasks(req, res);
};

/**
 * Get tasks created by the current user (convenience endpoint)
 */
const getTasksCreatedByMe = async (req, res) => {
  req.query.scope = "created";
  return getMyTasks(req, res);
};

/**
 * Get task details by ID with visibility authorization
 */
const getTaskById = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate("createdBy", POPULATE_USER_FIELDS)
      .populate("assignedTo", POPULATE_USER_FIELDS);

    if (!task) {
      return res.status(404).json({
        status: false,
        message: "Task not found",
      });
    }

    if (!canUserAccessTask(task, req.user)) {
      return res.status(403).json({
        status: false,
        message: "Access denied. You do not have permission to view this task.",
      });
    }

    // Fetch recent comments and activities
    const [comments, activities] = await Promise.all([
      Comment.find({ taskId: task._id })
        .populate("author", POPULATE_USER_FIELDS)
        .sort({ createdAt: -1 })
        .limit(20),
      Activity.find({ taskId: task._id })
        .populate("performedBy", POPULATE_USER_FIELDS)
        .sort({ createdAt: -1 })
        .limit(20),
    ]);

    res.status(200).json({
      status: true,
      message: "Task fetched successfully",
      task: {
        ...task.toObject(),
        comments,
        activities,
      },
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Update task details (title, description, dates, priority, etc.)
 */
const updateTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);

    if (!task) {
      return res.status(404).json({
        status: false,
        message: "Task not found",
      });
    }

    if (!canUserAccessTask(task, req.user)) {
      return res.status(403).json({
        status: false,
        message: "Access denied. You do not have permission to view or edit this task.",
      });
    }

    const isCreatorOrAdmin = canUserEditTask(task, req.user);
    const {
      title,
      description,
      priority,
      startDate,
      dueDate,
      estimatedHours,
      category,
      tags,
      attachments,
      assignedTo,
    } = req.body;

    const previousData = {
      title: task.title,
      description: task.description,
      priority: task.priority,
      dueDate: task.dueDate,
      category: task.category,
    };

    // If assignee (not creator or admin), only allow description, tags, attachments updates
    if (!isCreatorOrAdmin) {
      if (description !== undefined) task.description = description.trim();
      if (tags) task.tags = Array.isArray(tags) ? tags : task.tags;
      if (attachments) task.attachments = Array.isArray(attachments) ? attachments : task.attachments;
    } else {
      // Creator or Admin can update all fields
      if (title) task.title = title.trim();
      if (description !== undefined) task.description = description.trim();
      if (priority) task.priority = priority;
      if (startDate !== undefined) task.startDate = startDate;
      if (dueDate !== undefined) task.dueDate = dueDate;
      if (estimatedHours !== undefined) task.estimatedHours = Number(estimatedHours);
      if (category !== undefined) task.category = category.trim();
      if (tags) task.tags = Array.isArray(tags) ? tags : task.tags;
      if (attachments) task.attachments = Array.isArray(attachments) ? attachments : task.attachments;

      // Reassignment through updateTask
      if (assignedTo && assignedTo.toString() !== task.assignedTo.toString()) {
        const newAssignee = await User.findById(assignedTo);
        if (!newAssignee || !newAssignee.isActive) {
          return res.status(400).json({
            status: false,
            message: "Target assignee not found or inactive",
          });
        }
        const oldAssigneeId = task.assignedTo;
        task.assignedTo = newAssignee._id;

        await logActivity({
          taskId: task._id,
          performedBy: req.user._id,
          action: "reassigned",
          previousValue: oldAssigneeId,
          newValue: newAssignee._id,
          details: `Reassigned task to ${newAssignee.name}`,
        });

        await sendNotification({
          recipient: newAssignee._id,
          sender: req.user._id,
          taskId: task._id,
          type: "task_reassigned",
          title: "Task Assigned to You",
          message: `${req.user.name} reassigned task "${task.title}" to you.`,
        });
      }
    }

    await task.save();

    const updatedTask = await Task.findById(task._id)
      .populate("createdBy", POPULATE_USER_FIELDS)
      .populate("assignedTo", POPULATE_USER_FIELDS);

    await logActivity({
      taskId: task._id,
      performedBy: req.user._id,
      action: "updated",
      previousValue: previousData,
      newValue: {
        title: task.title,
        priority: task.priority,
        dueDate: task.dueDate,
      },
      details: "Task details updated",
    });

    res.status(200).json({
      status: true,
      message: "Task updated successfully",
      task: updatedTask,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Update task status following RBAC state transition rules
 */
const updateTaskStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({
        status: false,
        message: "Status is required",
      });
    }

    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({
        status: false,
        message: "Task not found",
      });
    }

    if (!canUserAccessTask(task, req.user)) {
      return res.status(403).json({
        status: false,
        message: "Access denied. You do not have permission to modify this task.",
      });
    }

    // Validate workflow transition
    const transitionCheck = validateStatusTransition({
      currentStatus: task.status,
      targetStatus: status,
      user: req.user,
      task,
    });

    if (!transitionCheck.valid) {
      return res.status(400).json({
        status: false,
        message: transitionCheck.message,
      });
    }

    const previousStatus = task.status;
    task.status = status;
    await task.save();

    const updatedTask = await Task.findById(task._id)
      .populate("createdBy", POPULATE_USER_FIELDS)
      .populate("assignedTo", POPULATE_USER_FIELDS);

    // Audit Activity
    await logActivity({
      taskId: task._id,
      performedBy: req.user._id,
      action: "status_changed",
      previousValue: previousStatus,
      newValue: status,
      details: `Status changed from ${previousStatus} to ${status}`,
    });

    // Notify counterpart (Assignee notifies Creator, Creator/Admin notifies Assignee)
    const isAssignee = task.assignedTo.toString() === req.user._id.toString();
    const recipientId = isAssignee ? (task.createdBy || task.user) : task.assignedTo;

    if (recipientId && recipientId.toString() !== req.user._id.toString()) {
      await sendNotification({
        recipient: recipientId,
        sender: req.user._id,
        taskId: task._id,
        type: "status_updated",
        title: "Task Status Updated",
        message: `${req.user.name} changed status of "${task.title}" to ${status}`,
      });
    }

    res.status(200).json({
      status: true,
      message: "Task status updated successfully",
      task: updatedTask,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Reassign task to a different user
 */
const assignTask = async (req, res) => {
  try {
    const { assignedTo } = req.body;

    if (!assignedTo) {
      return res.status(400).json({
        status: false,
        message: "New assignee ID (assignedTo) is required",
      });
    }

    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({
        status: false,
        message: "Task not found",
      });
    }

    if (!canUserAccessTask(task, req.user)) {
      return res.status(403).json({
        status: false,
        message: "Access denied. You do not have permission to view or manage this task.",
      });
    }

    const isCreatorOrAdmin = canUserEditTask(task, req.user);
    const isAssignee = task.assignedTo.toString() === req.user._id.toString();

    // Only Creator, Admin, or the current Assignee can reassign/delegate
    if (!isCreatorOrAdmin && !isAssignee) {
      return res.status(403).json({
        status: false,
        message: "Only the task creator, assignee, or an admin can reassign this task.",
      });
    }

    const newAssignee = await User.findById(assignedTo);
    if (!newAssignee || !newAssignee.isActive) {
      return res.status(400).json({
        status: false,
        message: "Assignee user not found or is deactivated",
      });
    }

    const previousAssigneeId = task.assignedTo;
    task.assignedTo = newAssignee._id;
    await task.save();

    const updatedTask = await Task.findById(task._id)
      .populate("createdBy", POPULATE_USER_FIELDS)
      .populate("assignedTo", POPULATE_USER_FIELDS);

    // Audit log
    await logActivity({
      taskId: task._id,
      performedBy: req.user._id,
      action: "reassigned",
      previousValue: previousAssigneeId,
      newValue: newAssignee._id,
      details: `Task reassigned to ${newAssignee.name} by ${req.user.name}`,
    });

    // Notify the new assignee
    if (newAssignee._id.toString() !== req.user._id.toString()) {
      await sendNotification({
        recipient: newAssignee._id,
        sender: req.user._id,
        taskId: task._id,
        type: "task_reassigned",
        title: "Task Assigned to You",
        message: `${req.user.name} assigned task "${task.title}" to you`,
      });
    }

    res.status(200).json({
      status: true,
      message: "Task assigned successfully",
      task: updatedTask,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Delete task (Admin or Creator only)
 */
const deleteTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({
        status: false,
        message: "Task not found",
      });
    }

    if (!canUserDeleteTask(task, req.user)) {
      return res.status(403).json({
        status: false,
        message: "Only the task creator or an administrator can delete this task.",
      });
    }

    await Promise.all([
      Task.findByIdAndDelete(task._id),
      Activity.deleteMany({ taskId: task._id }),
      Comment.deleteMany({ taskId: task._id }),
    ]);

    res.status(200).json({
      status: true,
      message: "Task deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Enhanced task statistics for dashboard & analytics
 */
const statistics = async (req, res) => {
  try {
    const userId = req.user._id;
    const isAdmin = req.user.role === "admin";
    const scope = req.query.scope; // "assigned", "created", "team" (admin only)

    let query = {};
    if (scope === "team" && isAdmin) {
      // Entire team / organization
      query = {};
    } else if (scope === "assigned") {
      query = { assignedTo: userId };
    } else if (scope === "created") {
      query = { $or: [{ createdBy: userId }, { user: userId }] };
    } else {
      // User's default scope: both assigned to them and created by them
      query = {
        $or: [{ createdBy: userId }, { assignedTo: userId }, { user: userId }],
      };
    }

    const now = new Date();

    const [
      totalTasks,
      backlogTasks,
      todoTasks,
      inProgressTasks,
      inReviewTasks,
      changesRequestedTasks,
      blockedTasks,
      completedTasks,
      cancelledTasks,
      highPriorityTasks,
      mediumPriorityTasks,
      lowPriorityTasks,
      urgentPriorityTasks,
      overdueTasks,
      assignedToMeCount,
      createdByMeCount,
    ] = await Promise.all([
      Task.countDocuments(query),
      Task.countDocuments({ ...query, status: "backlog" }),
      Task.countDocuments({ ...query, status: { $in: ["todo", "pending"] } }),
      Task.countDocuments({ ...query, status: "in-progress" }),
      Task.countDocuments({ ...query, status: "in-review" }),
      Task.countDocuments({ ...query, status: "changes-requested" }),
      Task.countDocuments({ ...query, status: "blocked" }),
      Task.countDocuments({ ...query, status: "completed" }),
      Task.countDocuments({ ...query, status: "cancelled" }),
      Task.countDocuments({ ...query, priority: "high" }),
      Task.countDocuments({ ...query, priority: "medium" }),
      Task.countDocuments({ ...query, priority: "low" }),
      Task.countDocuments({ ...query, priority: "urgent" }),
      Task.countDocuments({
        ...query,
        dueDate: { $lt: now },
        status: { $nin: ["completed", "cancelled"] },
      }),
      Task.countDocuments({ assignedTo: userId }),
      Task.countDocuments({ $or: [{ createdBy: userId }, { user: userId }] }),
    ]);

    const activeTasks = totalTasks - completedTasks - cancelledTasks;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    res.status(200).json({
      status: true,
      message: "Statistics fetched successfully",
      data: {
        totalTasks,
        activeTasks,
        completionRate,
        statusBreakdown: {
          backlog: backlogTasks,
          todo: todoTasks,
          inProgress: inProgressTasks,
          inReview: inReviewTasks,
          changesRequested: changesRequestedTasks,
          blocked: blockedTasks,
          completed: completedTasks,
          cancelled: cancelledTasks,
        },
        priorityBreakdown: {
          low: lowPriorityTasks,
          medium: mediumPriorityTasks,
          high: highPriorityTasks,
          urgent: urgentPriorityTasks,
        },
        overdueTasks,
        assignedToMeCount,
        createdByMeCount,
      },
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Team-wide analytics (Admin only)
 */
const getTeamAnalytics = async (req, res) => {
  try {
    const users = await User.find({ isActive: true }).select("_id name email avatar department role");

    const userMetrics = await Promise.all(
      users.map(async (u) => {
        const [assigned, inProgress, inReview, completed, overdue] = await Promise.all([
          Task.countDocuments({ assignedTo: u._id }),
          Task.countDocuments({ assignedTo: u._id, status: "in-progress" }),
          Task.countDocuments({ assignedTo: u._id, status: "in-review" }),
          Task.countDocuments({ assignedTo: u._id, status: "completed" }),
          Task.countDocuments({
            assignedTo: u._id,
            dueDate: { $lt: new Date() },
            status: { $nin: ["completed", "cancelled"] },
          }),
        ]);

        return {
          user: u,
          totalAssigned: assigned,
          inProgress,
          inReview,
          completed,
          overdue,
          completionRate: assigned > 0 ? Math.round((completed / assigned) * 100) : 0,
        };
      })
    );

    res.status(200).json({
      status: true,
      data: userMetrics,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

module.exports = {
  createTask,
  getMyTasks,
  getTasksAssignedToMe,
  getTasksCreatedByMe,
  getTaskById,
  updateTask,
  updateTaskStatus,
  assignTask,
  deleteTask,
  statistics,
  getTeamAnalytics,
};
