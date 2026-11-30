const Notification = require("../models/Notification");

/**
 * Send an in-app notification
 */
const sendNotification = async ({
  recipient,
  sender,
  taskId = null,
  type,
  title,
  message,
}) => {
  try {
    // Avoid sending notification if recipient is the sender
    if (recipient.toString() === sender.toString()) {
      return null;
    }

    return await Notification.create({
      recipient,
      sender,
      taskId,
      type,
      title,
      message,
    });
  } catch (error) {
    console.error("Failed to send notification:", error.message);
    return null;
  }
};

module.exports = {
  sendNotification,
};
