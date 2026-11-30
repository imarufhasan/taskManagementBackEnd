const User = require("../models/User");
const Task = require("../models/Task");

/**
 * Get all active users (for assignment dropdowns, user directory)
 */
const listUsers = async (req, res) => {
  try {
    const { search, role, department, page, limit } = req.query;
    const query = {};

    // Only admins can view inactive users if requested
    if (req.user.role === "admin" && req.query.includeInactive === "true") {
      // no isActive filter
    } else {
      query.isActive = true;
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { department: { $regex: search, $options: "i" } },
      ];
    }

    if (role) {
      query.role = role;
    }

    if (department) {
      query.department = department;
    }

    let userQuery = User.find(query)
      .select("_id name email role department avatar phone isActive createdAt")
      .sort({ name: 1 });

    if (page && limit) {
      const currentPage = Number(page) || 1;
      const pageLimit = Number(limit) || 10;
      const total = await User.countDocuments(query);
      const users = await userQuery.skip((currentPage - 1) * pageLimit).limit(pageLimit);

      return res.status(200).json({
        status: true,
        total,
        currentPage,
        pageLimit,
        totalPages: Math.ceil(total / pageLimit),
        users,
      });
    }

    const users = await userQuery;

    res.status(200).json({
      status: true,
      total: users.length,
      users,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Get current authenticated user
 */
const getCurrentUser = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password");
    if (!user) {
      return res.status(404).json({
        status: false,
        message: "User not found",
      });
    }

    res.status(200).json({
      status: true,
      user,
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

/**
 * Get user details by ID
 */
const getUserById = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select("-password");
    if (!user) {
      return res.status(404).json({
        status: false,
        message: "User not found",
      });
    }

    // Include basic task counts for this user
    const [assignedCount, completedCount, overdueCount] = await Promise.all([
      Task.countDocuments({ assignedTo: user._id }),
      Task.countDocuments({ assignedTo: user._id, status: "completed" }),
      Task.countDocuments({
        assignedTo: user._id,
        dueDate: { $lt: new Date() },
        status: { $nin: ["completed", "cancelled"] },
      }),
    ]);

    res.status(200).json({
      status: true,
      user: {
        ...user.toObject(),
        stats: {
          assignedTasks: assignedCount,
          completedTasks: completedCount,
          overdueTasks: overdueCount,
        },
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
 * Admin: Update user role and status
 */
const updateUserRoleAndStatus = async (req, res) => {
  try {
    const { role, isActive, department } = req.body;

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({
        status: false,
        message: "User not found",
      });
    }

    // Prevent removing the last admin
    if (user.role === "admin" && role === "employee") {
      const adminCount = await User.countDocuments({ role: "admin", isActive: true });
      if (adminCount <= 1) {
        return res.status(400).json({
          status: false,
          message: "Cannot demote the only remaining active administrator.",
        });
      }
    }

    if (role && ["admin", "employee"].includes(role)) {
      user.role = role;
    }

    if (isActive !== undefined) {
      user.isActive = Boolean(isActive);
    }

    if (department !== undefined) {
      user.department = department.trim();
    }

    await user.save();

    res.status(200).json({
      status: true,
      message: "User updated successfully",
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        isActive: user.isActive,
      },
    });
  } catch (error) {
    res.status(500).json({
      status: false,
      message: error.message,
    });
  }
};

module.exports = {
  listUsers,
  getCurrentUser,
  getUserById,
  updateUserRoleAndStatus,
};
