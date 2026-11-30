const mongoose = require("mongoose");

const taskSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
    },

    description: {
      type: String,
      default: "",
      trim: true,
    },

    status: {
      type: String,
      enum: [
        "backlog",
        "todo",
        "in-progress",
        "in-review",
        "changes-requested",
        "blocked",
        "completed",
        "cancelled",
        // legacy compatibility
        "pending",
      ],
      default: "todo",
    },

    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      default: "medium",
    },

    startDate: {
      type: Date,
      default: null,
    },

    dueDate: {
      type: Date,
      default: null,
    },

    estimatedHours: {
      type: Number,
      default: 0,
      min: 0,
    },

    category: {
      type: String,
      default: "General",
      trim: true,
    },

    tags: {
      type: [String],
      default: [],
    },

    attachments: [
      {
        name: { type: String, required: true },
        url: { type: String, required: true },
        uploadedAt: { type: Date, default: Date.now },
      },
    ],

    // Multi-user assignment fields
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Legacy field kept for backward compatibility with existing databases/clients
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast querying & multi-tenant visibility
taskSchema.index({ createdBy: 1, status: 1 });
taskSchema.index({ assignedTo: 1, status: 1 });
taskSchema.index({ user: 1, status: 1 });
taskSchema.index({ dueDate: 1 });
taskSchema.index({ priority: 1 });
taskSchema.index({ title: "text", description: "text" });

// Normalize legacy 'pending' status to 'todo'
taskSchema.pre("save", function (next) {
  if (this.status === "pending") {
    this.status = "todo";
  }
  // Ensure legacy 'user' is always set
  if (!this.user) {
    this.user = this.createdBy;
  }
  // Ensure assignedTo defaults to createdBy if missing
  if (!this.assignedTo) {
    this.assignedTo = this.createdBy;
  }
  if (typeof next === "function") {
    next();
  }
});

module.exports = mongoose.model("Task", taskSchema);
