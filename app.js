const express = require("express");
const cors = require("cors");
const requestLogger = require("./src/middleware/requestLogger");

const authRoutes = require("./src/routes/authRoutes");
const userRoutes = require("./src/routes/userRoutes");
const taskRoutes = require("./src/routes/taskRoutes");
const notificationRoutes = require("./src/routes/notificationRoutes");
const errorHandler = require("./src/middleware/errorMiddleware");

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(requestLogger);

// Health check
app.get("/", (req, res) => {
  res.status(200).json({
    status: true,
    message: "Task Manager Multi-User Platform API is running 🚀",
  });
});

// Mount Routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/notifications", notificationRoutes);

// 404 Route
app.use((req, res) => {
  res.status(404).json({
    status: false,
    message: "Route not found",
  });
});

// Centralized Error Handler (must be at the very end)
app.use(errorHandler);

module.exports = app;
