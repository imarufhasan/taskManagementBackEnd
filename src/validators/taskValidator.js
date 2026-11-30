const Joi = require("joi");

exports.createTaskSchema = Joi.object({
  title: Joi.string().min(2).required(),
  description: Joi.string().allow("").optional(),
  status: Joi.string()
    .valid(
      "backlog",
      "todo",
      "in-progress",
      "in-review",
      "changes-requested",
      "blocked",
      "completed",
      "cancelled",
      "pending"
    )
    .optional(),
  priority: Joi.string().valid("low", "medium", "high", "urgent").optional(),
  assignedTo: Joi.string().optional(),
  startDate: Joi.date().iso().allow(null).optional(),
  dueDate: Joi.date().iso().allow(null).optional(),
  estimatedHours: Joi.number().min(0).optional(),
  category: Joi.string().allow("").optional(),
  tags: Joi.array().items(Joi.string()).optional(),
  attachments: Joi.array().items(Joi.object()).optional(),
});
