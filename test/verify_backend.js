const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const User = require("../src/models/User");
const Task = require("../src/models/Task");
const Activity = require("../src/models/Activity");
const Comment = require("../src/models/Comment");
const Notification = require("../src/models/Notification");
const { validateStatusTransition, canUserAccessTask } = require("../src/middleware/rbac");

const runTests = async () => {
  console.log("==========================================");
  console.log("🚀 STARTING BACKEND RBAC & SYSTEM TESTS");
  console.log("==========================================");

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("✅ MongoDB Connected Successfully");

    // Clean up previous test users if any
    await User.deleteMany({ email: { $in: ["test_admin@test.com", "test_alice@test.com", "test_bob@test.com", "test_charlie@test.com"] } });
    
    // 1. Create Test Users
    const adminUser = await User.create({
      name: "Admin Manager",
      email: "test_admin@test.com",
      password: "hashedpassword123",
      role: "admin",
      department: "Management",
    });

    const aliceUser = await User.create({
      name: "Alice Engineer",
      email: "test_alice@test.com",
      password: "hashedpassword123",
      role: "employee",
      department: "Engineering",
    });

    const bobUser = await User.create({
      name: "Bob Designer",
      email: "test_bob@test.com",
      password: "hashedpassword123",
      role: "employee",
      department: "Design",
    });

    const charlieUser = await User.create({
      name: "Charlie QA",
      email: "test_charlie@test.com",
      password: "hashedpassword123",
      role: "employee",
      department: "Quality Assurance",
    });

    console.log("✅ 1. Test Users created: Admin, Alice (Dev), Bob (Design), Charlie (QA)");

    // 2. Task Creation & Assignment (Alice creates task and assigns to Bob)
    const task1 = await Task.create({
      title: "Design Onboarding Flow",
      description: "Create high-fidelity mockups for onboarding",
      status: "todo",
      priority: "high",
      dueDate: new Date(Date.now() + 86400000 * 3),
      category: "Design",
      createdBy: aliceUser._id,
      assignedTo: bobUser._id,
      user: aliceUser._id,
    });

    await Activity.create({
      taskId: task1._id,
      performedBy: aliceUser._id,
      action: "created",
      newValue: { title: task1.title, status: task1.status, assignedTo: bobUser._id },
      details: `Created by Alice and assigned to Bob`,
    });

    await Notification.create({
      recipient: bobUser._id,
      sender: aliceUser._id,
      taskId: task1._id,
      type: "task_assigned",
      title: "New Task Assigned",
      message: `Alice assigned you: "${task1.title}"`,
    });

    console.log("✅ 2. Task created and assigned across users (Alice -> Bob)");

    // 3. Test Visibility Rules
    const aliceCanAccess = canUserAccessTask(task1, aliceUser);
    const bobCanAccess = canUserAccessTask(task1, bobUser);
    const charlieCanAccess = canUserAccessTask(task1, charlieUser);
    const adminCanAccess = canUserAccessTask(task1, adminUser);

    console.log("🔎 Checking Visibility Rules:");
    console.log(`   - Alice (Creator) can access: ${aliceCanAccess} (Expected: true)`);
    console.log(`   - Bob (Assignee) can access: ${bobCanAccess} (Expected: true)`);
    console.log(`   - Charlie (Unrelated Employee) can access: ${charlieCanAccess} (Expected: false)`);
    console.log(`   - Admin can access: ${adminCanAccess} (Expected: true)`);

    if (!aliceCanAccess || !bobCanAccess || charlieCanAccess || !adminCanAccess) {
      throw new Error("❌ Visibility rule test FAILED!");
    }
    console.log("✅ 3. Strict Multi-User Task Visibility rules verified!");

    // 4. Test Workflow Status Transitions
    console.log("🔎 Testing Workflow Status Transitions:");

    // 4a. Bob moves todo -> in-progress (Valid for Assignee)
    const t1 = validateStatusTransition({
      currentStatus: "todo",
      targetStatus: "in-progress",
      user: bobUser,
      task: task1,
    });
    console.log(`   - Bob moves todo -> in-progress: valid=${t1.valid} (Expected: true)`);
    if (!t1.valid) throw new Error("Should allow Assignee to start task");

    // 4b. Bob moves in-progress -> in-review (Valid for Assignee)
    const t2 = validateStatusTransition({
      currentStatus: "in-progress",
      targetStatus: "in-review",
      user: bobUser,
      task: task1,
    });
    console.log(`   - Bob moves in-progress -> in-review: valid=${t2.valid} (Expected: true)`);
    if (!t2.valid) throw new Error("Should allow Assignee to submit for review");

    // 4c. Bob attempts to approve in-review -> completed (BLOCKED: Assignee cannot approve own work)
    const t3 = validateStatusTransition({
      currentStatus: "in-review",
      targetStatus: "completed",
      user: bobUser,
      task: task1,
    });
    console.log(`   - Bob attempts in-review -> completed: valid=${t3.valid} message="${t3.message}" (Expected: false)`);
    if (t3.valid) throw new Error("Assignee must NOT be able to unilaterally approve completed status!");

    // 4d. Alice (Creator) approves in-review -> completed (Valid)
    const t4 = validateStatusTransition({
      currentStatus: "in-review",
      targetStatus: "completed",
      user: aliceUser,
      task: task1,
    });
    console.log(`   - Alice (Creator) approves in-review -> completed: valid=${t4.valid} (Expected: true)`);
    if (!t4.valid) throw new Error("Creator should be able to approve completed status");

    console.log("✅ 4. Status Transition & RBAC validation verified!");

    // 5. Test Audit Trail & Comments
    await Comment.create({
      taskId: task1._id,
      author: bobUser._id,
      content: "Drafted first version of mockups",
    });

    await Activity.create({
      taskId: task1._id,
      performedBy: bobUser._id,
      action: "comment_added",
      details: "Bob added a comment",
    });

    const activities = await Activity.find({ taskId: task1._id });
    const comments = await Comment.find({ taskId: task1._id });

    console.log(`✅ 5. Audit Activity records: ${activities.length}, Comments: ${comments.length}`);
    if (activities.length < 2 || comments.length < 1) {
      throw new Error("Audit activity or comment recording failed");
    }

    // 6. Test In-App Notifications
    const notifications = await Notification.find({ recipient: bobUser._id });
    console.log(`✅ 6. In-App Notifications for Bob: ${notifications.length} (Title: "${notifications[0]?.title}")`);
    if (notifications.length === 0) {
      throw new Error("Notification delivery failed");
    }

    // Clean up test documents
    await Task.deleteMany({ _id: task1._id });
    await Activity.deleteMany({ taskId: task1._id });
    await Comment.deleteMany({ taskId: task1._id });
    await Notification.deleteMany({ sender: aliceUser._id });
    await User.deleteMany({ email: { $in: ["test_admin@test.com", "test_alice@test.com", "test_bob@test.com", "test_charlie@test.com"] } });

    console.log("🧹 Test data cleaned up successfully.");
    console.log("==========================================");
    console.log("🎉 ALL PHASE 2 BACKEND TESTS PASSED 100%!");
    console.log("==========================================");

    process.exit(0);
  } catch (err) {
    console.error("❌ Test Failed with Error:", err);
    process.exit(1);
  }
};

runTests();
